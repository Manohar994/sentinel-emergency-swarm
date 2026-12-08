import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type Express } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { requireOperator, resolveAuthMode } from "./api/auth.js";
import { createErrorHandler } from "./api/errorHandler.js";
import { createHealthRouter, createReadinessRouter } from "./api/health.js";
import { sendError } from "./api/http.js";
import { createSwarmRouter } from "./api/swarmRoutes.js";
import { corsOrigins, loadServerConfig, type ServerConfig } from "./config/env.js";
import { createDatabaseAdapter, type DatabaseAdapter } from "./infrastructure/db/index.js";
import { SwarmRepository } from "./infrastructure/persistence/swarmRepository.js";
import { createLogger, type Logger } from "./observability/logger.js";
import { SwarmService } from "./services/swarmService.js";

export interface AppDependencies {
  config?: ServerConfig;
  db?: DatabaseAdapter;
  logger?: Logger;
  now?: () => string;
  /** Override the static frontend directory (tests). */
  webDistDir?: string;
  /**
   * Serve the built frontend from Express. Defaults to true in production. Set false where a
   * CDN serves the static files (Vercel), so the function only handles /api.
   */
  serveWeb?: boolean;
}

export interface BuiltApp {
  app: Express;
  service: SwarmService;
  config: ServerConfig;
  db: DatabaseAdapter;
}

/** Build the fully wired application: persistence → swarm service → HTTP. */
export async function buildApp(deps: AppDependencies = {}): Promise<BuiltApp> {
  const config = deps.config ?? loadServerConfig();
  const db = deps.db ?? (await createDatabaseAdapter(config));
  const logger =
    deps.logger ?? createLogger(config.LOG_LEVEL ? config.LOG_LEVEL === "info" : config.NODE_ENV !== "test");
  const service = new SwarmService(new SwarmRepository(db), {
    authMode: resolveAuthMode(config),
    environment: config.NODE_ENV,
    ...(deps.now ? { now: deps.now } : {}),
  });
  await service.initialize();
  const app = createApp({ config, db, service, logger, webDistDir: deps.webDistDir, serveWeb: deps.serveWeb });
  return { app, service, config, db };
}

interface CreateAppInput {
  config: ServerConfig;
  db: DatabaseAdapter;
  service: SwarmService;
  logger: Logger;
  webDistDir?: string | undefined;
  serveWeb?: boolean | undefined;
}

export function createApp({ config, db, service, logger, webDistDir, serveWeb }: CreateAppInput): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // Leaflet positions map elements with inline style attributes.
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https://tile.openstreetmap.org", "https://*.tile.openstreetmap.org"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", "data:"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
      // OpenStreetMap tile servers require a Referer (tile usage policy); send the origin only.
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    }),
  );

  const allowedOrigins = new Set(corsOrigins(config));
  app.use(
    "/api",
    cors({
      origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
      methods: ["GET", "POST"],
      allowedHeaders: ["Content-Type", "Authorization"],
      maxAge: 600,
    }),
  );

  const rateLimitHandler = (_req: express.Request, res: express.Response) =>
    sendError(res, 429, "RATE_LIMITED", "Too many requests, please slow down");
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.RATE_LIMIT_PER_MINUTE,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: rateLimitHandler,
    skip: (req) => req.path === "/health" || req.path === "/ready",
  });
  const mutationLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.MUTATION_RATE_LIMIT_PER_MINUTE,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: rateLimitHandler,
  });

  app.use("/api", apiLimiter);
  app.use("/api", express.json({ limit: "32kb", strict: true }));

  app.use("/api/health", createHealthRouter(config, db));
  app.use(
    "/api/ready",
    createReadinessRouter(db, () => service.ready),
  );
  app.use("/api", createSwarmRouter(service, requireOperator(config, logger), mutationLimiter, logger));

  app.use("/api", (_req, res) => {
    sendError(res, 404, "NOT_FOUND", "API route not found");
  });

  if (serveWeb ?? (config.NODE_ENV === "production" || webDistDir !== undefined)) {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const distDir = webDistDir ?? path.resolve(currentDir, "../../web/dist");
    const indexHtmlPath = path.join(distDir, "index.html");

    if (fs.existsSync(indexHtmlPath)) {
      app.use(
        "/assets",
        express.static(path.join(distDir, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }),
      );
      app.use(express.static(distDir, { index: false, maxAge: "5m" }));
      app.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          next();
          return;
        }
        res.setHeader("Cache-Control", "no-cache");
        res.sendFile(indexHtmlPath);
      });
    } else {
      logger.error("frontend bundle not found", { distDir });
    }
  }

  app.use(createErrorHandler(logger));
  return app;
}
