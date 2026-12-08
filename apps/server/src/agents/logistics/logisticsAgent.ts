import {
  type Allocation,
  availableUnits,
  type Depot,
  type Incident,
  PRIORITY_LABELS,
  RESOURCE_LABELS,
  type ResourceCategory,
  type ResourceRequirement,
  type RoutePlan,
  type SwarmState,
} from "@sentinel/shared";
import { ALLOCATION_WEIGHTS, MAX_FEASIBLE_ETA_MINUTES } from "../config.js";
import { type AgentOutcome, type RunContext, recordChange } from "../context.js";
import { required } from "../errors.js";
import { round } from "../geo.js";
import { closeAllocation, reserve, suitability } from "../resource/resourceAgent.js";
import { planRoute } from "../route/routeAgent.js";
import { compareByPriority, priorityRank } from "../triage/triageAgent.js";

/**
 * Agent 5 — Logistics Allocation Agent.
 *
 * Greedy, constraint-checked matching in strict priority order:
 *   1. Incidents are served by priority score (desc), then report time, then id.
 *   2. Within an incident, requirements are filled by suitability (essential resources first).
 *   3. Candidate depots must hold free stock AND have a feasible simulated route.
 *      score = 0.6 × proximity (1 − ETA / 120 min) + 0.4 × coverage (units supplied / units needed)
 *   4. If a CRITICAL incident is still short, commitments held by strictly lower-priority
 *      incidents may be preempted (lowest priority first). Nothing is removed silently:
 *      preempted allocations stay in history with the reason.
 */

export interface CandidateScore {
  depot: Depot;
  available: number;
  route: RoutePlan;
  proximity: number;
  coverage: number;
  score: number;
}

export function committedTo(state: SwarmState, incidentId: string, category: ResourceCategory): number {
  return state.allocations
    .filter((a) => a.status === "active" && a.incidentId === incidentId && a.category === category)
    .reduce((sum, a) => sum + a.quantity, 0);
}

export function unmetRequirements(state: SwarmState, incident: Incident): ResourceRequirement[] {
  if (incident.status !== "active") return [];
  return incident.requirements
    .map((req) => ({
      category: req.category,
      quantity: Math.max(0, req.quantity - committedTo(state, incident.id, req.category)),
    }))
    .filter((req) => req.quantity > 0);
}

export function scoreCandidates(
  state: SwarmState,
  incident: Incident,
  category: ResourceCategory,
  need: number,
): CandidateScore[] {
  const result: CandidateScore[] = [];
  for (const depot of state.depots) {
    const available = availableUnits(depot.inventory[category]);
    if (available <= 0) continue;
    const route = planRoute(state, depot, incident, category);
    if (!route.feasible) continue;
    const proximity = Math.max(0, 1 - route.etaMinutes / MAX_FEASIBLE_ETA_MINUTES);
    const coverage = Math.min(available, need) / need;
    const score = round(ALLOCATION_WEIGHTS.proximity * proximity + ALLOCATION_WEIGHTS.coverage * coverage, 3);
    result.push({ depot, available, route, proximity: round(proximity, 3), coverage: round(coverage, 3), score });
  }
  return result.sort((a, b) => b.score - a.score || a.depot.id.localeCompare(b.depot.id));
}

function createAllocation(
  ctx: RunContext,
  incident: Incident,
  depot: Depot,
  category: ResourceCategory,
  quantity: number,
  route: RoutePlan,
  score: number,
  reason: string,
): Allocation {
  reserve(ctx.state, depot.id, category, quantity);
  const allocation: Allocation = {
    id: ctx.nextId("allocation"),
    incidentId: incident.id,
    depotId: depot.id,
    category,
    quantity,
    status: "active",
    score,
    reason,
    route,
    etaHistory: [{ runId: ctx.runId, etaMinutes: route.etaMinutes, reason: "Initial simulated estimate" }],
    createdInRun: ctx.runId,
    createdAt: ctx.now,
    closedInRun: null,
    closedReason: null,
  };
  ctx.state.allocations.push(allocation);
  recordChange(ctx, {
    kind: "allocation_created",
    agentId: "logistics",
    subjectId: allocation.id,
    before: null,
    after: `${quantity} ${RESOURCE_LABELS[category].toLowerCase()} from ${depot.name} → ${incident.id} (ETA ${route.etaMinutes} min)`,
    reason,
  });
  return allocation;
}

/** Try to cover `need` units for a critical incident by preempting lower-priority commitments. */
function preempt(
  ctx: RunContext,
  requester: Incident,
  category: ResourceCategory,
  need: number,
  reasons: string[],
): number {
  const { state } = ctx;
  const incidents = new Map(state.incidents.map((i) => [i.id, i]));
  const donors = state.allocations
    .filter((a) => {
      if (a.status !== "active" || a.category !== category || a.incidentId === requester.id) return false;
      const donor = incidents.get(a.incidentId);
      return !!donor && priorityRank(donor) > priorityRank(requester);
    })
    .map((a) => {
      const depot = required(
        state.depots.find((d) => d.id === a.depotId),
        `depot ${a.depotId}`,
      );
      return {
        allocation: a,
        donor: required(incidents.get(a.incidentId), `incident ${a.incidentId}`),
        depot,
        route: planRoute(state, depot, requester, category),
      };
    })
    .filter((d) => d.route.feasible)
    .sort(
      (a, b) =>
        compareByPriority(b.donor, a.donor) ||
        a.route.etaMinutes - b.route.etaMinutes ||
        a.allocation.id.localeCompare(b.allocation.id),
    );

  let remaining = need;
  for (const { allocation, donor, depot, route } of donors) {
    if (remaining <= 0) break;
    const take = Math.min(allocation.quantity, remaining);
    const keep = allocation.quantity - take;
    const why = `Critical incident ${requester.id} (score ${requester.priority?.score}) outranks ${donor.id} (${PRIORITY_LABELS[required(donor.priority, `priority of ${donor.id}`).level]}, score ${donor.priority?.score}) and no free ${RESOURCE_LABELS[category].toLowerCase()} remained.`;
    closeAllocation(ctx, allocation, "preempted", why);
    recordChange(ctx, {
      kind: "allocation_preempted",
      agentId: "logistics",
      subjectId: allocation.id,
      before: `${allocation.quantity} ${category} from ${depot.name} → ${donor.id}`,
      after: `${take} reassigned to ${requester.id}${keep > 0 ? `, ${keep} retained by ${donor.id}` : ""}`,
      reason: why,
    });
    recordChange(ctx, {
      kind: "conflict_resolved",
      agentId: "coordinator",
      subjectId: `${requester.id}|${donor.id}`,
      before: `${donor.id} held ${allocation.quantity} ${category}`,
      after: `${requester.id} receives ${take}`,
      reason: "Competing demand for the same scarce resource resolved in favour of the higher-priority incident.",
    });
    if (keep > 0) {
      createAllocation(
        ctx,
        donor,
        depot,
        category,
        keep,
        allocation.route,
        allocation.score,
        `Retained portion of ${allocation.id} after partial preemption.`,
      );
    }
    createAllocation(
      ctx,
      requester,
      depot,
      category,
      take,
      route,
      allocation.score,
      `Reallocated from ${donor.id} (${allocation.id}). ${why} ${route.reason}`,
    );
    reasons.push(`Preempted ${take} ${category} from ${donor.id} for ${requester.id}.`);
    remaining -= take;
  }
  return need - remaining;
}

export function runLogisticsAgent(ctx: RunContext): AgentOutcome {
  const { state } = ctx;
  const reasons: string[] = [];
  const ordered = state.incidents.filter((i) => i.status === "active").sort(compareByPriority);
  let created = 0;
  let preemptedUnits = 0;
  const unmetSummary: string[] = [];

  for (const incident of ordered) {
    const requirements = [...incident.requirements].sort(
      (a, b) =>
        suitability(incident, b.category) - suitability(incident, a.category) || a.category.localeCompare(b.category),
    );
    for (const req of requirements) {
      let need = req.quantity - committedTo(state, incident.id, req.category);
      while (need > 0) {
        const [best, ...others] = scoreCandidates(state, incident, req.category, need);
        if (!best) break;
        const quantity = Math.min(best.available, need);
        const alternatives = others
          .slice(0, 2)
          .map((c) => `${c.depot.name} ${c.score}`)
          .join(", ");
        const reason =
          `Selected ${best.depot.name} (score ${best.score} = 0.6×proximity ${best.proximity} + 0.4×coverage ${best.coverage}). ` +
          `${best.route.reason}${alternatives ? ` Alternatives: ${alternatives}.` : " No other depot had free, reachable stock."}`;
        createAllocation(ctx, incident, best.depot, req.category, quantity, best.route, best.score, reason);
        created += 1;
        need -= quantity;
      }
      if (need > 0 && incident.priority?.level === "critical") {
        const gained = preempt(ctx, incident, req.category, need, reasons);
        preemptedUnits += gained;
        need -= gained;
      }
      if (need > 0) {
        unmetSummary.push(`${incident.id} short ${need} ${RESOURCE_LABELS[req.category].toLowerCase()}`);
      }
    }
  }

  if (unmetSummary.length) reasons.push(`Unmet: ${unmetSummary.join("; ")}.`);
  else if (ordered.length) reasons.push("Every active requirement is covered.");
  reasons.push("Free stock is never exceeded: every reservation is checked by the Resource Management Agent.");

  return {
    status: "completed",
    input: `${ordered.length} active incidents in priority order, depot stock, simulated routes`,
    decision: `Created ${created} allocation(s)${preemptedUnits ? `, preempted ${preemptedUnits} unit(s) for critical demand` : ""}; ${unmetSummary.length} unmet requirement(s)`,
    reasons,
  };
}
