import type {
  AgentId,
  DecisionChange,
  IdCounters,
  ResourceCategory,
  SwarmState,
  TraceStepStatus,
} from "@sentinel/shared";

/** Events the Swarm Coordinator can process. Raw incident reports are validated by intake. */
export type CoordinatorEvent =
  | { type: "initial_assessment"; reports: unknown[] }
  | { type: "simulation_reset"; reports: unknown[] }
  | { type: "manual_reassessment" }
  | { type: "incident_reported"; report: unknown }
  | { type: "new_critical_emergency"; report: unknown }
  | { type: "road_closure"; roadId: string; reason?: string }
  | { type: "depot_stock_out"; depotId: string; category: ResourceCategory }
  | { type: "resource_unavailable"; depotId: string; category: ResourceCategory; quantity: number }
  | { type: "incident_resolved"; incidentId: string };

/**
 * Mutable working context for one coordinator run. Agents mutate `state`, which is a private
 * deep copy of the committed state: if any agent throws, the coordinator discards it.
 */
export interface RunContext {
  readonly runId: string;
  readonly now: string;
  readonly event: CoordinatorEvent;
  readonly state: SwarmState;
  readonly changes: DecisionChange[];
  nextId(kind: keyof IdCounters): string;
}

/** What each agent reports back to the coordinator for the execution trace. */
export interface AgentOutcome {
  status: TraceStepStatus;
  input: string;
  decision: string;
  reasons: string[];
}

export function recordChange(ctx: RunContext, change: DecisionChange): void {
  ctx.changes.push(change);
}

export function skipped(input: string, reason: string): AgentOutcome {
  return { status: "skipped", input, decision: "No action required", reasons: [reason] };
}

export const ID_PREFIX: Record<keyof IdCounters, string> = {
  incident: "INC",
  allocation: "ALC",
  run: "RUN",
  event: "EVT",
};

export function formatId(kind: keyof IdCounters, n: number): string {
  return `${ID_PREFIX[kind]}-${String(n).padStart(4, "0")}`;
}

export type { AgentId };
