export type DatabaseAdapterKind = "memory" | "firestore" | "redis";

/** One document write inside an atomic commit. */
export type WriteOperation =
  | { type: "set"; collection: string; id: string; value: unknown }
  | { type: "delete"; collection: string; id: string };

/**
 * Persistence boundary decoupling SENTINEL server modules from any specific database SDK.
 * Local development and tests use InMemoryDatabaseAdapter; production can use the
 * server-only FirestoreDatabaseAdapter (DB_ADAPTER=firestore).
 */
export interface DatabaseAdapter {
  readonly kind: DatabaseAdapterKind;
  ping(): Promise<boolean>;
  get<T>(collection: string, id: string): Promise<T | null>;
  set<T>(collection: string, id: string, value: T): Promise<void>;
  list<T>(collection: string): Promise<T[]>;
  delete(collection: string, id: string): Promise<boolean>;
  /**
   * Apply all operations atomically: either every write is applied or none is.
   * The swarm service commits each coordinator run through this method so a failure can
   * never leave allocations and inventory half-written.
   */
  commit(operations: WriteOperation[], precondition?: CommitPrecondition): Promise<void>;
}

/**
 * Optimistic-concurrency guard: the commit only applies if document `collection/id` currently
 * equals `expected` (JSON-compared; `null` means "must not exist"). Otherwise the adapter throws
 * ConcurrentUpdateError and writes nothing. Used when several stateless instances share a store.
 */
export interface CommitPrecondition {
  collection: string;
  id: string;
  expected: unknown;
}

export class ConcurrentUpdateError extends Error {
  constructor() {
    super("State was changed by another instance");
    this.name = "ConcurrentUpdateError";
  }
}
