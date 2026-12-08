import { availableUnits } from "@sentinel/shared";
import { describe, expect, it } from "vitest";
import { scoreCandidates, unmetRequirements } from "../../src/agents/logistics/logisticsAgent.js";
import { CRITICAL_EMERGENCY_REPORT } from "../../src/agents/scenario.js";
import { applyAll, initialState } from "../helpers.js";

describe("Logistics Allocation Agent", () => {
  it("fully resources the initial scenario with explained, scored allocations", () => {
    const state = initialState();
    expect(state.plan?.status).toBe("stable");
    for (const incident of state.incidents) expect(unmetRequirements(state, incident)).toEqual([]);
    for (const allocation of state.allocations) {
      expect(allocation.reason).toMatch(/Selected .* \(score [0-9.]+ = 0\.6×proximity/);
      expect(allocation.score).toBeGreaterThan(0);
      expect(allocation.route.feasible).toBe(true);
    }
  });

  it("prefers the closer depot when both can cover the need", () => {
    const state = initialState();
    const collapse = {
      ...state.incidents[0]!,
      id: "TMP",
      location: CRITICAL_EMERGENCY_REPORT.location,
      junctionId: "J-S",
    };
    const [best] = scoreCandidates(state, collapse, "medical_kit", 10);
    expect(best?.depot.id).toBe("D-SUP"); // South Supply Depot sits at Market Junction
  });

  it("reports unmet requirements instead of over-committing", () => {
    const { state } = applyAll(initialState(), [
      {
        type: "incident_reported",
        report: {
          type: "food_shortage",
          title: "Large relief camp",
          locationName: "Camp (fictional)",
          location: { lat: 13.05, lng: 80.21 },
          affectedPopulation: 9000,
          urgency: 4,
          requirements: [{ category: "food_package", quantity: 900 }],
        },
      },
    ]);
    const camp = state.incidents.at(-1)!;
    expect(unmetRequirements(state, camp)).toEqual([{ category: "food_package", quantity: 650 }]);
    const food = state.depots.find((d) => d.id === "D-SUP")!.inventory.food_package!;
    expect(availableUnits(food)).toBe(0);
    expect(food.allocated).toBe(400);
    expect(state.alerts.some((a) => a.id === "ALT-shortage-food_package")).toBe(true);
  });

  it("a new critical emergency preempts a lower-priority allocation (and keeps history)", () => {
    const { state, runs } = applyAll(initialState(), [
      { type: "new_critical_emergency", report: CRITICAL_EMERGENCY_REPORT },
    ]);
    const collapse = state.incidents.find((i) => i.title.startsWith("Market overpass"))!;
    expect(collapse.priority?.level).toBe("critical");
    expect(unmetRequirements(state, collapse)).toEqual([]);

    const preempted = state.allocations.filter((a) => a.status === "preempted");
    expect(preempted).toHaveLength(1);
    expect(preempted[0]!.incidentId).toBe("INC-0003"); // the Medium power outage, not the High flood
    expect(preempted[0]!.closedReason).toMatch(/outranks INC-0003/);

    const changes = runs[0]!.changes.map((c) => c.kind);
    expect(changes).toContain("allocation_preempted");
    expect(changes).toContain("conflict_resolved");
    const power = state.incidents.find((i) => i.id === "INC-0003")!;
    expect(unmetRequirements(state, power)).toEqual([{ category: "personnel", quantity: 6 }]);
    // Flood (High) keeps its crew.
    expect(
      state.allocations.some((a) => a.incidentId === "INC-0002" && a.category === "personnel" && a.status === "active"),
    ).toBe(true);
  });

  it("does not preempt for non-critical incidents", () => {
    const { state } = applyAll(initialState(), [
      {
        type: "incident_reported",
        report: {
          type: "other",
          title: "Stadium crowd crush risk",
          locationName: "Stadium (fictional)",
          location: { lat: 13.09, lng: 80.22 },
          affectedPopulation: 50000,
          urgency: 3,
          requirements: [{ category: "personnel", quantity: 10 }],
        },
      },
    ]);
    const stadium = state.incidents.at(-1)!;
    expect(stadium.priority?.level).not.toBe("critical");
    expect(state.allocations.filter((a) => a.status === "preempted")).toHaveLength(0);
    expect(unmetRequirements(state, stadium)).toEqual([{ category: "personnel", quantity: 6 }]);
  });

  it("partially preempts and lets the donor retain the remainder", () => {
    const report = { ...CRITICAL_EMERGENCY_REPORT, requirements: [{ category: "personnel" as const, quantity: 6 }] };
    const base = initialState();
    // Make 2 more personnel free so the critical incident needs only 2 from the donor (4 free + 2).
    const { state } = applyAll(base, [{ type: "new_critical_emergency", report }]);
    const donorActive = state.allocations.filter(
      (a) => a.incidentId === "INC-0003" && a.category === "personnel" && a.status === "active",
    );
    expect(donorActive.map((a) => a.quantity)).toEqual([4]);
    expect(donorActive[0]!.reason).toMatch(/Retained portion/);
  });
});
