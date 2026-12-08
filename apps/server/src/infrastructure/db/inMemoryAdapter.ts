import { ConcurrentUpdateError, type CommitPrecondition, type DatabaseAdapter, type WriteOperation } from "./adapter.js";

/**
 * In-memory development DatabaseAdapter.
 * Intended strictly for local development and automated testing with zero external credentials.
 * Data lives only in process memory and is lost on restart.
 */
export class InMemoryDatabaseAdapter implements DatabaseAdapter {
  public readonly kind = "memory" as const;
  private store = new Map<string, Map<string, unknown>>();

  async ping(): Promise<boolean> {
    return true;
  }

  async get<T>(collection: string, id: string): Promise<T | null> {
    const bucket = this.store.get(collection);
    if (!bucket || !bucket.has(id)) {
      return null;
    }
    return structuredClone(bucket.get(id)) as T;
  }

  async set<T>(collection: string, id: string, value: T): Promise<void> {
    this.bucket(this.store, collection).set(id, structuredClone(value));
  }

  async list<T>(collection: string): Promise<T[]> {
    const bucket = this.store.get(collection);
    if (!bucket) {
      return [];
    }
    return Array.from(bucket.values(), (item) => structuredClone(item) as T);
  }

  async delete(collection: string, id: string): Promise<boolean> {
    const bucket = this.store.get(collection);
    if (!bucket) {
      return false;
    }
    return bucket.delete(id);
  }

  async commit(operations: WriteOperation[], precondition?: CommitPrecondition): Promise<void> {
    if (precondition) {
      const current = this.store.get(precondition.collection)?.get(precondition.id) ?? null;
      if (JSON.stringify(current) !== JSON.stringify(precondition.expected ?? null)) {
        throw new ConcurrentUpdateError();
      }
    }
    // Stage on a copy, then swap: a failure part-way through leaves the store untouched.
    const staged = new Map<string, Map<string, unknown>>();
    for (const [name, bucket] of this.store) staged.set(name, new Map(bucket));
    for (const op of operations) {
      if (op.type === "set") {
        this.bucket(staged, op.collection).set(op.id, structuredClone(op.value));
      } else {
        staged.get(op.collection)?.delete(op.id);
      }
    }
    this.store = staged;
  }

  private bucket(root: Map<string, Map<string, unknown>>, collection: string): Map<string, unknown> {
    let bucket = root.get(collection);
    if (!bucket) {
      bucket = new Map<string, unknown>();
      root.set(collection, bucket);
    }
    return bucket;
  }
}
