import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createErrorHandler } from "../src/api/errorHandler.js";
import { silentLogger } from "../src/observability/logger.js";
import { testApp } from "./helpers.js";

describe("Express app middleware ordering & error handling", () => {
  it("returns 400 JSON for malformed JSON payloads before route matching", async () => {
    const { app } = await testApp();

    const response = await request(app).post("/api/health").set("Content-Type", "application/json").send('{"broken":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ ok: false, error: { code: "INVALID_JSON", message: "Invalid JSON payload" } });
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns 500 JSON without leaking stack traces on unexpected server errors", async () => {
    const app = express();
    app.disable("x-powered-by");
    app.get("/api/boom", () => {
      throw new Error("Simulated unexpected database failure");
    });
    app.use(createErrorHandler(silentLogger));

    const response = await request(app).get("/api/boom");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
    expect(JSON.stringify(response.body)).not.toContain("Simulated unexpected");
    expect(JSON.stringify(response.body)).not.toContain("at ");
  });

  it("rejects oversized payloads with 413", async () => {
    const { app } = await testApp();
    const response = await request(app)
      .post("/api/incidents")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ title: "x".repeat(40_000) }));
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("sets security headers (CSP, nosniff, frame protection)", async () => {
    const { app } = await testApp();
    const response = await request(app).get("/api/state");
    expect(response.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-frame-options"]).toBeDefined();
  });

  it("only grants CORS to configured origins", async () => {
    const { app } = await testApp({ CORS_ORIGINS: "https://allowed.example" });
    const allowed = await request(app).get("/api/state").set("Origin", "https://allowed.example");
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://allowed.example");
    const denied = await request(app).get("/api/state").set("Origin", "https://evil.example");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("Production static serving", () => {
  it("serves the SPA, deep links and assets, and 404s missing assets", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sentinel-web-"));
    fs.mkdirSync(path.join(dir, "assets"));
    fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>SENTINEL</title>");
    fs.writeFileSync(path.join(dir, "assets", "app.js"), "console.log(1)");
    const { buildApp } = await import("../src/app.js");
    const { testConfig, fixedClock } = await import("./helpers.js");
    const { InMemoryDatabaseAdapter } = await import("../src/infrastructure/db/index.js");
    const { app } = await buildApp({
      config: testConfig(),
      db: new InMemoryDatabaseAdapter(),
      now: fixedClock(),
      webDistDir: dir,
    });

    const home = await request(app).get("/");
    expect(home.status).toBe(200);
    expect(home.text).toContain("SENTINEL");
    expect((await request(app).get("/incidents/deep-link")).status).toBe(200);
    const asset = await request(app).get("/assets/app.js");
    expect(asset.status).toBe(200);
    expect(asset.headers["cache-control"]).toContain("immutable");
    const missing = await request(app).get("/assets/missing.js");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("NOT_FOUND");
    // API 404s are never swallowed by the SPA fallback.
    expect((await request(app).get("/api/unknown")).status).toBe(404);
  });
});
