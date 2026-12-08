import type { DatabaseAdapter } from "./adapter.js";

/**
 * Reserved location for the production Google Cloud Firestore adapter (server-side only).
 *
 * Planned integration:
 * 1. Add `firebase-admin` strictly to `apps/server/package.json`.
 * 2. Initialize Firebase Admin SDK with Application Default Credentials (Cloud Run)
 *    or `GOOGLE_APPLICATION_CREDENTIALS` in controlled environments.
 * 3. Implement the `DatabaseAdapter` methods against Firestore collections.
 */
export function createFirestoreDatabaseAdapter(): DatabaseAdapter {
  throw new Error(
    "FirestoreDatabaseAdapter is not implemented yet. Use DB_ADAPTER=memory for local development.",
  );
}
