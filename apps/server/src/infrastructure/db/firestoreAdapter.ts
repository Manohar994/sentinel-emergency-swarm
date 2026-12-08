import type { DatabaseAdapter, WriteOperation } from "./adapter.js";

/**
 * Minimal structural view of the @google-cloud/firestore client used by this adapter.
 * Declaring it here keeps the SDK out of the type surface and lets tests inject a fake.
 */
export interface FirestoreDocSnapshot {
  exists: boolean;
  data(): unknown;
}
export interface FirestoreDocRef {
  get(): Promise<FirestoreDocSnapshot>;
  set(value: unknown): Promise<unknown>;
  delete(): Promise<unknown>;
}
export interface FirestoreCollectionRef {
  doc(id: string): FirestoreDocRef;
  get(): Promise<{ docs: FirestoreDocSnapshot[] }>;
}
export interface FirestoreBatch {
  set(ref: FirestoreDocRef, value: unknown): unknown;
  delete(ref: FirestoreDocRef): unknown;
  commit(): Promise<unknown>;
}
export interface FirestoreClient {
  collection(path: string): FirestoreCollectionRef;
  batch(): FirestoreBatch;
}

export interface FirestoreAdapterOptions {
  projectId?: string;
  databaseId?: string;
  collectionPrefix: string;
}

/** Firestore allows 500 writes per batch; stay below it. */
export const FIRESTORE_BATCH_LIMIT = 450;

/**
 * Production persistence on Google Cloud Firestore (server-side only).
 * Credentials come from Application Default Credentials (the Cloud Run service account);
 * no key material is read from the repository or sent to the browser.
 */
export class FirestoreDatabaseAdapter implements DatabaseAdapter {
  public readonly kind = "firestore" as const;

  constructor(
    private readonly client: FirestoreClient,
    private readonly prefix: string,
  ) {}

  private col(collection: string): FirestoreCollectionRef {
    return this.client.collection(`${this.prefix}${collection}`);
  }

  async ping(): Promise<boolean> {
    try {
      await withTimeout(this.col("_health").doc("ping").get(), 5000);
      return true;
    } catch {
      return false;
    }
  }

  async get<T>(collection: string, id: string): Promise<T | null> {
    const snap = await this.col(collection).doc(id).get();
    return snap.exists ? (snap.data() as T) : null;
  }

  async set<T>(collection: string, id: string, value: T): Promise<void> {
    await this.col(collection).doc(id).set(toFirestore(value));
  }

  async list<T>(collection: string): Promise<T[]> {
    const snap = await this.col(collection).get();
    return snap.docs.map((doc) => doc.data() as T);
  }

  async delete(collection: string, id: string): Promise<boolean> {
    const ref = this.col(collection).doc(id);
    const snap = await ref.get();
    if (!snap.exists) return false;
    await ref.delete();
    return true;
  }

  /**
   * Commits through Firestore WriteBatch (atomic). Coordinator runs stay far below the batch
   * limit; only an exceptionally large reset is split into several batches.
   * The optimistic precondition is not enforced here: Firestore deployments run a single
   * coordinator instance (Cloud Run --max-instances 1).
   */
  async commit(operations: WriteOperation[]): Promise<void> {
    for (let start = 0; start < operations.length; start += FIRESTORE_BATCH_LIMIT) {
      const batch = this.client.batch();
      for (const op of operations.slice(start, start + FIRESTORE_BATCH_LIMIT)) {
        const ref = this.col(op.collection).doc(op.id);
        if (op.type === "set") batch.set(ref, toFirestore(op.value));
        else batch.delete(ref);
      }
      await batch.commit();
    }
  }
}

/** Firestore rejects `undefined`; JSON round-trip drops it and guarantees plain data. */
function toFirestore(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Firestore ping timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Lazily loads the SDK so memory mode never imports it. */
export async function createFirestoreDatabaseAdapter(options: FirestoreAdapterOptions): Promise<DatabaseAdapter> {
  const { Firestore } = await import("@google-cloud/firestore");
  const client = new Firestore({
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.databaseId ? { databaseId: options.databaseId } : {}),
    ignoreUndefinedProperties: true,
  });
  return new FirestoreDatabaseAdapter(client as unknown as FirestoreClient, options.collectionPrefix);
}
