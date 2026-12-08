export type DatabaseAdapterKind = "memory" | "firestore";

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
  commit(operations: WriteOperation[]): Promise<void>;
}
