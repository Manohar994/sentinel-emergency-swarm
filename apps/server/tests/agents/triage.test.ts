import { describe, expect, it } from "vitest";
import { assessPriority, levelForScore, populationPoints } from "../../src/agents/triage/triageAgent.js";
import { buildDepots } from "../../src/agents/scenario.js";
import { initialState } from "../helpers.js";

describe("Triage & Priority Agent", () => {
  it("assigns the required scenario priorities: Critical, High, Medium", () => {
    const state = initialState();
    const levels = Object.fromEntries(state.incidents.map((i) => [i.type, i.priority?.level]));
    expect(levels).toEqual({ medical_supply_shortage: "critical", flooding: "high", power_outage: "medium" });
  });

  it("produces an explainable score whose factors sum to the score", () => {
    const state = initialState();
    for (const incident of state.incidents) {
      const p = incident.priority!;
      expect(p.factors).toHaveLength(5);
      expect(p.factors.reduce((s, f) => s + f.points, 0)).toBe(p.score);
      for (const f of p.factors) {
        expect(f.points).toBeLessThanOrEqual(f.maxPoints);
        expect(f.detail.length).toBeGreaterThan(5);
      }
      expect(p.explanation).toContain(String(p.score));
    }
  });

  it("is deterministic for identical inputs", () => {
    const state = initialState();
    const incident = state.incidents[0]!;
    const a = assessPriority(incident, state.depots, "RUN-X");
    const b = assessPriority(structuredClone(incident), structuredClone(state.depots), "RUN-X");
    expect(a).toEqual(b);
  });

  it("adds the scarcity factor when the network cannot cover a requirement", () => {
    const state = initialState();
    const hospital = state.incidents[0]!;
    const depots = buildDepots();
    const before = assessPriority(hospital, depots, "R").score;
    depots[0]!.inventory.medical_kit!.total = 0; // only 20 kits remain network-wide; hospital needs 40
    const after = assessPriority(hospital, depots, "R");
    expect(after.score).toBe(before + 5);
    expect(after.factors.find((f) => f.key === "resource_scarcity")!.points).toBe(5);
  });

  it("maps thresholds and population on documented scales", () => {
    expect(levelForScore(75)).toBe("critical");
    expect(levelForScore(74)).toBe("high");
    expect(levelForScore(55)).toBe("high");
    expect(levelForScore(35)).toBe("medium");
    expect(levelForScore(34)).toBe("low");
    expect(populationPoints(0)).toBe(0);
    expect(populationPoints(100_000)).toBe(25);
    expect(populationPoints(10_000_000)).toBe(25);
  });

  it("ranks a severe low-urgency hospital report above a mild large one", () => {
    const state = initialState();
    const hospital = state.incidents[0]!;
    const power = state.incidents[2]!;
    expect(hospital.priority!.score).toBeGreaterThan(power.priority!.score);
  });
});
