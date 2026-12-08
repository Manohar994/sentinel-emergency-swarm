import {
  type Alert,
  availableUnits,
  type InventoryLevel,
  RESOURCE_LABELS,
  type ResourceCategory,
  type SwarmState,
} from "@sentinel/shared";
import { DISRUPTION_ETA_INCREASE_RATIO, LOW_STOCK_RATIO } from "../config.js";
import { type AgentOutcome, type RunContext, recordChange } from "../context.js";
import { unmetRequirements } from "../logistics/logisticsAgent.js";
import { closeAllocation } from "../resource/resourceAgent.js";
import { planRoute } from "../route/routeAgent.js";
import { compareByPriority } from "../triage/triageAgent.js";

/**
 * Agent 6 — Monitoring & Reassessment Agent. Runs twice per coordinator cycle:
 *   • reassessment pass (before allocation): finds commitments that are no longer suitable
 *     (infeasible route, incident no longer active) and releases them for re-planning;
 *   • alert pass (after allocation): detects shortages, disruptions, low stock and
 *     unresolved demand and publishes operational alerts.
 */

export function runMonitoringReassessment(ctx: RunContext): AgentOutcome {
  const { state } = ctx;
  const reasons: string[] = [];
  let released = 0;
  for (const allocation of state.allocations.filter((a) => a.status === "active")) {
    const incident = state.incidents.find((i) => i.id === allocation.incidentId);
    let why: string | null = null;
    if (incident?.status !== "active") {
      why = `Incident ${allocation.incidentId} is no longer active.`;
    } else if (!allocation.route.feasible) {
      why = `Delivery no longer feasible: ${allocation.route.reason}`;
    }
    if (!why) continue;
    closeAllocation(ctx, allocation, "invalidated", why);
    recordChange(ctx, {
      kind: "allocation_invalidated",
      agentId: "monitoring",
      subjectId: allocation.id,
      before: `${allocation.quantity} ${allocation.category} → ${allocation.incidentId}`,
      after: "released for re-planning",
      reason: why,
    });
    reasons.push(`${allocation.id}: ${why}`);
    released += 1;
  }
  const active = state.allocations.filter((a) => a.status === "active").length;
  if (!released) reasons.push(`All ${active} active allocation(s) remain suitable (route feasible, incident active).`);
  return {
    status: "completed",
    input: `${active + released} active allocation(s) checked against routes and incident status`,
    decision: released
      ? `Flagged and released ${released} unsuitable allocation(s) for reassessment`
      : "No reassessment needed",
    reasons,
  };
}

/** Derive the full set of current alerts from state. Deterministic ids keep alerts stable. */
export function detectAlerts(state: SwarmState, runId: string, invalidatedThisRun: number): Alert[] {
  const alerts: Alert[] = [];
  const active = state.incidents.filter((i) => i.status === "active").sort(compareByPriority);
  const shortByCategory = new Map<ResourceCategory, { units: number; critical: boolean }>();

  for (const incident of active) {
    const unmet = unmetRequirements(state, incident);
    for (const req of unmet) {
      const entry = shortByCategory.get(req.category) ?? { units: 0, critical: false };
      entry.units += req.quantity;
      entry.critical ||= incident.priority?.level === "critical";
      shortByCategory.set(req.category, entry);
    }
    if (unmet.length === 0) continue;
    const text = unmet.map((r) => `${r.quantity} ${RESOURCE_LABELS[r.category].toLowerCase()}`).join(", ");
    const critical = incident.priority?.level === "critical";
    alerts.push({
      id: `ALT-${critical ? "unmet-critical" : "unresolved"}-${incident.id}`,
      kind: critical ? "unmet_critical_demand" : "unresolved_incident",
      severity: critical ? "critical" : "warning",
      message: `${incident.id} (${incident.title}) still needs ${text}.`,
      incidentId: incident.id,
      depotId: null,
      category: null,
      raisedInRun: runId,
    });

    // Check reachability per unmet category: simulated speeds differ by category, so one
    // category can be within the feasibility limit while another is not.
    const unreachable = unmet.filter(
      (req) => !state.depots.some((depot) => planRoute(state, depot, incident, req.category).feasible),
    );
    if (unreachable.length > 0) {
      const what = unreachable.map((r) => RESOURCE_LABELS[r.category].toLowerCase()).join(", ");
      alerts.push({
        id: `ALT-unreachable-${incident.id}`,
        kind: "route_infeasible",
        severity: "critical",
        message: `${incident.id} cannot be reached with ${what} from any depot over open simulated roads.`,
        incidentId: incident.id,
        depotId: null,
        category: null,
        raisedInRun: runId,
      });
    }
  }

  for (const [category, { units, critical }] of [...shortByCategory.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const free = state.depots.reduce((sum, d) => sum + availableUnits(d.inventory[category]), 0);
    alerts.push({
      id: `ALT-shortage-${category}`,
      kind: "resource_shortage",
      severity: critical ? "critical" : "warning",
      message: `Shortage of ${RESOURCE_LABELS[category].toLowerCase()}: ${units} unit(s) of demand unmet, ${free} free and reachable stock left.`,
      incidentId: null,
      depotId: null,
      category,
      raisedInRun: runId,
    });
  }

  for (const depot of state.depots) {
    for (const [category, level] of Object.entries(depot.inventory) as Array<[ResourceCategory, InventoryLevel]>) {
      const free = availableUnits(level);
      const capacity = Math.max(level.total, 1);
      if (free / capacity < LOW_STOCK_RATIO) {
        alerts.push({
          id: `ALT-lowstock-${depot.id}-${category}`,
          kind: "low_stock",
          severity: "info",
          message:
            level.total === 0
              ? `${depot.name} is out of ${RESOURCE_LABELS[category].toLowerCase()}.`
              : `${depot.name}: ${free} of ${level.total} ${RESOURCE_LABELS[category].toLowerCase()} free (${level.allocated} committed, ${level.unavailable} unavailable).`,
          incidentId: null,
          depotId: depot.id,
          category,
          raisedInRun: runId,
        });
      }
    }
  }

  for (const allocation of state.allocations.filter((a) => a.status === "active")) {
    const first = allocation.etaHistory[0]?.etaMinutes ?? allocation.route.etaMinutes;
    const increase = first > 0 ? (allocation.route.etaMinutes - first) / first : 0;
    if (allocation.route.usesDetour || increase > DISRUPTION_ETA_INCREASE_RATIO) {
      alerts.push({
        id: `ALT-disruption-${allocation.id}`,
        kind: "delivery_disruption",
        severity: "warning",
        message: `${allocation.id} to ${allocation.incidentId} is on a detour: ETA ${allocation.route.baselineEtaMinutes} → ${allocation.route.etaMinutes} min (simulated).`,
        incidentId: allocation.incidentId,
        depotId: allocation.depotId,
        category: allocation.category,
        raisedInRun: runId,
      });
    }
  }

  if (invalidatedThisRun > 0) {
    alerts.push({
      id: `ALT-invalidated-${runId}`,
      kind: "allocation_invalidated",
      severity: "info",
      message: `${invalidatedThisRun} allocation(s) were invalidated or preempted in ${runId} and re-planned.`,
      incidentId: null,
      depotId: null,
      category: null,
      raisedInRun: runId,
    });
  }

  const severityRank = { critical: 0, warning: 1, info: 2 } as const;
  return alerts.sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || a.id.localeCompare(b.id));
}

export function runMonitoringAlerts(ctx: RunContext): AgentOutcome {
  const invalidated = ctx.changes.filter(
    (c) => c.kind === "allocation_invalidated" || c.kind === "allocation_preempted",
  ).length;
  const previous = new Set(ctx.state.alerts.map((a) => a.id));
  const alerts = detectAlerts(ctx.state, ctx.runId, invalidated);
  ctx.state.alerts = alerts;
  const raised = alerts.filter((a) => !previous.has(a.id)).length;
  const cleared = [...previous].filter((id) => !alerts.some((a) => a.id === id)).length;
  const counts = {
    critical: alerts.filter((a) => a.severity === "critical").length,
    warning: alerts.filter((a) => a.severity === "warning").length,
    info: alerts.filter((a) => a.severity === "info").length,
  };
  return {
    status: "completed",
    input: "Post-allocation incidents, inventory, routes and this run's changes",
    decision: `${alerts.length} active alert(s): ${counts.critical} critical, ${counts.warning} warning, ${counts.info} info (${raised} new, ${cleared} cleared)`,
    reasons: alerts.slice(0, 8).map((a) => `[${a.severity}] ${a.message}`),
  };
}
