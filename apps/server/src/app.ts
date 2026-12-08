import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { createHealthRouter } from "./api/health.js";
import { loadServerConfig, type ServerConfig } from "./config/env.js";
import { createDatabaseAdapter, type DatabaseAdapter } from "./infrastructure/db/index.js";

export interface AppDependencies {
  config?: ServerConfig;
  db?: DatabaseAdapter;
}

export function createApp(deps: AppDependencies = {}): Express {
  const config = deps.config ?? loadServerConfig();
  const db = deps.db ?? createDatabaseAdapter(config.DB_ADAPTER);

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.use("/api/health", createHealthRouter(config, db));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  if (config.NODE_ENV === "production") {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const webDistDir = path.resolve(currentDir, "../../web/dist");
    const indexHtmlPath = path.join(webDistDir, "index.html");

    if (fs.existsSync(webDistDir)) {
      app.use(express.static(webDistDir));
      app.use((req, res, next) => {
        if (req.method !== "GET" || !fs.existsSync(indexHtmlPath)) {
          next();
          return;
        }
        res.sendFile(indexHtmlPath);
      });
    }
  }

  app.use(apiErrorHandler);

  return app;
}

export function apiErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({ error: "Invalid JSON payload" });
    return;
  }
  res.status(500).json({ error: "Internal server error" });
}
