import type { DatabaseAdapter, DatabaseAdapterKind } from "./adapter.js";
import { createFirestoreDatabaseAdapter } from "./firestoreAdapter.js";
import { InMemoryDatabaseAdapter } from "./inMemoryAdapter.js";

export type { DatabaseAdapter, DatabaseAdapterKind } from "./adapter.js";
export { InMemoryDatabaseAdapter } from "./inMemoryAdapter.js";

export function createDatabaseAdapter(kind: DatabaseAdapterKind): DatabaseAdapter {
  if (kind === "memory") {
    return new InMemoryDatabaseAdapter();
  }
  return createFirestoreDatabaseAdapter();
}
