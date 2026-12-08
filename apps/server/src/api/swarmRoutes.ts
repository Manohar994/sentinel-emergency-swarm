import {
  availableUnits,
  HistoryQuerySchema,
  IdParamSchema,
  IncidentReportSchema,
  RESOURCE_CATEGORIES,
  SimulationEventInputSchema,
} from "@sentinel/shared";
import { type Request, type Response, Router } from "express";
import { z } from "zod";
import type { Logger } from "../observability/logger.js";
import type { ExecutionResult, SwarmService } from "../services/swarmService.js";
import { DOMAIN_STATUS } from "./errorHandler.js";
import { sendError, sendOk } from "./http.js";

type Guard = (req: Request, res: Response, next: () => void) => void;

const AllocationQuerySchema = z.object({
  status: z.enum(["active", "invalidated", "preempted", "returned", "consumed", "all"]).default("all"),
});
const IncidentQuerySchema = z.object({
  status: z.enum(["active", "resolved", "all"]).default("all"),
});

/**
 * HTTP adapter over the SwarmService. Routes only parse/validate input and map results;
 * all decision logic lives in the agents.
 */
export function createSwarmRouter(
  service: SwarmService,
  operatorGuard: Guard,
  mutationLimiter: Guard,
  logger: Logger,
): Router {
  const router = Router();
  const mutate = [mutationLimiter, operatorGuard];

  // Reads first catch up with commits made by other instances sharing the store. If the store
  // is briefly unreachable, serve the last known state rather than failing the dashboard.
  router.use(async (req, _res, next) => {
    if (req.method === "GET") {
      try {
        await service.sync();
      } catch {
        logger.error("state sync failed; serving cached state");
      }
    }
    next();
  });

  /** Map an execution result: committed → 2xx, rejected run → mapped 4xx with the run id. */
  function respond(res: Response, action: string, actor: string, result: ExecutionResult, successStatus = 200): void {
    logger.audit({
      action,
      actor,
      outcome: result.error ? "rejected" : "committed",
      runId: result.run.id,
      ...(result.error ? { detail: result.error.code } : {}),
    });
    if (result.error) {
      sendError(res, DOMAIN_STATUS[result.error.code], result.error.code, result.error.message, {
        details: result.error.details,
        runId: result.run.id,
      });
      return;
    }
    sendOk(res, { run: result.run, snapshot: result.snapshot }, successStatus);
  }

  router.get("/state", (_req, res) => sendOk(res, service.snapshot()));

  router.get("/status", (_req, res) => {
    const snapshot = service.snapshot();
    sendOk(res, {
      system: snapshot.system,
      stats: snapshot.stats,
      stateVersion: snapshot.state.version,
      planStatus: snapshot.state.plan?.status ?? null,
      latestRunId: snapshot.latestRun?.id ?? null,
    });
  });

  router.get("/incidents", (req, res) => {
    const { status } = IncidentQuerySchema.parse(req.query);
    const incidents = service.getState().incidents.filter((i) => status === "all" || i.status === status);
    sendOk(res, incidents);
  });

  router.get("/incidents/:id", (req, res) => {
    const id = IdParamSchema.parse(req.params.id);
    const state = service.getState();
    const incident = state.incidents.find((i) => i.id === id);
    if (!incident) {
      sendError(res, 404, "NOT_FOUND", `Incident ${id} does not exist`);
      return;
    }
    sendOk(res, {
      incident,
      allocations: state.allocations.filter((a) => a.incidentId === id),
      plan: state.plan?.entries.find((e) => e.incidentId === id) ?? null,
    });
  });

  router.post("/incidents", ...mutate, async (req, res) => {
    const report = IncidentReportSchema.parse(req.body);
    respond(
      res,
      "incident.report",
      req.actor ?? "unknown",
      await service.reportIncident(report, req.actor ?? "unknown"),
      201,
    );
  });

  router.post("/incidents/:id/resolve", ...mutate, async (req, res) => {
    const id = IdParamSchema.parse(req.params.id);
    respond(res, "incident.resolve", req.actor ?? "unknown", await service.resolveIncident(id, req.actor ?? "unknown"));
  });

  router.get("/resources", (_req, res) => {
    const { depots } = service.getState();
    const totals = RESOURCE_CATEGORIES.map((category) => {
      const levels = depots.map((d) => d.inventory[category]).filter((l) => l !== undefined);
      return {
        category,
        total: levels.reduce((s, l) => s + l.total, 0),
        allocated: levels.reduce((s, l) => s + l.allocated, 0),
        unavailable: levels.reduce((s, l) => s + l.unavailable, 0),
        available: levels.reduce((s, l) => s + availableUnits(l), 0),
      };
    });
    sendOk(res, { depots, totals });
  });

  router.get("/allocations", (req, res) => {
    const { status } = AllocationQuerySchema.parse(req.query);
    sendOk(
      res,
      service.getState().allocations.filter((a) => status === "all" || a.status === status),
    );
  });

  router.get("/agents", (_req, res) => sendOk(res, service.getState().agents));

  router.get("/swarm/plan", (_req, res) => sendOk(res, service.getState().plan));

  router.post("/swarm/assess", ...mutate, async (req, res) => {
    respond(res, "swarm.reassess", req.actor ?? "unknown", await service.reassess(req.actor ?? "unknown"));
  });

  router.get("/history", (req, res) => {
    const { limit } = HistoryQuerySchema.parse(req.query);
    sendOk(res, service.listRuns(limit));
  });

  router.get("/history/:runId", (req, res) => {
    const id = IdParamSchema.parse(req.params.runId);
    const run = service.getRun(id);
    if (!run) {
      sendError(res, 404, "NOT_FOUND", `Run ${id} not found`);
      return;
    }
    sendOk(res, run);
  });

  router.get("/events", (_req, res) => sendOk(res, [...service.getState().events].reverse()));

  router.post("/simulation/events", ...mutate, async (req, res) => {
    const input = SimulationEventInputSchema.parse(req.body);
    respond(
      res,
      `simulation.${input.type}`,
      req.actor ?? "unknown",
      await service.simulate(input, req.actor ?? "unknown"),
    );
  });

  router.post("/simulation/reset", ...mutate, async (req, res) => {
    respond(res, "simulation.reset", req.actor ?? "unknown", await service.reset(req.actor ?? "unknown"));
  });

  return router;
}
