import { describe, expect, it } from "vitest";
import { planRoute, shortestPath } from "../../src/agents/route/routeAgent.js";
import { applyAll, initialState } from "../helpers.js";

describe("Route Intelligence Agent", () => {
  it("finds the shortest path on the simulated graph deterministically", () => {
    const state = initialState();
    const a = shortestPath(state.roads, "J-W", "J-E");
    expect(a?.path).toEqual(["J-W", "J-C", "J-E"]);
    expect(a?.roadIds).toEqual(["R-03", "R-04"]);
    expect(shortestPath(state.roads, "J-W", "J-E")).toEqual(a);
  });

  it("labels every estimate as simulated and reports feasibility", () => {
    const state = initialState();
    const route = planRoute(state, state.depots[0]!, state.incidents[0]!, "ambulance");
    expect(route.simulated).toBe(true);
    expect(route.feasible).toBe(true);
    expect(route.usesDetour).toBe(false);
    expect(route.etaMinutes).toBe(route.baselineEtaMinutes);
  });

  it("recalculates routes and ETAs after a road closure", () => {
    const { state, runs } = applyAll(initialState(), [{ type: "road_closure", roadId: "R-04" }]);
    const rerouted = runs[0]!.changes.filter((c) => c.kind === "allocation_rerouted");
    expect(rerouted.length).toBeGreaterThan(0);
    for (const change of rerouted) {
      const allocation = state.allocations.find((a) => a.id === change.subjectId)!;
      expect(allocation.route.roadIds).not.toContain("R-04");
      expect(allocation.route.usesDetour).toBe(true);
      expect(allocation.route.etaMinutes).toBeGreaterThan(allocation.route.baselineEtaMinutes);
      expect(allocation.etaHistory.length).toBe(2);
    }
    expect(state.alerts.some((a) => a.kind === "delivery_disruption")).toBe(true);
  });

  it("marks a route infeasible when an incident is cut off", () => {
    const state = initialState();
    for (const id of ["R-04", "R-11", "R-12"]) state.roads.find((r) => r.id === id)!.status = "closed";
    const route = planRoute(state, state.depots[0]!, state.incidents[0]!, "ambulance");
    expect(route.feasible).toBe(false);
    expect(route.reason).toMatch(/No open road/);
  });

  it("rejects closing an unknown or already closed road", () => {
    const once = applyAll(initialState(), [{ type: "road_closure", roadId: "R-04" }]);
    expect(() => applyAll(once.state, [{ type: "road_closure", roadId: "R-04" }])).toThrow(/already closed/);
    expect(() => applyAll(once.state, [{ type: "road_closure", roadId: "R-99" }])).toThrow(/does not exist/);
  });
});
