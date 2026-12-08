import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { DomainError } from "../agents/errors.js";
import type { Logger } from "../observability/logger.js";
import { ConcurrentModificationError, PersistenceError } from "../services/swarmService.js";
import { sendError } from "./http.js";

export const DOMAIN_STATUS: Record<DomainError["code"], number> = {
  VALIDATION_FAILED: 422,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVARIANT_VIOLATION: 409,
};

/** Centralised error mapping. Never returns stack traces or internal messages. */
export function createErrorHandler(logger: Logger) {
  return function apiErrorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status =
      typeof err === "object" && err !== null && "status" in err ? (err as { status?: number }).status : undefined;
    const type = typeof err === "object" && err !== null && "type" in err ? (err as { type?: string }).type : undefined;
    if (err instanceof SyntaxError && status === 400) {
      sendError(res, 400, "INVALID_JSON", "Invalid JSON payload");
      return;
    }
    if (type === "entity.too.large") {
      sendError(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large");
      return;
    }
    if (status === 415 || type === "encoding.unsupported" || type === "charset.unsupported") {
      sendError(res, 415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported request encoding");
      return;
    }
    if (err instanceof ZodError) {
      sendError(res, 400, "VALIDATION_ERROR", "Request validation failed", {
        details: err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
      return;
    }
    if (err instanceof DomainError) {
      sendError(res, DOMAIN_STATUS[err.code], err.code, err.message, { details: err.details });
      return;
    }
    if (err instanceof ConcurrentModificationError) {
      sendError(res, 409, "CONCURRENT_UPDATE", err.message);
      return;
    }
    if (err instanceof PersistenceError) {
      logger.error("persistence failure", { path: req.path });
      sendError(res, 503, "PERSISTENCE_UNAVAILABLE", err.message);
      return;
    }
    if (typeof status === "number" && status >= 400 && status < 500) {
      // Other client errors raised by middleware (e.g. a missing static asset → 404).
      sendError(
        res,
        status,
        status === 404 ? "NOT_FOUND" : "BAD_REQUEST",
        status === 404 ? "Not found" : "Bad request",
      );
      return;
    }
    logger.error("unhandled error", { path: req.path, name: err instanceof Error ? err.name : typeof err });
    sendError(res, 500, "INTERNAL_ERROR", "Internal server error");
  };
}
