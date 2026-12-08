import type {
  IncidentType,
  LifeSafetyRisk,
  PriorityLevel,
  ResourceCategory,
  ResourceRequirement,
} from "@sentinel/shared";

/**
 * Tunable, documented constants for the deterministic agent engine.
 * Every number here is a simulation parameter, not a real-world operational figure.
 */

/** Triage: points awarded for the incident type (max 30). */
export const TYPE_WEIGHTS: Record<IncidentType, number> = {
  medical_supply_shortage: 30,
  infrastructure_damage: 24,
  flooding: 22,
  power_outage: 14,
  food_shortage: 14,
  other: 10,
};

export const POPULATION_MAX_POINTS = 25;
/** Population at or above this value earns the maximum population points (log scale). */
export const POPULATION_SATURATION = 100_000;
export const URGENCY_POINTS_PER_LEVEL = 5; // urgency 1..5 => 5..25
export const LIFE_SAFETY_POINTS: Record<LifeSafetyRisk, number> = {
  none: 0,
  moderate: 7,
  severe: 15,
};
export const SCARCITY_POINTS = 5;
/** Points when people who cannot self-evacuate are affected (patients, elderly, children, trapped casualties). */
export const VULNERABLE_PEOPLE_POINTS = 10;
/**
 * Life-safety floor: an incident with severe life-safety risk is never ranked below this level,
 * whatever its other factors (life safety comes first in emergency prioritisation).
 */
export const SEVERE_RISK_MIN_LEVEL: PriorityLevel = "high";

/** Minimum score for each priority level (score is 0..100). */
export const PRIORITY_THRESHOLDS: Array<{ level: PriorityLevel; min: number }> = [
  { level: "critical", min: 75 },
  { level: "high", min: 55 },
  { level: "medium", min: 35 },
  { level: "low", min: 0 },
];

/**
 * Resource suitability matrix (0 = unsuitable, 1 = primary resource for the incident type).
 * The Intake Agent rejects requirements with suitability 0; the Logistics Agent fills
 * requirements in descending suitability order so essential resources are matched first.
 */
export const SUITABILITY: Record<IncidentType, Partial<Record<ResourceCategory, number>>> = {
  medical_supply_shortage: { medical_kit: 1, ambulance: 1, personnel: 0.6, generator: 0.5 },
  flooding: { rescue_boat: 1, personnel: 1, food_package: 0.8, medical_kit: 0.6, ambulance: 0.5 },
  power_outage: { generator: 1, personnel: 0.7 },
  food_shortage: { food_package: 1, personnel: 0.6 },
  infrastructure_damage: { personnel: 1, ambulance: 0.9, medical_kit: 0.7, generator: 0.6 },
  other: {
    ambulance: 0.5,
    medical_kit: 0.5,
    rescue_boat: 0.5,
    food_package: 0.5,
    generator: 0.5,
    personnel: 0.5,
  },
};

/** Default requirement templates applied by the Intake Agent when a report lists none. */
export const REQUIREMENT_TEMPLATES: Record<IncidentType, ResourceRequirement[]> = {
  medical_supply_shortage: [
    { category: "medical_kit", quantity: 20 },
    { category: "ambulance", quantity: 1 },
  ],
  flooding: [
    { category: "rescue_boat", quantity: 2 },
    { category: "personnel", quantity: 8 },
  ],
  power_outage: [
    { category: "generator", quantity: 2 },
    { category: "personnel", quantity: 2 },
  ],
  food_shortage: [{ category: "food_package", quantity: 100 }],
  infrastructure_damage: [
    { category: "personnel", quantity: 8 },
    { category: "ambulance", quantity: 1 },
  ],
  other: [{ category: "personnel", quantity: 4 }],
};

/** Reusable assets return to stock when an incident is resolved; consumables are used up. */
export const REUSABLE_CATEGORIES: ReadonlySet<ResourceCategory> = new Set([
  "ambulance",
  "rescue_boat",
  "generator",
  "personnel",
]);

/** Route Intelligence: simulated average speeds (km/h) by what is being moved. */
export const TRAVEL_SPEED_KMH: Record<ResourceCategory, number> = {
  ambulance: 45,
  medical_kit: 35,
  rescue_boat: 30,
  food_package: 35,
  generator: 30,
  personnel: 40,
};
/** Fixed dispatch / loading time added to every delivery estimate (minutes). */
export const DISPATCH_MINUTES = 10;
/** Straight-line distance is multiplied by this to approximate road distance. */
export const ROAD_DISTANCE_FACTOR = 1.25;
/** Deliveries slower than this are considered infeasible. */
export const MAX_FEASIBLE_ETA_MINUTES = 120;

/** Logistics scoring weights (sum to 1). */
export const ALLOCATION_WEIGHTS = { proximity: 0.6, coverage: 0.4 } as const;

/** Monitoring thresholds. */
export const LOW_STOCK_RATIO = 0.2;
export const DISRUPTION_ETA_INCREASE_RATIO = 0.25;

/** Simulation area bounds: reports outside this box are rejected by intake. */
export const SIMULATION_BOUNDS = { minLat: 12.95, maxLat: 13.2, minLng: 80.1, maxLng: 80.35 } as const;

/**
 * Abuse guard for the public demo: every run re-assesses every active incident, so an
 * unbounded registry would let anonymous users slow the shared demo down. Real capacity
 * planning would size these from load tests; these are deliberately generous demo limits.
 */
export const MAX_ACTIVE_INCIDENTS = 25;
export const MAX_INCIDENTS_IN_STATE = 100;

/** How many runs of history the coordinator keeps in its in-state event log. */
export const MAX_EVENTS_IN_STATE = 200;
