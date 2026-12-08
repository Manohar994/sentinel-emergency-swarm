import { describe, expect, it } from "vitest";
import { loadServerConfig } from "../src/config/env.js";
import { type FirestoreClient, FirestoreDatabaseAdapter } from "../src/infrastructure/db/firestoreAdapter.js";
import { InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";
import { SwarmRepository } from "../src/infrastructure/persistence/swarmRepository.js";
import { SwarmService } from "../src/services/swarmService.js";
import { fixedClock } from "./helpers.js";

/** In-process fake of the subset of the Firestore client the adapter uses. */
function fakeFirestore() {
  const data = new Map<string, unknown>();
  let commits = 0;
  const doc = (path: string) => ({
    path,
    async get() {
      return { exists: data.has(path), data: () => structuredClone(data.get(path)) };
    },
    async set(v: unknown) {
      data.set(path, structuredClone(v));
    },
    async delete() {
      data.delete(path);
    },
  });
  const client: FirestoreClient = {
    collection: (name) => ({
      doc: (id) => doc(`${name}/${id}`),
      async get() {
        return {
          docs: [...data.entries()]
            .filter(([k]) => k.startsWith(`${name}/`))
            .map(([, v]) => ({ exists: true, data: () => structuredClone(v) })),
        };
      },
    }),
    batch() {
      const ops: Array<() => void> = [];
      return {
        set: (ref, v) => ops.push(() => data.set((ref as unknown as { path: string }).path, structuredClone(v))),
        delete: (ref) => ops.push(() => data.delete((ref as unknown as { path: string }).path)),
        async commit() {
          commits += 1;
          for (const op of ops) op();
        },
      };
    },
  };
  return { client, data, commits: () => commits };
}

describe("Database adapters", () => {
  it("in-memory commit is atomic and isolates stored values", async () => {
    const db = new InMemoryDatabaseAdapter();
    const value = { n: 1 };
    await db.commit([{ type: "set", collection: "c", id: "a", value }]);
    value.n = 2;
    expect(await db.get("c", "a")).toEqual({ n: 1 });
    await db.commit([{ type: "delete", collection: "c", id: "a" }]);
    expect(await db.get("c", "a")).toBeNull();
  });

  it("Firestore adapter prefixes collections and commits in batches", async () => {
    const fake = fakeFirestore();
    const db = new FirestoreDatabaseAdapter(fake.client, "sentinel_");
    await db.commit([
      { type: "set", collection: "incidents", id: "INC-0001", value: { id: "INC-0001", optional: undefined } },
      { type: "set", collection: "meta", id: "state", value: { version: 1 } },
    ]);
    expect(fake.commits()).toBe(1);
    expect([...fake.data.keys()].sort()).toEqual(["sentinel_incidents/INC-0001", "sentinel_meta/state"]);
    expect(await db.get("incidents", "INC-0001")).toEqual({ id: "INC-0001" });
    expect(await db.list("incidents")).toHaveLength(1);
    expect(await db.ping()).toBe(true);
  });
});

describe("Swarm persistence", () => {
  const options = { authMode: "open-development" as const, environment: "test" as const };

  it("persists incidents, resources, allocations, events and runs and reloads them after restart", async () => {
    const fake = fakeFirestore();
    const db = new FirestoreDatabaseAdapter(fake.client, "t_");
    const first = new SwarmService(new SwarmRepository(db), { ...options, now: fixedClock() });
    await first.initialize();
    await first.simulate({ type: "new_critical_emergency" }, "test");
    await first.simulate({ type: "road_closure", roadId: "R-04" }, "test");

    const restarted = new SwarmService(new SwarmRepository(db), { ...options, now: fixedClock() });
    await restarted.initialize();
    expect(restarted.getState()).toEqual(first.getState());
    expect(restarted.listRuns(10).map((r) => r.id)).toEqual(["RUN-0003", "RUN-0002", "RUN-0001"]);
  });

  it("writes only changed documents per run", () => {
    const repo = new SwarmRepository(new InMemoryDatabaseAdapter());
    const service = new SwarmService(repo, { ...options, now: fixedClock() });
    return service.initialize().then(async () => {
      const before = structuredClone(service.getState());
      const result = await service.simulate({ type: "road_closure", roadId: "R-04" }, "test");
      const ops = repo.diff(before, service.getState(), result.run, service.getState().events.at(-1)!);
      const roadOps = ops.filter((o) => o.type === "set" && o.collection === "roads");
      expect(roadOps.map((o) => o.id)).toEqual(["R-04"]);
      expect(ops.some((o) => o.collection === "incidents")).toBe(false);
    });
  });
});

describe("Environment validation", () => {
  it("applies safe defaults", () => {
    const config = loadServerConfig({});
    expect(config).toMatchObject({
      NODE_ENV: "development",
      PORT: 3001,
      DB_ADAPTER: "memory",
      PUBLIC_DEMO_MODE: false,
    });
  });

  it("refuses production without an operator token or explicit public demo mode", () => {
    expect(() => loadServerConfig({ NODE_ENV: "production" })).toThrow(/ADMIN_API_TOKEN/);
    expect(loadServerConfig({ NODE_ENV: "production", PUBLIC_DEMO_MODE: "true" }).PUBLIC_DEMO_MODE).toBe(true);
    expect(() => loadServerConfig({ NODE_ENV: "production", ADMIN_API_TOKEN: "short" })).toThrow(/24 characters/);
  });

  it("rejects invalid ports and adapters without echoing secret values", () => {
    expect(() => loadServerConfig({ PORT: "99999" })).toThrow(/PORT/);
    expect(() => loadServerConfig({ DB_ADAPTER: "mysql" })).toThrow(/DB_ADAPTER/);
    try {
      loadServerConfig({ ADMIN_API_TOKEN: "secret-but-too-short" });
    } catch (err) {
      expect(String(err)).not.toContain("secret-but-too-short");
    }
  });
});
