import type { IncidentReport } from "@sentinel/shared";
import { describe, expect, it } from "vitest";
import { MAX_ACTIVE_INCIDENTS } from "../../src/agents/config.js";
import { DomainError } from "../../src/agents/errors.js";
import { normalizeRequirements, validateReport } from "../../src/agents/intake/intakeAgent.js";
import { coordinate } from "../../src/agents/orchestrator/coordinator.js";
import { fixedClock, initialState } from "../helpers.js";

const valid: IncidentReport = {
  type: "food_shortage",
  title: "Community kitchen out of supplies",
  locationName: "Westfield shelter (fictional)",
  location: { lat: 13.06, lng: 80.21 },
  affectedPopulation: 800,
  urgency: 3,
  lifeSafetyRisk: "none",
};

describe("Incident Intake Agent", () => {
  it("accepts a valid report and applies defaults", () => {
    const report = validateReport({ ...valid, lifeSafetyRisk: undefined });
    expect(report.lifeSafetyRisk).toBe("none");
    expect(report.title).toBe(valid.title);
  });

  it("rejects incomplete reports with field-level details", () => {
    try {
      validateReport({ type: "flooding", title: "x" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      const domain = err as DomainError;
      expect(domain.code).toBe("VALIDATION_FAILED");
      const paths = domain.details.map((d) => d.path);
      expect(paths).toEqual(
        expect.arrayContaining(["title", "locationName", "location", "affectedPopulation", "urgency"]),
      );
    }
  });

  it("rejects unknown fields, control characters and out-of-range values", () => {
    expect(() => validateReport({ ...valid, admin: true })).toThrow(DomainError);
    expect(() => validateReport({ ...valid, title: "bad\u0000title" })).toThrow(DomainError);
    expect(() => validateReport({ ...valid, urgency: 9 })).toThrow(DomainError);
    expect(() => validateReport({ ...valid, affectedPopulation: -1 })).toThrow(DomainError);
  });

  it("rejects locations outside the simulation area", () => {
    expect(() => validateReport({ ...valid, location: { lat: 51.5, lng: -0.12 } })).toThrow(
      /outside the simulation area/,
    );
  });

  it("applies the type template when no requirements are given and merges duplicates", () => {
    expect(normalizeRequirements("food_shortage", undefined).requirements).toEqual([
      { category: "food_package", quantity: 100 },
    ]);
    const merged = normalizeRequirements("flooding", [
      { category: "rescue_boat", quantity: 2 },
      { category: "rescue_boat", quantity: 1 },
    ]);
    expect(merged.requirements).toEqual([{ category: "rescue_boat", quantity: 3 }]);
    expect(merged.notes.join(" ")).toMatch(/merged/);
  });

  it("rejects resources that are unsuitable for the incident type", () => {
    expect(() => normalizeRequirements("power_outage", [{ category: "rescue_boat", quantity: 1 }])).toThrow(
      /not suitable/,
    );
  });

  it("generates unique sequential ids and attaches the nearest junction", () => {
    const now = fixedClock();
    const state = initialState(now);
    expect(state.incidents.map((i) => i.id)).toEqual(["INC-0001", "INC-0002", "INC-0003"]);
    const result = coordinate(state, { type: "incident_reported", report: valid }, { now: now(), actor: "test" });
    expect(result.error).toBeNull();
    const created = result.state.incidents.at(-1)!;
    expect(created.id).toBe("INC-0004");
    expect(created.junctionId).toBe("J-W");
    expect(created.registeredInRun).toBe(result.run.id);
  });

  it("rejects a duplicate of an active incident", () => {
    const now = fixedClock();
    const state = initialState(now);
    const first = coordinate(state, { type: "incident_reported", report: valid }, { now: now(), actor: "t" });
    const second = coordinate(first.state, { type: "incident_reported", report: valid }, { now: now(), actor: "t" });
    expect(second.error?.code).toBe("CONFLICT");
    expect(second.state.incidents).toHaveLength(4);
  });

  it("refuses new incidents once the simulation's active-incident limit is reached", () => {
    const now = fixedClock();
    let state = initialState(now);
    // The scenario starts with 3 active incidents; fill up to the limit with distinct reports.
    for (let i = state.incidents.length; i < MAX_ACTIVE_INCIDENTS; i += 1) {
      const result = coordinate(
        state,
        { type: "incident_reported", report: { ...valid, title: `Shelter ${i} out of supplies` } },
        { now: now(), actor: "t" },
      );
      expect(result.error).toBeNull();
      state = result.state;
    }
    const over = coordinate(
      state,
      { type: "incident_reported", report: { ...valid, title: "One report too many" } },
      { now: now(), actor: "t" },
    );
    expect(over.error?.code).toBe("CONFLICT");
    expect(over.error?.message).toMatch(/incident limit/);
    expect(over.state.incidents).toHaveLength(MAX_ACTIVE_INCIDENTS);
  });
});
