import { createHash, timingSafeEqual } from "node:crypto";
import type { AuthMode } from "@sentinel/shared";
import type { NextFunction, Request, Response } from "express";
import type { ServerConfig } from "../config/env.js";
import type { Logger } from "../observability/logger.js";
import { sendError } from "./http.js";

export function resolveAuthMode(config: ServerConfig): AuthMode {
  if (config.ADMIN_API_TOKEN) return "token";
  if (config.PUBLIC_DEMO_MODE) return "open-demo";
  return "open-development";
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Constant-time token comparison (hashing first equalises lengths). */
export function tokenMatches(expected: string, provided: string): boolean {
  return timingSafeEqual(digest(expected), digest(provided));
}

declare module "express-serve-static-core" {
  interface Request {
    actor?: string;
  }
}

/**
 * Guards state-changing endpoints.
 * - token mode: requires `Authorization: Bearer <ADMIN_API_TOKEN>`.
 * - open-demo / open-development: no token (simulated data only); still rate limited and audited.
 */
export function requireOperator(config: ServerConfig, logger: Logger) {
  const mode = resolveAuthMode(config);
  const expected = config.ADMIN_API_TOKEN ?? ""; // token mode implies it is set (see resolveAuthMode)
  return (req: Request, res: Response, next: NextFunction): void => {
    if (mode !== "token") {
      req.actor = mode === "open-demo" ? "public-demo" : "local-developer";
      next();
      return;
    }
    const header = req.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) {
      logger.audit({
        action: `${req.method} ${req.baseUrl}${req.path}`,
        actor: "anonymous",
        outcome: "denied",
        detail: "missing token",
      });
      sendError(res, 401, "UNAUTHORIZED", "Operator token required for this action");
      return;
    }
    if (!tokenMatches(expected, (match[1] ?? "").trim())) {
      logger.audit({
        action: `${req.method} ${req.baseUrl}${req.path}`,
        actor: "anonymous",
        outcome: "denied",
        detail: "invalid token",
      });
      sendError(res, 403, "FORBIDDEN", "Operator token is not valid");
      return;
    }
    req.actor = "operator";
    next();
  };
}
