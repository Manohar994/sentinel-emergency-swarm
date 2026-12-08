import type { AgentId, AgentStatus, Depot, IncidentReport, Junction, Road, SwarmState } from "@sentinel/shared";
import { ROAD_DISTANCE_FACTOR } from "./config.js";
import { required } from "./errors.js";
import { haversineKm, round } from "./geo.js";

/**
 * SIMULATED demonstration scenario. Place names are fictional; coordinates are only used to
 * draw the scenario on an OpenStreetMap basemap. Nothing here reflects real facilities,
 * stock levels or road conditions.
 */

export const AGENT_PROFILES: Record<AgentId, { name: string; role: string }> = {
  intake: { name: "Incident Intake Agent", role: "Validates, normalizes and registers incident reports" },
  triage: { name: "Triage & Priority Agent", role: "Scores severity and assigns explainable priority levels" },
  resource: { name: "Resource Management Agent", role: "Owns depot inventory and prevents over-allocation" },
  route: { name: "Route Intelligence Agent", role: "Plans simulated routes, detours and delivery ETAs" },
  logistics: { name: "Logistics Allocation Agent", role: "Matches resources to incidents by score and constraints" },
  monitoring: {
    name: "Monitoring & Reassessment Agent",
    role: "Detects disruptions, shortages and triggers reassessment",
  },
  coordinator: { name: "Swarm Coordinator", role: "Sequences agents, resolves conflicts, commits the response plan" },
};

const junction = (id: string, name: string, lat: number, lng: number): Junction => ({
  id,
  name,
  location: { lat, lng },
});

export const SCENARIO_JUNCTIONS: Junction[] = [
  junction("J-NW", "Northgate Junction", 13.1, 80.2),
  junction("J-N", "Harbor Road Junction", 13.1, 80.23),
  junction("J-NE", "Lighthouse Junction", 13.1, 80.26),
  junction("J-W", "Westfield Junction", 13.07, 80.2),
  junction("J-C", "Central Interchange", 13.07, 80.23),
  junction("J-E", "Riverside Junction", 13.07, 80.26),
  junction("J-SW", "Southpark Junction", 13.04, 80.2),
  junction("J-S", "Market Junction", 13.04, 80.23),
  junction("J-SE", "Eastgate Junction", 13.04, 80.26),
];

const ROAD_DEFS: Array<[string, string, string, string]> = [
  ["R-01", "North Ring Road (West)", "J-NW", "J-N"],
  ["R-02", "North Ring Road (East)", "J-N", "J-NE"],
  ["R-03", "Westfield Avenue", "J-W", "J-C"],
  ["R-04", "River Bridge Road", "J-C", "J-E"],
  ["R-05", "South Ring Road (West)", "J-SW", "J-S"],
  ["R-06", "South Ring Road (East)", "J-S", "J-SE"],
  ["R-07", "Northgate Link", "J-NW", "J-W"],
  ["R-08", "Westfield Link", "J-W", "J-SW"],
  ["R-09", "Harbor Avenue", "J-N", "J-C"],
  ["R-10", "Central Avenue", "J-C", "J-S"],
  ["R-11", "Lighthouse Road", "J-NE", "J-E"],
  ["R-12", "Riverside Embankment", "J-E", "J-SE"],
];

export function buildRoads(junctions: Junction[]): Road[] {
  const byId = new Map(junctions.map((j) => [j.id, j]));
  return ROAD_DEFS.map(([id, name, from, to]) => ({
    id,
    name,
    from,
    to,
    distanceKm: round(
      haversineKm(
        required(byId.get(from), `junction ${from}`).location,
        required(byId.get(to), `junction ${to}`).location,
      ) * ROAD_DISTANCE_FACTOR,
    ),
    status: "open" as const,
    closureReason: null,
  }));
}

export function buildDepots(): Depot[] {
  return [
    {
      id: "D-MED",
      name: "Central Medical Depot",
      kind: "medical",
      location: { lat: 13.074, lng: 80.205 },
      junctionId: "J-W",
      inventory: {
        ambulance: { total: 6, allocated: 0, unavailable: 0 },
        medical_kit: { total: 60, allocated: 0, unavailable: 0 },
      },
    },
    {
      id: "D-RES",
      name: "North Rescue Depot",
      kind: "rescue",
      location: { lat: 13.097, lng: 80.204 },
      junctionId: "J-NW",
      inventory: {
        rescue_boat: { total: 8, allocated: 0, unavailable: 0 },
        personnel: { total: 30, allocated: 0, unavailable: 0 },
      },
    },
    {
      id: "D-SUP",
      name: "South Supply Depot",
      kind: "supply",
      location: { lat: 13.043, lng: 80.226 },
      junctionId: "J-S",
      inventory: {
        food_package: { total: 400, allocated: 0, unavailable: 0 },
        generator: { total: 6, allocated: 0, unavailable: 0 },
        medical_kit: { total: 20, allocated: 0, unavailable: 0 },
      },
    },
  ];
}

/** The three initial incidents required by the demonstration scenario. */
export const INITIAL_REPORTS: IncidentReport[] = [
  {
    type: "medical_supply_shortage",
    title: "Riverside General Hospital — critical medical supply shortage",
    locationName: "Riverside General Hospital (fictional)",
    location: { lat: 13.068, lng: 80.257 },
    affectedPopulation: 2000,
    urgency: 5,
    lifeSafetyRisk: "severe",
    vulnerablePeople: true,
    requirements: [
      { category: "medical_kit", quantity: 40 },
      { category: "ambulance", quantity: 2 },
    ],
  },
  {
    type: "flooding",
    title: "Flooded residential blocks — Lowland Colony",
    locationName: "Lowland Colony (fictional)",
    location: { lat: 13.045, lng: 80.255 },
    affectedPopulation: 6000,
    urgency: 4,
    lifeSafetyRisk: "moderate",
    requirements: [
      { category: "rescue_boat", quantity: 6 },
      { category: "personnel", quantity: 20 },
      { category: "food_package", quantity: 150 },
    ],
  },
  {
    type: "power_outage",
    title: "Grid sector power outage — Lighthouse Ward",
    locationName: "Lighthouse Ward (fictional)",
    location: { lat: 13.097, lng: 80.257 },
    affectedPopulation: 15000,
    urgency: 3,
    lifeSafetyRisk: "none",
    requirements: [
      { category: "generator", quantity: 4 },
      { category: "personnel", quantity: 6 },
    ],
  },
];

/** Scripted "new critical emergency" used by the simulation control. */
export const CRITICAL_EMERGENCY_REPORT: IncidentReport = {
  type: "infrastructure_damage",
  title: "Market overpass structural collapse — mass casualty",
  locationName: "Market Overpass (fictional)",
  location: { lat: 13.052, lng: 80.232 },
  affectedPopulation: 300,
  urgency: 5,
  lifeSafetyRisk: "severe",
  vulnerablePeople: true,
  requirements: [
    { category: "personnel", quantity: 10 },
    { category: "ambulance", quantity: 3 },
    { category: "medical_kit", quantity: 15 },
  ],
};

export function initialAgents(): AgentStatus[] {
  return (Object.keys(AGENT_PROFILES) as AgentId[]).map((id) => ({
    id,
    name: AGENT_PROFILES[id].name,
    role: AGENT_PROFILES[id].role,
    state: "never_run",
    runs: 0,
    lastRunId: null,
    lastRunAt: null,
    lastStatus: null,
    lastSummary: null,
    lastError: null,
  }));
}

/** Empty world (network + depots, no incidents). The coordinator's initial run registers incidents. */
export function createBaseState(): SwarmState {
  return {
    version: 0,
    counters: { incident: 0, allocation: 0, run: 0, event: 0 },
    incidents: [],
    depots: buildDepots(),
    junctions: structuredClone(SCENARIO_JUNCTIONS),
    roads: buildRoads(SCENARIO_JUNCTIONS),
    allocations: [],
    alerts: [],
    agents: initialAgents(),
    events: [],
    plan: null,
  };
}
