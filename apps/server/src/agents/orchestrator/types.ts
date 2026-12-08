/**
 * Placeholder contracts for the future deterministic swarm orchestrator.
 * No simulated agents are implemented in the initial project skeleton.
 */
export interface AgentDecisionTrace {
  readonly agentId: string;
  readonly summary: string;
  readonly deterministicRuleId: string;
}

export interface SwarmOrchestrator {
  readonly name: string;
}
