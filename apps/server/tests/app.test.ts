import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { apiErrorHandler, createApp } from "../src/app.js";
import { InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";

describe("Express app middleware ordering & error handling", () => {
  it("returns 400 JSON for malformed JSON payloads before route matching", async () => {
    const app = createApp({
      config: {
        NODE_ENV: "test",
        PORT: 3001,
        DB_ADAPTER: "memory",
      },
      db: new InMemoryDatabaseAdapter(),
    });

    const response = await request(app)
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Invalid JSON payload" });
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns 500 JSON without leaking stack traces on unexpected server errors", async () => {
    const app = express();
    app.disable("x-powered-by");
    app.get("/api/boom", () => {
      throw new Error("Simulated unexpected database failure");
    });
    app.use(apiErrorHandler);

    const response = await request(app).get("/api/boom");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "Internal server error" });
    expect(JSON.stringify(response.body)).not.toContain("Simulated unexpected");
  });
});
