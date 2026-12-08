import type { SwarmState } from "@sentinel/shared";
import type { CoordinatorEvent } from "../src/agents/context.js";
import { coordinate } from "../src/agents/orchestrator/coordinator.js";
import { createBaseState, INITIAL_REPORTS } from "../src/agents/scenario.js";
import { buildApp } from "../src/app.js";
import { loadServerConfig, type ServerConfig, type ServerConfigInput } from "../src/config/env.js";
import { type DatabaseAdapter, InMemoryDatabaseAdapter } from "../src/infrastructure/db/index.js";

export function testConfig(overrides: Partial<ServerConfigInput> = {}): ServerConfig {
  return loadServerConfig({ NODE_ENV: "test", PORT: "3001", DB_ADAPTER: "memory", ...overrides } as ServerConfigInput);
}

/** Deterministic clock: one simulated second per call. */
export function fixedClock(start = Date.UTC(2026, 11, 8, 9, 0, 0)): () => string {
  let tick = 0;
  return () => new Date(start + tick++ * 1000).toISOString();
}

export function initialState(now = fixedClock()): SwarmState {
  const result = coordinate(
    createBaseState(),
    { type: "initial_assessment", reports: INITIAL_REPORTS },
    { now: now(), actor: "test" },
  );
  if (result.error) throw result.error;
  return result.state;
}

/** Apply events in sequence, throwing if any run is rejected. */
export function applyAll(state: SwarmState, events: CoordinatorEvent[], now = fixedClock()) {
  let current = state;
  const runs = [];
  for (const event of events) {
    const result = coordinate(current, event, { now: now(), actor: "test" });
    if (result.error) throw result.error;
    current = result.state;
    runs.push(result.run);
  }
  return { state: current, runs };
}

export async function testApp(
  overrides: Partial<ServerConfigInput> = {},
  db: DatabaseAdapter = new InMemoryDatabaseAdapter(),
) {
  return buildApp({ config: testConfig(overrides), db, now: fixedClock() });
}
