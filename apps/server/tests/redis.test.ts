import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadServerConfig } from "../src/config/env.js";
import { ConcurrentUpdateError } from "../src/infrastructure/db/adapter.js";
import { RedisRestDatabaseAdapter } from "../src/infrastructure/db/redisAdapter.js";
import { SwarmRepository } from "../src/infrastructure/persistence/swarmRepository.js";
import { SwarmService } from "../src/services/swarmService.js";
import { fixedClock } from "./helpers.js";
import {
  EMULATOR_TOKEN,
  EMULATOR_URL,
  hasRedis,
  startUpstashEmulator,
  type UpstashEmulator,
} from "./support/upstashEmulator.js";

describe("Redis configuration", () => {
  it("accepts the variable names Vercel's Upstash integration injects", () => {
    const config = loadServerConfig({
      NODE_ENV: "test",
      DB_ADAPTER: "redis",
      KV_REST_API_URL: "https://example.upstash.io",
      KV_REST_API_TOKEN: "abc",
    } as never);
    expect(config.REDIS_REST_URL).toBe("https://example.upstash.io");
    expect(config.REDIS_REST_TOKEN).toBe("abc");

    const upstash = loadServerConfig({
      NODE_ENV: "test",
      DB_ADAPTER: "redis",
      UPSTASH_REDIS_REST_URL: "https://other.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "def",
    } as never);
    expect(upstash.REDIS_REST_URL).toBe("https://other.upstash.io");
  });

  it("refuses DB_ADAPTER=redis without a URL and token", () => {
    expect(() => loadServerConfig({ NODE_ENV: "test", DB_ADAPTER: "redis" } as never)).toThrow(/REDIS_REST_URL/);
  });

  it("does not leak the response body when a command fails", async () => {
    const db = new RedisRestDatabaseAdapter({
      url: "https://example.invalid",
      token: "t",
      prefix: "p:",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: "secret detail" }), { status: 400 })) as typeof fetch,
    });
    await expect(db.get("c", "a")).rejects.toThrow("Redis command HGET failed (HTTP 400)");
    expect(await db.ping()).toBe(false);
  });
});

describe.runIf(hasRedis)("Redis adapter against a real redis-server", () => {
  let emulator: UpstashEmulator;
  const options = { authMode: "open-development" as const, environment: "test" as const };
  const adapter = (prefix = "sentinel:") =>
    new RedisRestDatabaseAdapter({ url: EMULATOR_URL, token: EMULATOR_TOKEN, prefix, fetchImpl: emulator.fetch });
  const service = (db = adapter()) => new SwarmService(new SwarmRepository(db), { ...options, now: fixedClock() });
  /** Bypass the 500 ms sync throttle so a test can sync immediately. */
  const forceSync = async (svc: SwarmService) => {
    (svc as unknown as { lastSync: number }).lastSync = 0;
    await svc.sync();
  };

  beforeAll(async () => {
    emulator = await startUpstashEmulator();
  });
  afterAll(async () => {
    await emulator?.stop();
  });
  beforeEach(async () => {
    await emulator.flush();
  });

  it("supports get/set/list/delete and ping", async () => {
    const db = adapter();
    expect(await db.ping()).toBe(true);
    await db.set("c", "a", { n: 1 });
    await db.set("c", "b", { n: 2 });
    expect(await db.get("c", "a")).toEqual({ n: 1 });
    expect((await db.list<{ n: number }>("c")).map((v) => v.n).sort()).toEqual([1, 2]);
    expect(await db.delete("c", "a")).toBe(true);
    expect(await db.delete("c", "a")).toBe(false);
    expect(await db.get("c", "a")).toBeNull();
  });

  it("commits atomically and rejects a stale precondition without writing anything", async () => {
    const db = adapter();
    await db.commit(
      [
        { type: "set", collection: "meta", id: "version", value: { version: 1 } },
        { type: "set", collection: "c", id: "a", value: { n: 1 } },
      ],
      { collection: "meta", id: "version", expected: null },
    );
    await expect(
      db.commit([{ type: "set", collection: "c", id: "a", value: { n: 99 } }], {
        collection: "meta",
        id: "version",
        expected: null,
      }),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
    await expect(
      db.commit([{ type: "set", collection: "c", id: "a", value: { n: 99 } }], {
        collection: "meta",
        id: "version",
        expected: { version: 7 },
      }),
    ).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(await db.get("c", "a")).toEqual({ n: 1 });

    await db.commit(
      [
        { type: "set", collection: "meta", id: "version", value: { version: 2 } },
        { type: "delete", collection: "c", id: "a" },
      ],
      { collection: "meta", id: "version", expected: { version: 1 } },
    );
    expect(await db.get("c", "a")).toBeNull();
  });

  it("keys collections under the configured prefix", async () => {
    await adapter("one:").set("c", "a", 1);
    expect(await adapter("two:").get("c", "a")).toBeNull();
    expect(await adapter("one:").get("c", "a")).toBe(1);
  });

  it("persists the swarm and reloads it in a fresh instance", async () => {
    const first = service();
    await first.initialize();
    await first.simulate({ type: "new_critical_emergency" }, "test");
    await first.simulate({ type: "road_closure", roadId: "R-04" }, "test");

    const restarted = service();
    await restarted.initialize();
    expect(restarted.getState()).toEqual(first.getState());
    expect(restarted.listRuns(10).map((r) => r.id)).toEqual(["RUN-0003", "RUN-0002", "RUN-0001"]);
  });

  it("keeps several instances (serverless) consistent through the shared store", async () => {
    const a = service();
    const b = service();
    await Promise.all([a.initialize(), b.initialize()]);
    expect(b.getState()).toEqual(a.getState()); // only one seeded; the other loaded it

    await a.simulate({ type: "new_critical_emergency" }, "test");
    // b is stale, but a mutation re-reads the version first, so it builds on a's commit.
    await b.simulate({ type: "road_closure", roadId: "R-04" }, "test");
    expect(b.getState().counters.run).toBe(3);

    await forceSync(a);
    expect(a.getState()).toEqual(b.getState());
    expect(a.listRuns(10).map((r) => r.id)).toEqual(["RUN-0003", "RUN-0002", "RUN-0001"]);
  });

  it("retries when another instance commits between the version check and the write", async () => {
    const a = service();
    const b = service();
    await a.initialize();
    await b.initialize();

    // Make b's first commit lose a race: just before it writes, a commits.
    const repo = (b as unknown as { repository: SwarmRepository }).repository;
    const original = repo.commit.bind(repo);
    let raced = false;
    repo.commit = async (...args) => {
      if (!raced) {
        raced = true;
        await a.simulate({ type: "new_critical_emergency" }, "test");
      }
      return original(...args);
    };

    await b.simulate({ type: "road_closure", roadId: "R-04" }, "test");
    expect(raced).toBe(true);
    expect(b.getState().counters.run).toBe(3);
    expect(b.listRuns(10).map((r) => r.id)).toEqual(["RUN-0003", "RUN-0002", "RUN-0001"]);
  });
});
