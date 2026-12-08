import request from "supertest";
import { describe, expect, it } from "vitest";
import { HealthStatusSchema } from "@sentinel/shared";
import { createApp } from "../src/app.js";
import { InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";

describe("GET /api/health", () => {
  it("returns 200 OK with a valid HealthStatus payload", async () => {
    const app = createApp({
      config: {
        NODE_ENV: "test",
        PORT: 3001,
        DB_ADAPTER: "memory",
      },
      db: new InMemoryDatabaseAdapter(),
    });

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

    const app = createApp({
      config: {
        NODE_ENV: "test",
        PORT: 3001,
        DB_ADAPTER: "memory",
      },
      db: unavailableDb,
    });

    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: "error",
      service: "sentinel-server",
      message: "Database adapter unavailable",
    });
  });

  it("returns 404 JSON for unknown /api routes and hides x-powered-by", async () => {
    const app = createApp({
      config: {
        NODE_ENV: "test",
        PORT: 3001,
        DB_ADAPTER: "memory",
      },
      db: new InMemoryDatabaseAdapter(),
    });

    const response = await request(app).get("/api/nonexistent");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: "API route not found" });
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});
