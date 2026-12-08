import { HealthStatusSchema } from "@sentinel/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";
import { testApp } from "./helpers.js";

describe("GET /api/health", () => {
  it("returns 200 OK with a valid HealthStatus payload", async () => {
    const { app } = await testApp();

    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    const parsed = HealthStatusSchema.safeParse(response.body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBe("ok");
      expect(parsed.data.service).toBe("sentinel-server");
      expect(parsed.data.databaseAdapter).toBe("memory");
    }
  });

  it("returns 503 when the database adapter ping fails", async () => {
    const unavailableDb = new InMemoryDatabaseAdapter();
    unavailableDb.ping = async () => false;

    const { app } = await testApp({}, unavailableDb);

    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: "error",
      service: "sentinel-server",
      message: "Database adapter unavailable",
    });
  });

  it("returns 404 JSON for unknown /api routes and hides x-powered-by", async () => {
    const { app } = await testApp();

    const response = await request(app).get("/api/nonexistent");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ ok: false, error: { code: "NOT_FOUND", message: "API route not found" } });
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("reports readiness once swarm state is loaded, and 503 when the database is down", async () => {
    const db = new InMemoryDatabaseAdapter();
    const { app } = await testApp({}, db);
    const ready = await request(app).get("/api/ready");
    expect(ready.status).toBe(200);
    expect(ready.body.data).toEqual({ ready: true, database: "reachable", swarmState: "loaded" });

    db.ping = async () => false;
    const notReady = await request(app).get("/api/ready");
    expect(notReady.status).toBe(503);
    expect(notReady.body.data.ready).toBe(false);
  });
});
