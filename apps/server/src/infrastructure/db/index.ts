import type { ServerConfig } from "../../config/env.js";
import type { DatabaseAdapter } from "./adapter.js";
import { createFirestoreDatabaseAdapter } from "./firestoreAdapter.js";
import { InMemoryDatabaseAdapter } from "./inMemoryAdapter.js";
import { RedisRestDatabaseAdapter } from "./redisAdapter.js";

export type { CommitPrecondition, DatabaseAdapter, DatabaseAdapterKind, WriteOperation } from "./adapter.js";
export { ConcurrentUpdateError } from "./adapter.js";
export { FirestoreDatabaseAdapter } from "./firestoreAdapter.js";
export { InMemoryDatabaseAdapter } from "./inMemoryAdapter.js";
export { RedisRestDatabaseAdapter } from "./redisAdapter.js";

export async function createDatabaseAdapter(config: ServerConfig): Promise<DatabaseAdapter> {
  if (config.DB_ADAPTER === "memory") {
    return new InMemoryDatabaseAdapter();
  }
  if (config.DB_ADAPTER === "redis") {
    // loadServerConfig already rejects DB_ADAPTER=redis without both values.
    if (!config.REDIS_REST_URL || !config.REDIS_REST_TOKEN)
      throw new Error("DB_ADAPTER=redis requires REDIS_REST_URL and REDIS_REST_TOKEN");
    return new RedisRestDatabaseAdapter({
      url: config.REDIS_REST_URL,
      token: config.REDIS_REST_TOKEN,
      prefix: config.REDIS_KEY_PREFIX,
    });
  }
  return createFirestoreDatabaseAdapter({
    projectId: config.GCP_PROJECT_ID,
    databaseId: config.FIRESTORE_DATABASE_ID,
    collectionPrefix: config.FIRESTORE_COLLECTION_PREFIX,
  });
}
