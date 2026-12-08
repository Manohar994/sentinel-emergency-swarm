import type {
  Allocation,
  Depot,
  EventRecord,
  Incident,
  Road,
  SwarmRun,
  SwarmState,
} from "@sentinel/shared";
import type { DatabaseAdapter, WriteOperation } from "../db/index.js";

/** Small document holding only the state version, read cheaply to detect changes by other instances. */
export interface VersionDoc {
  version: number;
}

/**
 * Maps SwarmState onto database collections:
 *   meta/state  — version, id counters, junctions, alerts, agent status, response plan
 *   incidents/* depots/* roads/* allocations/* events/* runs/* — one document per entity
 * Each coordinator run is written as ONE atomic commit containing only changed documents.
 */
type MetaDoc = Pick<SwarmState, "version" | "counters" | "junctions" | "alerts" | "agents" | "plan">;

const ENTITY_COLLECTIONS = ["incidents", "depots", "roads", "allocations"] as const;
type EntityCollection = (typeof ENTITY_COLLECTIONS)[number];

function entities(state: SwarmState, collection: EntityCollection): Array<{ id: string }> {
  return state[collection];
}

const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);

export class SwarmRepository {
  constructor(private readonly db: DatabaseAdapter) {}

  get adapterKind() {
    return this.db.kind;
  }

  ping(): Promise<boolean> {
    return this.db.ping();
  }

  /** Version of the committed state in the store, or null when nothing is stored yet. */
  async storedVersion(): Promise<number | null> {
    const doc = await this.db.get<VersionDoc>("meta", "version");
    return doc?.version ?? null;
  }

  async load(eventLimit: number): Promise<SwarmState | null> {
    const meta = await this.db.get<MetaDoc>("meta", "state");
    if (!meta) return null;
    const [incidents, depots, roads, allocations, events] = await Promise.all([
      this.db.list<Incident>("incidents"),
      this.db.list<Depot>("depots"),
      this.db.list<Road>("roads"),
      this.db.list<Allocation>("allocations"),
      this.db.list<EventRecord>("events"),
    ]);
    return {
      ...meta,
      incidents: incidents.sort(byId),
      depots: depots.sort(byId),
      roads: roads.sort(byId),
      allocations: allocations.sort(byId),
      events: events.sort(byId).slice(-eventLimit),
    };
  }

  async loadRuns(limit: number): Promise<SwarmRun[]> {
    const runs = await this.db.list<SwarmRun>("runs");
    return runs.sort((a, b) => b.sequence - a.sequence).slice(0, limit);
  }

  /** Build the minimal atomic write set that moves storage from `previous` to `next`. */
  diff(previous: SwarmState | null, next: SwarmState, run: SwarmRun, event: EventRecord): WriteOperation[] {
    const ops: WriteOperation[] = [];
    for (const collection of ENTITY_COLLECTIONS) {
      const before = new Map((previous ? entities(previous, collection) : []).map((e) => [e.id, JSON.stringify(e)]));
      const after = entities(next, collection);
      for (const entity of after) {
        if (before.get(entity.id) !== JSON.stringify(entity)) {
          ops.push({ type: "set", collection, id: entity.id, value: entity });
        }
        before.delete(entity.id);
      }
      for (const removedId of before.keys()) ops.push({ type: "delete", collection, id: removedId });
    }
    const meta: MetaDoc = {
      version: next.version,
      counters: next.counters,
      junctions: next.junctions,
      alerts: next.alerts,
      agents: next.agents,
      plan: next.plan,
    };
    ops.push({ type: "set", collection: "meta", id: "state", value: meta });
    ops.push({ type: "set", collection: "meta", id: "version", value: { version: next.version } satisfies VersionDoc });
    ops.push({ type: "set", collection: "events", id: event.id, value: event });
    ops.push({ type: "set", collection: "runs", id: run.id, value: run });
    return ops;
  }

  /**
   * Atomic commit guarded by the stored version: it only applies if nobody else committed since
   * `previous` was loaded (throws ConcurrentUpdateError otherwise).
   */
  async commit(previous: SwarmState | null, next: SwarmState, run: SwarmRun, event: EventRecord): Promise<void> {
    const expected: VersionDoc | null = previous ? { version: previous.version } : null;
    await this.db.commit(this.diff(previous, next, run, event), { collection: "meta", id: "version", expected });
  }
}
