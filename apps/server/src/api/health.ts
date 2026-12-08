import { HealthStatusSchema } from "@sentinel/shared";
import { Router } from "express";
import type { ServerConfig } from "../config/env.js";
import type { DatabaseAdapter } from "../infrastructure/db/index.js";

/** Liveness: the process is up and the database adapter answers. */
export function createHealthRouter(config: ServerConfig, db: DatabaseAdapter): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    let dbReady = false;
    try {
      dbReady = await db.ping();
    } catch {
      dbReady = false;
    }
    if (!dbReady) {
      res.status(503).json({
        status: "error",
        service: "sentinel-server",
        message: "Database adapter unavailable",
      });
      return;
    }

    const payload = HealthStatusSchema.parse({
      status: "ok",
      service: "sentinel-server",
      timestamp: new Date().toISOString(),
      environment: config.NODE_ENV,
      databaseAdapter: db.kind,
    });

    res.status(200).json(payload);
  });

  return router;
}

/** Readiness: swarm state is loaded and persistence is reachable. */
export function createReadinessRouter(db: DatabaseAdapter, isReady: () => boolean): Router {
  const router = Router();
  router.get("/", async (_req, res) => {
    let dbReady = false;
    try {
      dbReady = await db.ping();
    } catch {
      dbReady = false;
    }
    const ready = dbReady && isReady();
    res.status(ready ? 200 : 503).json({
      ok: ready,
      data: { ready, database: dbReady ? "reachable" : "unreachable", swarmState: isReady() ? "loaded" : "not_loaded" },
    });
  });
  return router;
}
