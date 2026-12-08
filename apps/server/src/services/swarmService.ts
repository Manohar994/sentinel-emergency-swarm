import {
  type AuthMode,
  availableUnits,
  type DashboardSnapshot,
  type DashboardStats,
  SIMULATION_DISCLAIMER,
  type SimulationEventInput,
  type SwarmRun,
  type SwarmState,
} from "@sentinel/shared";
import { MAX_EVENTS_IN_STATE } from "../agents/config.js";
import type { CoordinatorEvent } from "../agents/context.js";
import type { DomainError } from "../agents/errors.js";
import { type CoordinatorResult, coordinate } from "../agents/orchestrator/coordinator.js";
import { CRITICAL_EMERGENCY_REPORT, createBaseState, INITIAL_REPORTS } from "../agents/scenario.js";
import { ConcurrentUpdateError } from "../infrastructure/db/index.js";
import type { SwarmRepository } from "../infrastructure/persistence/swarmRepository.js";

const RUN_CACHE_LIMIT = 200;

export class PersistenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersistenceError";
  }
}

/** Another instance kept committing while this one retried (HTTP 409). */
export class ConcurrentModificationError extends Error {
  constructor() {
    super("The simulation was updated by another request at the same time; please retry");
    this.name = "ConcurrentModificationError";
  }
}

const SYNC_INTERVAL_MS = 500;

export interface SwarmServiceOptions {
  now?: () => string;
  authMode: AuthMode;
  environment: "development" | "test" | "production";
}

export interface ExecutionResult {
  run: SwarmRun;
  snapshot: DashboardSnapshot;
  error: DomainError | null;
}

/**
 * Application service around the Swarm Coordinator.
 * - Serialises every state-changing operation through a single async queue, so two requests
 *   can never allocate the same stock concurrently.
 * - Commits each run atomically; the in-memory view only advances after the write succeeds.
 */
export class SwarmService {
  private state: SwarmState | null = null;
  private runs: SwarmRun[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => string;
  private lastSync = 0;

  constructor(
    private readonly repository: SwarmRepository,
    private readonly options: SwarmServiceOptions,
  ) {
    this.now = options.now ?? (() => new Date().toISOString());
  }

  get ready(): boolean {
    return this.state !== null;
  }

  /** Load persisted state, or seed the demonstration scenario on first start. */
  async initialize(): Promise<void> {
    await this.serialize(async () => {
      if (await this.reload()) return;
      const base = createBaseState();
      const result = coordinate(
        base,
        { type: "initial_assessment", reports: INITIAL_REPORTS },
        { now: this.now(), actor: "system" },
      );
      if (result.error) throw result.error;
      try {
        await this.persist(null, result);
      } catch (err) {
        // Another instance seeded the store first: use its state.
        if (!(err instanceof ConcurrentModificationError) || !(await this.reload())) throw err;
      }
    });
  }

  /**
   * Pick up commits made by other instances (shared store, several serverless instances).
   * Cheap: reads one small version document, reloads only when it changed.
   */
  async sync(): Promise<void> {
    if (Date.now() - this.lastSync < SYNC_INTERVAL_MS) return;
    await this.serialize(async () => {
      const stored = await this.repository.storedVersion();
      if (stored !== null && stored !== this.state?.version) await this.reload();
      this.lastSync = Date.now();
    });
  }

  private async reload(): Promise<boolean> {
    const loaded = await this.repository.load(MAX_EVENTS_IN_STATE);
    if (!loaded) return false;
    this.state = loaded;
    this.runs = await this.repository.loadRuns(RUN_CACHE_LIMIT);
    this.lastSync = Date.now();
    return true;
  }

  snapshot(): DashboardSnapshot {
    const state = this.requireState();
    return {
      state,
      stats: computeStats(state),
      latestRun: this.runs[0] ?? null,
      system: {
        simulation: true,
        disclaimer: SIMULATION_DISCLAIMER,
        databaseAdapter: this.repository.adapterKind,
        persistence: this.repository.adapterKind === "memory" ? "process-memory" : this.repository.adapterKind,
        authMode: this.options.authMode,
        environment: this.options.environment,
      },
    };
  }

  getState(): SwarmState {
    return this.requireState();
  }

  listRuns(limit: number): SwarmRun[] {
    return this.runs.slice(0, limit);
  }

  getRun(id: string): SwarmRun | null {
    return this.runs.find((run) => run.id === id) ?? null;
  }

  reportIncident(report: unknown, actor: string): Promise<ExecutionResult> {
    return this.execute({ type: "incident_reported", report }, actor);
  }

  reassess(actor: string): Promise<ExecutionResult> {
    return this.execute({ type: "manual_reassessment" }, actor);
  }

  resolveIncident(incidentId: string, actor: string): Promise<ExecutionResult> {
    return this.execute({ type: "incident_resolved", incidentId }, actor);
  }

  simulate(input: SimulationEventInput, actor: string): Promise<ExecutionResult> {
    switch (input.type) {
      case "new_critical_emergency":
        return this.execute(
          { type: "new_critical_emergency", report: input.incident ?? CRITICAL_EMERGENCY_REPORT },
          actor,
        );
      case "road_closure":
        return this.execute(
          { type: "road_closure", roadId: input.roadId, ...(input.reason ? { reason: input.reason } : {}) },
          actor,
        );
      case "depot_stock_out":
        return this.execute({ type: "depot_stock_out", depotId: input.depotId, category: input.category }, actor);
      case "resource_unavailable":
        return this.execute(
          { type: "resource_unavailable", depotId: input.depotId, category: input.category, quantity: input.quantity },
          actor,
        );
      case "incident_resolved":
        return this.execute({ type: "incident_resolved", incidentId: input.incidentId }, actor);
    }
  }

  /** Restore the initial scenario. Run/event ids keep counting so the audit trail stays unique. */
  reset(actor: string): Promise<ExecutionResult> {
    return this.mutate((previous) => {
      const base = createBaseState();
      base.counters.run = previous.counters.run;
      base.counters.event = previous.counters.event;
      base.events = previous.events;
      base.version = previous.version;
      return coordinate(base, { type: "simulation_reset", reports: INITIAL_REPORTS }, { now: this.now(), actor });
    });
  }

  private execute(event: CoordinatorEvent, actor: string): Promise<ExecutionResult> {
    return this.mutate((previous) => coordinate(previous, event, { now: this.now(), actor }));
  }

  /**
   * Run one coordinator step against the latest committed state. If another instance committed
   * in between (optimistic check fails), reload and recompute — up to 3 attempts.
   */
  private mutate(step: (previous: SwarmState) => CoordinatorResult): Promise<ExecutionResult> {
    return this.serialize(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const stored = await this.repository.storedVersion().catch(() => {
          throw new PersistenceError("Could not reach the state store; no changes were applied");
        });
        if (stored !== null && stored !== this.state?.version) await this.reload();
        const previous = this.requireState();
        const result = step(previous);
        try {
          await this.persist(previous, result);
          return { run: result.run, snapshot: this.snapshot(), error: result.error };
        } catch (err) {
          if (!(err instanceof ConcurrentModificationError)) throw err;
        }
      }
      throw new ConcurrentModificationError();
    });
  }

  private async persist(previous: SwarmState | null, result: CoordinatorResult): Promise<void> {
    try {
      await this.repository.commit(previous, result.state, result.run, result.event);
    } catch (err) {
      if (err instanceof ConcurrentUpdateError) throw new ConcurrentModificationError();
      // Nothing was applied in memory; the committed state is still `previous`.
      throw new PersistenceError("Could not persist the coordinated decision; no changes were applied");
    }
    this.state = result.state;
    this.runs = [result.run, ...this.runs].slice(0, RUN_CACHE_LIMIT);
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private requireState(): SwarmState {
    if (!this.state) throw new PersistenceError("Swarm state is not initialised yet");
    return this.state;
  }
}

export function computeStats(state: SwarmState): DashboardStats {
  let availableTotal = 0;
  let allocated = 0;
  let unavailable = 0;
  for (const depot of state.depots) {
    for (const level of Object.values(depot.inventory)) {
      if (!level) continue;
      availableTotal += availableUnits(level);
      allocated += level.allocated;
      unavailable += level.unavailable;
    }
  }
  const active = state.incidents.filter((i) => i.status === "active");
  return {
    activeIncidents: active.length,
    criticalIncidents: active.filter((i) => i.priority?.level === "critical").length,
    availableUnits: availableTotal,
    allocatedUnits: allocated,
    unavailableUnits: unavailable,
    unmetUnits: (state.plan?.totalUnmet ?? []).reduce((s, r) => s + r.quantity, 0),
    activeAlerts: state.alerts.length,
    closedRoads: state.roads.filter((r) => r.status === "closed").length,
  };
}
