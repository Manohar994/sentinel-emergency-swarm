import type { Depot, Incident, ResourceCategory, Road, RoutePlan, SwarmState } from "@sentinel/shared";
import {
  DISPATCH_MINUTES,
  MAX_FEASIBLE_ETA_MINUTES,
  ROAD_DISTANCE_FACTOR,
  TRAVEL_SPEED_KMH,
} from "../config.js";
import { DomainError } from "../errors.js";
import { haversineKm, round } from "../geo.js";
import { recordChange, type AgentOutcome, type RunContext } from "../context.js";

/**
 * Agent 4 — Route Intelligence Agent.
 * Runs a deterministic shortest-path search over a SIMULATED road graph. Distances are
 * straight-line distances × a road factor; there is no live traffic or GPS data.
 */

interface PathResult {
  path: string[];
  roadIds: string[];
  distanceKm: number;
}

/** Dijkstra with deterministic tie-breaking (lexicographic junction id). */
export function shortestPath(
  roads: Road[],
  from: string,
  to: string,
  options: { ignoreClosures?: boolean } = {},
): PathResult | null {
  if (from === to) return { path: [from], roadIds: [], distanceKm: 0 };
  const usable = roads.filter((road) => options.ignoreClosures || road.status === "open");
  const nodes = new Set<string>([from, to]);
  for (const road of usable) {
    nodes.add(road.from);
    nodes.add(road.to);
  }
  const dist = new Map<string, number>([...nodes].map((n) => [n, Number.POSITIVE_INFINITY]));
  const prev = new Map<string, { node: string; roadId: string }>();
  const visited = new Set<string>();
  dist.set(from, 0);

  while (visited.size < nodes.size) {
    let current: string | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const node of [...nodes].sort()) {
      const d = dist.get(node) ?? Number.POSITIVE_INFINITY;
      if (!visited.has(node) && d < best) {
        best = d;
        current = node;
      }
    }
    if (current === null) break;
    if (current === to) break;
    visited.add(current);
    for (const road of usable) {
      const neighbour = road.from === current ? road.to : road.to === current ? road.from : null;
      if (!neighbour || visited.has(neighbour)) continue;
      const candidate = best + road.distanceKm;
      if (candidate < (dist.get(neighbour) ?? Number.POSITIVE_INFINITY) - 1e-9) {
        dist.set(neighbour, candidate);
        prev.set(neighbour, { node: current, roadId: road.id });
      }
    }
  }

  const total = dist.get(to);
  if (total === undefined || !Number.isFinite(total)) return null;
  const path: string[] = [to];
  const roadIds: string[] = [];
  let cursor = to;
  while (cursor !== from) {
    const step = prev.get(cursor);
    if (!step) return null;
    roadIds.unshift(step.roadId);
    path.unshift(step.node);
    cursor = step.node;
  }
  return { path, roadIds, distanceKm: total };
}

function etaFor(distanceKm: number, category: ResourceCategory): number {
  return Math.round(DISPATCH_MINUTES + (distanceKm / TRAVEL_SPEED_KMH[category]) * 60);
}

/** Plan a simulated delivery route from a depot to an incident for a resource category. */
export function planRoute(state: SwarmState, depot: Depot, incident: Incident, category: ResourceCategory): RoutePlan {
  const depotJunction = state.junctions.find((j) => j.id === depot.junctionId);
  const incidentJunction = state.junctions.find((j) => j.id === incident.junctionId);
  if (!depotJunction || !incidentJunction) {
    throw new DomainError("INVARIANT_VIOLATION", "Depot or incident is not attached to the road network");
  }
  const access =
    (haversineKm(depot.location, depotJunction.location) + haversineKm(incidentJunction.location, incident.location)) *
    ROAD_DISTANCE_FACTOR;

  const baseline = shortestPath(state.roads, depot.junctionId, incident.junctionId, { ignoreClosures: true });
  const current = shortestPath(state.roads, depot.junctionId, incident.junctionId);
  const baselineDistance = baseline ? baseline.distanceKm + access : Number.POSITIVE_INFINITY;
  const baselineEta = Number.isFinite(baselineDistance) ? etaFor(baselineDistance, category) : 0;

  if (!current) {
    return {
      feasible: false,
      path: [],
      roadIds: [],
      distanceKm: 0,
      etaMinutes: 0,
      baselineEtaMinutes: baselineEta,
      usesDetour: false,
      reason: `No open road connects ${depot.name} to ${incident.locationName} (simulated closures).`,
      simulated: true,
    };
  }
  const distanceKm = round(current.distanceKm + access);
  const etaMinutes = etaFor(distanceKm, category);
  const usesDetour = distanceKm > round(baselineDistance) + 0.01;
  const feasible = etaMinutes <= MAX_FEASIBLE_ETA_MINUTES;
  const roadNames = current.roadIds.map((id) => state.roads.find((r) => r.id === id)?.name ?? id);
  return {
    feasible,
    path: current.path,
    roadIds: current.roadIds,
    distanceKm,
    etaMinutes,
    baselineEtaMinutes: baselineEta,
    usesDetour,
    reason: feasible
      ? `${usesDetour ? "Detour" : "Direct route"} via ${roadNames.join(" → ") || "local access roads"}: ${distanceKm} km, simulated ETA ${etaMinutes} min.`
      : `Simulated ETA ${etaMinutes} min exceeds the ${MAX_FEASIBLE_ETA_MINUTES} min feasibility limit.`,
    simulated: true,
  };
}

export function closeRoad(ctx: RunContext, roadId: string, reason?: string): Road {
  const road = ctx.state.roads.find((r) => r.id === roadId);
  if (!road) throw new DomainError("NOT_FOUND", `Road ${roadId} does not exist`);
  if (road.status === "closed") throw new DomainError("CONFLICT", `${road.name} is already closed`);
  road.status = "closed";
  road.closureReason = reason ?? "Simulated road closure";
  recordChange(ctx, {
    kind: "road_closed",
    agentId: "route",
    subjectId: road.id,
    before: "open",
    after: "closed",
    reason: road.closureReason,
  });
  return road;
}

/** Recalculate the route of every active allocation and record ETA revisions. */
export function runRouteAgent(ctx: RunContext): AgentOutcome {
  const { state, event } = ctx;
  const reasons: string[] = [];
  let input = "Active allocations and the simulated road network";
  if (event.type === "road_closure") {
    const road = closeRoad(ctx, event.roadId, event.reason);
    input = `Road closure: ${road.name}`;
    reasons.push(`${road.name} marked closed; all routes recalculated avoiding it.`);
  }

  let rerouted = 0;
  let infeasible = 0;
  const active = state.allocations.filter((a) => a.status === "active");
  for (const allocation of active) {
    const depot = state.depots.find((d) => d.id === allocation.depotId);
    const incident = state.incidents.find((i) => i.id === allocation.incidentId);
    if (!depot || !incident) {
      throw new DomainError("INVARIANT_VIOLATION", `Allocation ${allocation.id} references missing data`);
    }
    const next = planRoute(state, depot, incident, allocation.category);
    const prev = allocation.route;
    const changed = next.feasible !== prev.feasible || next.roadIds.join() !== prev.roadIds.join();
    if (!changed) continue;
    allocation.route = next;
    if (!next.feasible) {
      infeasible += 1;
      reasons.push(`${allocation.id}: route to ${incident.id} is no longer feasible — ${next.reason}`);
      continue;
    }
    rerouted += 1;
    allocation.etaHistory.push({ runId: ctx.runId, etaMinutes: next.etaMinutes, reason: next.reason });
    recordChange(ctx, {
      kind: "allocation_rerouted",
      agentId: "route",
      subjectId: allocation.id,
      before: `${prev.etaMinutes} min via ${prev.roadIds.join(", ") || "local roads"}`,
      after: `${next.etaMinutes} min via ${next.roadIds.join(", ") || "local roads"}`,
      reason: next.reason,
    });
    reasons.push(`${allocation.id}: ETA ${prev.etaMinutes} → ${next.etaMinutes} min. ${next.reason}`);
  }

  const closed = state.roads.filter((r) => r.status === "closed").length;
  reasons.push(`All estimates are simulated (no live traffic data). ${closed} road(s) currently closed.`);
  return {
    status: "completed",
    input,
    decision:
      rerouted || infeasible
        ? `Recalculated ${active.length} route(s): ${rerouted} rerouted, ${infeasible} infeasible`
        : `Recalculated ${active.length} route(s): no changes`,
    reasons,
  };
}
