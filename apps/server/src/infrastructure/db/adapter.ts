export type DatabaseAdapterKind = "memory" | "firestore";

/**
 * Persistence boundary decoupling SENTINEL server modules from any specific database SDK.
 * Local development and tests use InMemoryDatabaseAdapter; production will plug in a
 * server-only Firestore implementation under ./firestoreAdapter.ts.
 */
export interface DatabaseAdapter {
  readonly kind: DatabaseAdapterKind;
  ping(): Promise<boolean>;
  get<T>(collection: string, id: string): Promise<T | null>;
  set<T>(collection: string, id: string, value: T): Promise<void>;
  list<T>(collection: string): Promise<T[]>;
  delete(collection: string, id: string): Promise<boolean>;
}
