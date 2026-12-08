import { AGENT_IDS, type SwarmState } from "@sentinel/shared";
import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/agents/errors.js";
import {
  coordinate,
  PIPELINE,
  type PipelineStage,
  verifyConsistency,
} from "../../src/agents/orchestrator/coordinator.js";
import { CRITICAL_EMERGENCY_REPORT } from "../../src/agents/scenario.js";
import { applyAll, fixedClock, initialState } from "../helpers.js";

describe("Swarm Coordinator", () => {
  it("executes agents in the documented, controlled sequence", () => {
    const state = initialState();
    const { runs } = applyAll(state, [{ type: "manual_reassessment" }]);
    expect(runs[0]!.steps.map((s) => s.agentId)).toEqual([
      "intake",
      "resource",
      "triage",
      "route",
      "monitoring",
      "logistics",
      "monitoring",
      "coordinator",
    ]);
    expect(runs[0]!.steps.map((s) => s.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(runs[0]!.steps[0]!.status).toBe("skipped");
  });

  it("every step records input, decision and reasons", () => {
    const { runs } = applyAll(initialState(), [{ type: "new_critical_emergency", report: CRITICAL_EMERGENCY_REPORT }]);
    for (const step of runs[0]!.steps) {
      expect(step.input.length).toBeGreaterThan(0);
      expect(step.decision.length).toBeGreaterThan(0);
      expect(step.reasons.length).toBeGreaterThan(0);
    }
  });

  it("passes data between agents: intake output is triaged, then allocated in the same run", () => {
    const { state, runs } = applyAll(initialState(), [
      { type: "new_critical_emergency", report: CRITICAL_EMERGENCY_REPORT },
    ]);
    const id = state.incidents.at(-1)!.id;
    const kinds = runs[0]!.changes.filter((c) => c.subjectId === id || c.after?.includes(id)).map((c) => c.kind);
    expect(kinds[0]).toBe("incident_registered");
    expect(kinds).toContain("priority_assessed");
    expect(kinds).toContain("allocation_created");
  });

  it("updates agent status from real executions", () => {
    const state = initialState();
    for (const id of AGENT_IDS) {
      const agent = state.agents.find((a) => a.id === id)!;
      expect(agent.state).toBe("idle");
      expect(agent.lastRunId).toBe("RUN-0001");
      expect(agent.lastSummary).toBeTruthy();
    }
    expect(state.agents.find((a) => a.id === "monitoring")!.runs).toBe(2);
  });

  it("rolls back completely when an agent fails mid-run", () => {
    const now = fixedClock();
    const state = initialState(now);
    const failing: PipelineStage[] = [
      ...PIPELINE.slice(0, 5),
      {
        agentId: "logistics",
        phase: "Allocate resources",
        run: (ctx) => {
          // Mutate the draft, then fail: none of this may leak into committed state.
          ctx.state.depots[0]!.inventory.ambulance!.allocated = 999;
          throw new DomainError("INVARIANT_VIOLATION", "Simulated agent crash");
        },
      },
    ];
    const result = coordinate(state, { type: "manual_reassessment" }, { now: now(), actor: "t", pipeline: failing });
    expect(result.error?.message).toBe("Simulated agent crash");
    expect(result.run.status).toBe("failed");
    expect(result.run.steps.at(-1)!.status).toBe("failed");
    expect(result.state.depots).toEqual(state.depots);
    expect(result.state.allocations).toEqual(state.allocations);
    expect(result.state.agents.find((a) => a.id === "logistics")!.state).toBe("error");
    expect(result.state.counters.run).toBe(state.counters.run + 1);
  });

  it("detects conflicting decisions before commit (double allocation)", () => {
    const now = fixedClock();
    const state = initialState(now);
    const rogue: PipelineStage[] = [
      ...PIPELINE,
      {
        agentId: "logistics",
        phase: "Rogue duplicate allocation",
        run: (ctx) => {
          const copy = structuredClone(ctx.state.allocations.find((a) => a.status === "active")!);
          copy.id = "ALC-9999";
          ctx.state.allocations.push(copy); // same stock committed twice, ledger not updated
          return { status: "completed", input: "-", decision: "-", reasons: ["-"] };
        },
      },
    ];
    const result = coordinate(state, { type: "manual_reassessment" }, { now: now(), actor: "t", pipeline: rogue });
    expect(result.error?.code).toBe("INVARIANT_VIOLATION");
    expect(result.run.steps.at(-1)!.agentId).toBe("coordinator");
    expect(result.state.allocations).toEqual(state.allocations);
  });

  it("keeps a decision history: nothing is deleted, previous decisions stay readable", () => {
    const { state, runs } = applyAll(initialState(), [
      { type: "new_critical_emergency", report: CRITICAL_EMERGENCY_REPORT },
      { type: "road_closure", roadId: "R-04" },
      { type: "incident_resolved", incidentId: "INC-0002" },
    ]);
    const ids = state.allocations.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(state.allocations.filter((a) => a.status !== "active").length).toBeGreaterThan(0);
    expect(state.events.map((e) => e.type)).toEqual([
      "initial_assessment",
      "new_critical_emergency",
      "road_closure",
      "incident_resolved",
    ]);
    const reroute = runs[1]!.changes.find((c) => c.kind === "allocation_rerouted")!;
    expect(reroute.before).toBeTruthy();
    expect(reroute.after).toBeTruthy();
    expect(reroute.before).not.toEqual(reroute.after);
  });

  it("resolution returns reusable assets, consumes supplies, and re-plans freed stock", () => {
    const after = applyAll(initialState(), [
      { type: "new_critical_emergency", report: CRITICAL_EMERGENCY_REPORT },
    ]).state;
    const { state, runs } = applyAll(after, [{ type: "incident_resolved", incidentId: "INC-0002" }]);
    const flood = state.allocations.filter((a) => a.incidentId === "INC-0002");
    expect(flood.find((a) => a.category === "personnel")!.status).toBe("returned");
    expect(flood.find((a) => a.category === "food_package")!.status).toBe("consumed");
    expect(state.depots.find((d) => d.id === "D-SUP")!.inventory.food_package!.total).toBe(250);
    // Freed personnel flow back to the previously preempted power outage.
    const recovered = runs[0]!.changes.find((c) => c.kind === "allocation_created" && c.after?.includes("INC-0003"));
    expect(recovered).toBeDefined();
    expect(state.plan?.entries.find((e) => e.incidentId === "INC-0003")?.unmet).toEqual([]);
  });

  it("is deterministic: the same event sequence produces identical state", () => {
    const events = [
      { type: "new_critical_emergency", report: CRITICAL_EMERGENCY_REPORT },
      { type: "road_closure", roadId: "R-04" },
      { type: "depot_stock_out", depotId: "D-MED", category: "medical_kit" },
    ] as const;
    const a = applyAll(initialState(fixedClock()), [...events], fixedClock(1));
    const b = applyAll(initialState(fixedClock()), [...events], fixedClock(1));
    expect(a.state).toEqual(b.state);
  });
});

describe("Critical business invariants under random event sequences", () => {
  function lcg(seed: number) {
    let s = seed;
    return () => {
      s = (s * 1664525 + 1013904223) % 2 ** 32;
      return s / 2 ** 32;
    };
  }
  const pick = <T>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("seed %i: never negative, never over-allocated, ledgers consistent", (seed) => {
    const rand = lcg(seed);
    const now = fixedClock();
    let state: SwarmState = initialState(now);
    for (let i = 0; i < 25; i++) {
      const roll = rand();
      const depot = pick(rand, state.depots);
      const categories = Object.keys(depot.inventory) as Array<keyof typeof depot.inventory>;
      const active = state.incidents.filter((x) => x.status === "active");
      const event =
        roll < 0.2
          ? {
              type: "new_critical_emergency" as const,
              report: {
                ...CRITICAL_EMERGENCY_REPORT,
                title: `Collapse ${seed}-${i}`,
                location: { lat: 13.04 + rand() * 0.06, lng: 80.2 + rand() * 0.06 },
              },
            }
          : roll < 0.4
            ? { type: "road_closure" as const, roadId: pick(rand, state.roads).id }
            : roll < 0.55
              ? { type: "depot_stock_out" as const, depotId: depot.id, category: pick(rand, categories) }
              : roll < 0.75
                ? {
                    type: "resource_unavailable" as const,
                    depotId: depot.id,
                    category: pick(rand, categories),
                    quantity: 1 + Math.floor(rand() * 5),
                  }
                : active.length
                  ? { type: "incident_resolved" as const, incidentId: pick(rand, active).id }
                  : { type: "manual_reassessment" as const };
      const result = coordinate(state, event, { now: now(), actor: "fuzz" });
      state = result.state;
      expect(() => verifyConsistency(state)).not.toThrow();
      for (const d of state.depots) {
        for (const level of Object.values(d.inventory)) {
          expect(level!.total).toBeGreaterThanOrEqual(0);
          expect(level!.allocated).toBeGreaterThanOrEqual(0);
          expect(level!.allocated + level!.unavailable).toBeLessThanOrEqual(level!.total);
        }
      }
      // Critical incidents are always ordered first in the plan.
      const levels = state.plan?.entries.map((e) => e.priorityLevel) ?? [];
      const firstNonCritical = levels.findIndex((l) => l !== "critical");
      if (firstNonCritical >= 0) expect(levels.slice(firstNonCritical)).not.toContain("critical");
    }
  });
});
