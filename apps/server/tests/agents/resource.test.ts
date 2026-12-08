import { availableUnits } from "@sentinel/shared";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/agents/errors.js";
import { reserve, suitability, verifyInventory } from "../../src/agents/resource/resourceAgent.js";
import { applyAll, initialState } from "../helpers.js";

describe("Resource Management Agent", () => {
  it("refuses to reserve beyond available stock", () => {
    const state = initialState();
    const kits = state.depots.find((d) => d.id === "D-MED")!.inventory.medical_kit!;
    const free = availableUnits(kits);
    expect(() => reserve(state, "D-MED", "medical_kit", free + 1)).toThrow(DomainError);
    expect(kits.allocated).toBe(40); // unchanged
    reserve(state, "D-MED", "medical_kit", free);
    expect(availableUnits(kits)).toBe(0);
  });

  it("rejects zero, negative and fractional reservations", () => {
    const state = initialState();
    expect(() => reserve(state, "D-MED", "ambulance", 0)).toThrow();
    expect(() => reserve(state, "D-MED", "ambulance", -2)).toThrow();
    expect(() => reserve(state, "D-MED", "ambulance", 1.5)).toThrow();
  });

  it("detects ledger mismatches (double allocation)", () => {
    const state = initialState();
    state.depots[0]!.inventory.ambulance!.allocated += 1;
    expect(() => verifyInventory(state)).toThrow(/Ledger mismatch/);
  });

  it("tracks resource suitability per incident type", () => {
    const state = initialState();
    const [hospital, flood, power] = state.incidents;
    expect(suitability(hospital!, "medical_kit")).toBe(1);
    expect(suitability(flood!, "rescue_boat")).toBe(1);
    expect(suitability(power!, "rescue_boat")).toBe(0);
  });

  it("marks units unavailable, releasing the lowest-priority commitment first", () => {
    const { state, runs } = applyAll(initialState(), [
      { type: "resource_unavailable", depotId: "D-RES", category: "personnel", quantity: 6 },
    ]);
    const personnel = state.depots.find((d) => d.id === "D-RES")!.inventory.personnel!;
    expect(personnel.unavailable).toBe(6);
    expect(personnel.allocated + personnel.unavailable).toBeLessThanOrEqual(personnel.total);
    // 4 free absorbed part of the loss; the medium power outage (not the high flood) lost its crew.
    const invalidated = runs[0]!.changes.filter((c) => c.kind === "allocation_invalidated");
    expect(invalidated).toHaveLength(1);
    const closed = state.allocations.find((a) => a.id === invalidated[0]!.subjectId)!;
    expect(closed.incidentId).toBe("INC-0003");
  });

  it("a depot stock-out empties stock and invalidates dependent allocations", () => {
    const { state } = applyAll(initialState(), [
      { type: "depot_stock_out", depotId: "D-MED", category: "medical_kit" },
    ]);
    const kits = state.depots.find((d) => d.id === "D-MED")!.inventory.medical_kit!;
    expect(kits).toEqual({ total: 0, allocated: 0, unavailable: 0 });
    const invalidated = state.allocations.filter((a) => a.status === "invalidated");
    expect(invalidated.map((a) => a.category)).toEqual(["medical_kit"]);
    // Re-planned from the only other depot holding kits.
    const replacement = state.allocations.find(
      (a) => a.status === "active" && a.category === "medical_kit" && a.incidentId === "INC-0001",
    );
    expect(replacement?.depotId).toBe("D-SUP");
    expect(replacement?.quantity).toBe(20);
  });
});
