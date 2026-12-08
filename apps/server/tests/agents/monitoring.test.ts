import { describe, expect, it } from "vitest";
import { detectAlerts } from "../../src/agents/monitoring/monitoringAgent.js";
import { applyAll, initialState } from "../helpers.js";

describe("Monitoring & Reassessment Agent", () => {
  it("raises no shortage alerts when the plan is stable", () => {
    const state = initialState();
    const alerts = detectAlerts(state, "RUN-T", 0);
    expect(alerts.filter((a) => a.severity !== "info")).toEqual([]);
  });

  it("releases allocations whose route became infeasible and re-plans them", () => {
    const { state, runs } = applyAll(initialState(), [
      { type: "road_closure", roadId: "R-04" },
      { type: "road_closure", roadId: "R-11" },
      { type: "road_closure", roadId: "R-12" },
    ]);
    const last = runs.at(-1)!;
    const invalidations = last.changes.filter((c) => c.kind === "allocation_invalidated" && c.agentId === "monitoring");
    expect(invalidations.length).toBeGreaterThan(0);
    // Riverside hospital (J-E) is now unreachable: critical alerts, no active allocations to it.
    expect(state.allocations.filter((a) => a.incidentId === "INC-0001" && a.status === "active")).toEqual([]);
    const unreachable = state.alerts.find((a) => a.kind === "route_infeasible" && a.incidentId === "INC-0001");
    // The alert names the categories that cannot get there, not a generic proxy category.
    expect(unreachable?.message).toMatch(/cannot be reached with .*medical/i);
    expect(state.alerts.some((a) => a.kind === "unmet_critical_demand")).toBe(true);
    expect(state.plan?.status).toBe("critical_gaps");
  });

  it("flags unresolved demand and low stock after a resource becomes unavailable", () => {
    const { state } = applyAll(initialState(), [
      { type: "resource_unavailable", depotId: "D-RES", category: "rescue_boat", quantity: 4 },
    ]);
    const kinds = state.alerts.map((a) => a.kind);
    expect(kinds).toContain("unresolved_incident");
    expect(kinds).toContain("resource_shortage");
    expect(kinds).toContain("low_stock");
  });

  it("clears alerts once the underlying problem is resolved", () => {
    const { state } = applyAll(initialState(), [
      { type: "resource_unavailable", depotId: "D-RES", category: "rescue_boat", quantity: 4 },
      { type: "incident_resolved", incidentId: "INC-0002" },
    ]);
    expect(state.alerts.some((a) => a.kind === "resource_shortage")).toBe(false);
  });
});
