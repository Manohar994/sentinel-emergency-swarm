import type { ServerConfig } from "../../config/env.js";
import type { DatabaseAdapter } from "./adapter.js";
import { createFirestoreDatabaseAdapter } from "./firestoreAdapter.js";
import { InMemoryDatabaseAdapter } from "./inMemoryAdapter.js";

export type { DatabaseAdapter, DatabaseAdapterKind, WriteOperation } from "./adapter.js";
export { InMemoryDatabaseAdapter } from "./inMemoryAdapter.js";
export { FirestoreDatabaseAdapter } from "./firestoreAdapter.js";

export async function createDatabaseAdapter(config: ServerConfig): Promise<DatabaseAdapter> {
  if (config.DB_ADAPTER === "memory") {
    return new InMemoryDatabaseAdapter();
  }
  return createFirestoreDatabaseAdapter({
    projectId: config.GCP_PROJECT_ID,
    databaseId: config.FIRESTORE_DATABASE_ID,
    collectionPrefix: config.FIRESTORE_COLLECTION_PREFIX,
  });
}
