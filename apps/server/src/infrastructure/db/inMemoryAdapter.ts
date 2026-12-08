import type { DatabaseAdapter } from "./adapter.js";

/**
 * In-memory development DatabaseAdapter.
 * Intended strictly for local development and automated testing with zero external credentials.
 */
export class InMemoryDatabaseAdapter implements DatabaseAdapter {
  public readonly kind = "memory" as const;
  private readonly store = new Map<string, Map<string, unknown>>();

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
    let bucket = this.store.get(collection);
    if (!bucket) {
      bucket = new Map<string, unknown>();
      this.store.set(collection, bucket);
    }
    bucket.set(id, structuredClone(value));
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
}
