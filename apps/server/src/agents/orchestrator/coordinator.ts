import {
  type AgentId,
  type DecisionChange,
  type EventRecord,
  type IdCounters,
  type PlanEntry,
  PRIORITY_LABELS,
  RESOURCE_LABELS,
  type ResourceCategory,
  type ResponsePlan,
  type SimulationEventType,
  type SwarmRun,
  type SwarmState,
  type TraceStep,
} from "@sentinel/shared";
import { MAX_EVENTS_IN_STATE } from "../config.js";
import { type AgentOutcome, type CoordinatorEvent, formatId, type RunContext } from "../context.js";
import { DomainError, required } from "../errors.js";
import { runIntakeAgent } from "../intake/intakeAgent.js";
import { committedTo, runLogisticsAgent, unmetRequirements } from "../logistics/logisticsAgent.js";
import { runMonitoringAlerts, runMonitoringReassessment } from "../monitoring/monitoringAgent.js";
import { runResourceAgent, verifyInventory } from "../resource/resourceAgent.js";
import { runRouteAgent } from "../route/routeAgent.js";
import { compareByPriority, runTriageAgent } from "../triage/triageAgent.js";

/**
 * Central Swarm Coordinator.
 *
 * Executes the six agents in a fixed, controlled sequence on a PRIVATE COPY of the committed
 * state. Outputs flow between agents through that shared draft. After the pipeline the
 * coordinator verifies cross-agent invariants (conflict detection) and builds the response plan.
 * If anything throws, the draft is discarded: the committed state is never partially updated.
 */

export interface PipelineStage {
  agentId: AgentId;
  phase: string;
  run: (ctx: RunContext) => AgentOutcome;
}

export const PIPELINE: PipelineStage[] = [
  { agentId: "intake", phase: "Register / update incidents", run: runIntakeAgent },
  { agentId: "resource", phase: "Apply inventory changes", run: runResourceAgent },
  { agentId: "triage", phase: "Assess priorities", run: runTriageAgent },
  { agentId: "route", phase: "Recalculate routes", run: runRouteAgent },
  { agentId: "monitoring", phase: "Reassess existing allocations", run: runMonitoringReassessment },
  { agentId: "logistics", phase: "Allocate resources", run: runLogisticsAgent },
  { agentId: "monitoring", phase: "Raise operational alerts", run: runMonitoringAlerts },
];

export interface CoordinatorOptions {
  now: string;
  actor: string;
  /** Test hook: replace the pipeline (e.g. to inject a failing agent). */
  pipeline?: PipelineStage[];
}

export interface CoordinatorResult {
  state: SwarmState;
  run: SwarmRun;
  event: EventRecord;
  error: DomainError | null;
}

const EVENT_TYPE: Record<CoordinatorEvent["type"], SimulationEventType> = {
  initial_assessment: "initial_assessment",
  simulation_reset: "simulation_reset",
  manual_reassessment: "manual_reassessment",
  incident_reported: "incident_reported",
  new_critical_emergency: "new_critical_emergency",
  road_closure: "road_closure",
  depot_stock_out: "depot_stock_out",
  resource_unavailable: "resource_unavailable",
  incident_resolved: "incident_resolved",
};

export function describeEvent(state: SwarmState, event: CoordinatorEvent): string {
  switch (event.type) {
    case "initial_assessment":
      return `Initial assessment of ${event.reports.length} scenario incident(s)`;
    case "simulation_reset":
      return `Simulation reset — ${event.reports.length} scenario incident(s) re-registered`;
    case "manual_reassessment":
      return "Operator requested a full swarm reassessment";
    case "incident_reported":
      return "New incident reported";
    case "new_critical_emergency":
      return "New critical emergency reported";
    case "road_closure": {
      const road = state.roads.find((r) => r.id === event.roadId);
      return `Road closure: ${road?.name ?? event.roadId}`;
    }
    case "depot_stock_out": {
      const depot = state.depots.find((d) => d.id === event.depotId);
      return `${depot?.name ?? event.depotId} ran out of ${RESOURCE_LABELS[event.category].toLowerCase()}`;
    }
    case "resource_unavailable": {
      const depot = state.depots.find((d) => d.id === event.depotId);
      return `${event.quantity} ${RESOURCE_LABELS[event.category].toLowerCase()} at ${depot?.name ?? event.depotId} became unavailable`;
    }
    case "incident_resolved":
      return `Incident ${event.incidentId} reported resolved`;
  }
}

/** Cross-agent conflict detection run before every commit. */
export function verifyConsistency(state: SwarmState): void {
  verifyInventory(state);
  const incidents = new Map(state.incidents.map((i) => [i.id, i]));
  const ids = new Set<string>();
  for (const allocation of state.allocations) {
    if (ids.has(allocation.id))
      throw new DomainError("INVARIANT_VIOLATION", `Duplicate allocation id ${allocation.id}`);
    ids.add(allocation.id);
    if (allocation.status !== "active") continue;
    const incident = incidents.get(allocation.incidentId);
    if (incident?.status !== "active") {
      throw new DomainError("INVARIANT_VIOLATION", `Active allocation ${allocation.id} targets an inactive incident`);
    }
    if (!allocation.route.feasible) {
      throw new DomainError("INVARIANT_VIOLATION", `Active allocation ${allocation.id} has an infeasible route`);
    }
  }
  for (const incident of state.incidents) {
    for (const req of incident.requirements) {
      if (committedTo(state, incident.id, req.category) > req.quantity) {
        throw new DomainError("INVARIANT_VIOLATION", `${incident.id} is over-supplied with ${req.category}`);
      }
    }
  }
}

export function buildPlan(state: SwarmState, runId: string, now: string): ResponsePlan {
  const depots = new Map(state.depots.map((d) => [d.id, d]));
  const entries: PlanEntry[] = state.incidents
    .filter((i) => i.status === "active")
    .sort(compareByPriority)
    .map((incident, index) => {
      const assignments = state.allocations
        .filter((a) => a.status === "active" && a.incidentId === incident.id)
        .map((a) => ({
          allocationId: a.id,
          depotId: a.depotId,
          depotName: depots.get(a.depotId)?.name ?? a.depotId,
          category: a.category,
          quantity: a.quantity,
          etaMinutes: a.route.etaMinutes,
          usesDetour: a.route.usesDetour,
          reason: a.reason,
        }));
      const unmet = unmetRequirements(state, incident);
      const required = incident.requirements.reduce((s, r) => s + r.quantity, 0);
      const missing = unmet.reduce((s, r) => s + r.quantity, 0);
      const fulfillmentPct = required ? Math.round(((required - missing) / required) * 100) : 100;
      incident.serviceStatus =
        missing === 0 ? "fully_allocated" : missing === required ? "awaiting_resources" : "partially_allocated";
      return {
        rank: index + 1,
        incidentId: incident.id,
        title: incident.title,
        priorityLevel: incident.priority?.level ?? "low",
        priorityScore: incident.priority?.score ?? 0,
        serviceStatus: incident.serviceStatus,
        assignments,
        unmet,
        fulfillmentPct,
      };
    });

  const totals = new Map<ResourceCategory, number>();
  for (const entry of entries) {
    for (const u of entry.unmet) totals.set(u.category, (totals.get(u.category) ?? 0) + u.quantity);
  }
  const totalUnmet = [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, quantity]) => ({ category, quantity }));
  const criticalGap = entries.some((e) => e.priorityLevel === "critical" && e.unmet.length > 0);
  const status = criticalGap ? "critical_gaps" : totalUnmet.length ? "strained" : "stable";
  const headline =
    entries.length === 0
      ? "No active incidents. All resources on standby."
      : status === "stable"
        ? `All ${entries.length} active incident(s) fully resourced.`
        : `${entries.filter((e) => e.unmet.length).length} of ${entries.length} incident(s) have unmet needs${criticalGap ? ", including critical incidents" : ""}.`;
  return { generatedInRun: runId, generatedAt: now, status, headline, entries, totalUnmet };
}

function summarize(description: string, changes: DecisionChange[], plan: ResponsePlan): string {
  const count = (kind: DecisionChange["kind"]) => changes.filter((c) => c.kind === kind).length;
  const parts = [
    count("allocation_created") && `${count("allocation_created")} allocation(s) created`,
    count("allocation_rerouted") && `${count("allocation_rerouted")} rerouted`,
    count("allocation_invalidated") && `${count("allocation_invalidated")} invalidated`,
    count("allocation_preempted") && `${count("allocation_preempted")} preempted`,
    count("allocation_closed") && `${count("allocation_closed")} closed`,
    count("priority_changed") && `${count("priority_changed")} priority change(s)`,
  ].filter(Boolean);
  return `${description}: ${parts.length ? parts.join(", ") : "no allocation changes"}. Plan ${plan.status.replace("_", " ")} — ${plan.headline}`;
}

function updateAgent(
  state: SwarmState,
  agentId: AgentId,
  runId: string,
  now: string,
  step: TraceStep,
  error: string | null,
): void {
  const agent = state.agents.find((a) => a.id === agentId);
  if (!agent) return;
  agent.runs += 1;
  agent.lastRunId = runId;
  agent.lastRunAt = now;
  agent.lastStatus = step.status;
  agent.lastSummary = step.decision;
  agent.lastError = error;
  agent.state = error ? "error" : "idle";
}

export function coordinate(
  previous: SwarmState,
  event: CoordinatorEvent,
  options: CoordinatorOptions,
): CoordinatorResult {
  const draft: SwarmState = structuredClone(previous);
  const counters: IdCounters = draft.counters;
  const nextId = (kind: keyof IdCounters) => {
    counters[kind] += 1;
    return formatId(kind, counters[kind]);
  };
  const runId = nextId("run");
  const eventId = nextId("event");
  const description = describeEvent(previous, event);
  const ctx: RunContext = { runId, now: options.now, event, state: draft, changes: [], nextId };
  const steps: TraceStep[] = [];
  const pipeline = options.pipeline ?? PIPELINE;

  const makeEvent = (suffix = ""): EventRecord => ({
    id: eventId,
    type: EVENT_TYPE[event.type],
    description: description + suffix,
    occurredAt: options.now,
    runId,
    actor: options.actor,
  });

  let failure: { agentId: AgentId; error: DomainError } | null = null;
  for (const stage of pipeline) {
    try {
      const outcome = stage.run(ctx);
      const step: TraceStep = { seq: steps.length + 1, agentId: stage.agentId, phase: stage.phase, ...outcome };
      steps.push(step);
      updateAgent(draft, stage.agentId, runId, options.now, step, null);
    } catch (err) {
      const error =
        err instanceof DomainError ? err : new DomainError("INVARIANT_VIOLATION", "Agent failed unexpectedly");
      steps.push({
        seq: steps.length + 1,
        agentId: stage.agentId,
        phase: stage.phase,
        status: "failed",
        input: "See previous step",
        decision: `Failed: ${error.message}`,
        reasons: error.details.map((d) => `${d.path || "input"}: ${d.message}`),
      });
      failure = { agentId: stage.agentId, error };
      break;
    }
  }

  if (!failure) {
    try {
      verifyConsistency(draft);
      const plan = buildPlan(draft, runId, options.now);
      draft.plan = plan;
      const conflicts = ctx.changes.filter((c) => c.kind === "conflict_resolved").length;
      const coordinatorStep: TraceStep = {
        seq: steps.length + 1,
        agentId: "coordinator",
        phase: "Verify consistency & publish plan",
        status: "completed",
        input: `${ctx.changes.length} decision change(s) from ${steps.length} agent step(s)`,
        decision: `Committed response plan (${plan.status.replace("_", " ")}): ${plan.headline}`,
        reasons: [
          "Inventory ledgers match active allocations; no negative stock, over-allocation or over-supply.",
          conflicts
            ? `${conflicts} resource conflict(s) resolved in favour of higher-priority incidents.`
            : "No competing-demand conflicts required preemption.",
          ...plan.entries.map(
            (e) => `#${e.rank} ${e.incidentId} ${PRIORITY_LABELS[e.priorityLevel]} — ${e.fulfillmentPct}% resourced`,
          ),
        ],
      };
      steps.push(coordinatorStep);
      updateAgent(draft, "coordinator", runId, options.now, coordinatorStep, null);
    } catch (err) {
      const error =
        err instanceof DomainError ? err : new DomainError("INVARIANT_VIOLATION", "Consistency check failed");
      steps.push({
        seq: steps.length + 1,
        agentId: "coordinator",
        phase: "Verify consistency & publish plan",
        status: "failed",
        input: `${ctx.changes.length} decision change(s)`,
        decision: `Conflict detected, run aborted: ${error.message}`,
        reasons: [],
      });
      failure = { agentId: "coordinator", error };
    }
  }

  if (failure) {
    // Roll back: keep only id counters (ids stay unique) and agent error status.
    const rolledBack: SwarmState = structuredClone(previous);
    rolledBack.counters = { ...previous.counters, run: counters.run, event: counters.event };
    const failedStep = required(steps.at(-1), "failed pipeline step");
    updateAgent(rolledBack, failure.agentId, runId, options.now, failedStep, failure.error.message);
    const record = makeEvent(" — rejected, no changes applied");
    rolledBack.events = [...rolledBack.events, record].slice(-MAX_EVENTS_IN_STATE);
    rolledBack.version = previous.version + 1;
    return {
      state: rolledBack,
      event: record,
      error: failure.error,
      run: {
        id: runId,
        sequence: counters.run,
        eventId,
        eventType: record.type,
        eventDescription: record.description,
        startedAt: options.now,
        status: "failed",
        steps,
        changes: [],
        summary: `${description}: rejected by ${failure.agentId} — ${failure.error.message}. State rolled back; no allocation changed.`,
        error: failure.error.message,
      },
    };
  }

  const record = makeEvent();
  draft.events = [...draft.events, record].slice(-MAX_EVENTS_IN_STATE);
  draft.version = previous.version + 1;
  return {
    state: draft,
    event: record,
    error: null,
    run: {
      id: runId,
      sequence: counters.run,
      eventId,
      eventType: record.type,
      eventDescription: record.description,
      startedAt: options.now,
      status: "committed",
      steps,
      changes: ctx.changes,
      summary: summarize(description, ctx.changes, required(draft.plan, "response plan")),
      error: null,
    },
  };
}
