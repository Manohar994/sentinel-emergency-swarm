/**
 * SENTINEL domain model shared by the server (agent engine + API) and the web command center.
 *
 * Everything described by these types is SIMULATED: incidents, depots, stock levels, road
 * network and travel times are generated scenario data, not live operational data.
 */

export const INCIDENT_TYPES = [
  "medical_supply_shortage",
  "flooding",
  "power_outage",
  "food_shortage",
  "infrastructure_damage",
  "other",
] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const PRIORITY_LEVELS = ["critical", "high", "medium", "low"] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

export const RESOURCE_CATEGORIES = [
  "ambulance",
  "medical_kit",
  "rescue_boat",
  "food_package",
  "generator",
  "personnel",
] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

export const LIFE_SAFETY_RISKS = ["none", "moderate", "severe"] as const;
export type LifeSafetyRisk = (typeof LIFE_SAFETY_RISKS)[number];

export const AGENT_IDS = [
  "intake",
  "triage",
  "resource",
  "route",
  "logistics",
  "monitoring",
  "coordinator",
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  medical_supply_shortage: "Hospital medical supply shortage",
  flooding: "Flooding",
  power_outage: "Power outage",
  food_shortage: "Food shortage",
  infrastructure_damage: "Infrastructure damage",
  other: "Other emergency",
};

export const RESOURCE_LABELS: Record<ResourceCategory, string> = {
  ambulance: "Ambulances",
  medical_kit: "Medical kits",
  rescue_boat: "Rescue boats",
  food_package: "Food packages",
  generator: "Generators",
  personnel: "Emergency personnel",
};

export const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

/** Lower rank = more urgent. Used for deterministic ordering. */
export const PRIORITY_RANK: Record<PriorityLevel, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ResourceRequirement {
  category: ResourceCategory;
  quantity: number;
}

export interface PriorityFactor {
  key: "incident_type" | "population" | "urgency" | "life_safety" | "vulnerable_people" | "resource_scarcity";
  label: string;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface PriorityAssessment {
  level: PriorityLevel;
  score: number;
  factors: PriorityFactor[];
  explanation: string;
  assessedInRun: string;
}

export type IncidentStatus = "active" | "resolved";
export type ServiceStatus =
  | "awaiting_resources"
  | "partially_allocated"
  | "fully_allocated"
  | "resolved";

export interface Incident {
  id: string;
  type: IncidentType;
  title: string;
  locationName: string;
  location: GeoPoint;
  junctionId: string;
  affectedPopulation: number;
  urgency: number;
  lifeSafetyRisk: LifeSafetyRisk;
  /** Patients, elderly, young children or trapped casualties who cannot self-evacuate. */
  vulnerablePeople: boolean;
  requirements: ResourceRequirement[];
  reportedAt: string;
  registeredInRun: string;
  status: IncidentStatus;
  serviceStatus: ServiceStatus;
  resolvedAt: string | null;
  priority: PriorityAssessment | null;
}

export interface InventoryLevel {
  /** Units physically held by the depot (including allocated and unavailable units). */
  total: number;
  /** Units committed to active allocations. */
  allocated: number;
  /** Units held but out of service (breakdown, contamination, crew off-shift, ...). */
  unavailable: number;
}

export interface Depot {
  id: string;
  name: string;
  kind: "medical" | "rescue" | "supply";
  location: GeoPoint;
  junctionId: string;
  inventory: Partial<Record<ResourceCategory, InventoryLevel>>;
}

export interface Junction {
  id: string;
  name: string;
  location: GeoPoint;
}

export interface Road {
  id: string;
  name: string;
  from: string;
  to: string;
  distanceKm: number;
  status: "open" | "closed";
  closureReason: string | null;
}

export interface RoutePlan {
  feasible: boolean;
  /** Junction ids from the depot's junction to the incident's junction. */
  path: string[];
  roadIds: string[];
  distanceKm: number;
  etaMinutes: number;
  /** ETA on the network with every road open, for comparison. */
  baselineEtaMinutes: number;
  usesDetour: boolean;
  reason: string;
  simulated: true;
}

export type AllocationStatus =
  | "active"
  | "invalidated"
  | "preempted"
  | "returned"
  | "consumed";

export interface EtaRevision {
  runId: string;
  etaMinutes: number;
  reason: string;
}

export interface Allocation {
  id: string;
  incidentId: string;
  depotId: string;
  category: ResourceCategory;
  quantity: number;
  status: AllocationStatus;
  score: number;
  reason: string;
  route: RoutePlan;
  etaHistory: EtaRevision[];
  createdInRun: string;
  createdAt: string;
  closedInRun: string | null;
  closedReason: string | null;
}

export type AlertSeverity = "critical" | "warning" | "info";
export type AlertKind =
  | "unmet_critical_demand"
  | "resource_shortage"
  | "low_stock"
  | "delivery_disruption"
  | "route_infeasible"
  | "unresolved_incident"
  | "allocation_invalidated";

export interface Alert {
  id: string;
  kind: AlertKind;
  severity: AlertSeverity;
  message: string;
  incidentId: string | null;
  depotId: string | null;
  category: ResourceCategory | null;
  raisedInRun: string;
}

export interface AgentStatus {
  id: AgentId;
  name: string;
  role: string;
  state: "never_run" | "idle" | "error";
  runs: number;
  lastRunId: string | null;
  lastRunAt: string | null;
  lastStatus: TraceStepStatus | null;
  lastSummary: string | null;
  lastError: string | null;
}

export type TraceStepStatus = "completed" | "skipped" | "failed";

export interface TraceStep {
  seq: number;
  agentId: AgentId;
  phase: string;
  status: TraceStepStatus;
  /** What information the agent received. */
  input: string;
  /** What it decided. */
  decision: string;
  /** Why. */
  reasons: string[];
}

export type DecisionChangeKind =
  | "incident_registered"
  | "incident_rejected"
  | "incident_resolved"
  | "priority_assessed"
  | "priority_changed"
  | "inventory_changed"
  | "road_closed"
  | "allocation_created"
  | "allocation_rerouted"
  | "allocation_invalidated"
  | "allocation_preempted"
  | "allocation_closed"
  | "conflict_resolved";

export interface DecisionChange {
  kind: DecisionChangeKind;
  agentId: AgentId;
  subjectId: string;
  before: string | null;
  after: string | null;
  reason: string;
}

export type SimulationEventType =
  | "initial_assessment"
  | "manual_reassessment"
  | "incident_reported"
  | "new_critical_emergency"
  | "road_closure"
  | "depot_stock_out"
  | "resource_unavailable"
  | "incident_resolved"
  | "simulation_reset";

export interface EventRecord {
  id: string;
  type: SimulationEventType;
  description: string;
  occurredAt: string;
  runId: string;
  actor: string;
}

export interface SwarmRun {
  id: string;
  sequence: number;
  eventId: string;
  eventType: SimulationEventType;
  eventDescription: string;
  startedAt: string;
  status: "committed" | "failed";
  steps: TraceStep[];
  changes: DecisionChange[];
  summary: string;
  error: string | null;
}

export interface PlanAssignment {
  allocationId: string;
  depotId: string;
  depotName: string;
  category: ResourceCategory;
  quantity: number;
  etaMinutes: number;
  usesDetour: boolean;
  reason: string;
}

export interface PlanEntry {
  rank: number;
  incidentId: string;
  title: string;
  priorityLevel: PriorityLevel;
  priorityScore: number;
  serviceStatus: ServiceStatus;
  assignments: PlanAssignment[];
  unmet: ResourceRequirement[];
  fulfillmentPct: number;
}

export interface ResponsePlan {
  generatedInRun: string;
  generatedAt: string;
  status: "stable" | "strained" | "critical_gaps";
  headline: string;
  entries: PlanEntry[];
  totalUnmet: ResourceRequirement[];
}

export interface IdCounters {
  incident: number;
  allocation: number;
  run: number;
  event: number;
}

/** Complete coordinated state owned by the Swarm Coordinator. */
export interface SwarmState {
  version: number;
  counters: IdCounters;
  incidents: Incident[];
  depots: Depot[];
  junctions: Junction[];
  roads: Road[];
  allocations: Allocation[];
  alerts: Alert[];
  agents: AgentStatus[];
  events: EventRecord[];
  plan: ResponsePlan | null;
}

export interface DashboardStats {
  activeIncidents: number;
  criticalIncidents: number;
  availableUnits: number;
  allocatedUnits: number;
  unavailableUnits: number;
  unmetUnits: number;
  activeAlerts: number;
  closedRoads: number;
}

export type AuthMode = "token" | "open-development" | "open-demo";

export interface SystemInfo {
  simulation: true;
  disclaimer: string;
  databaseAdapter: "memory" | "firestore" | "redis";
  persistence: "process-memory" | "firestore" | "redis";
  authMode: AuthMode;
  environment: "development" | "test" | "production";
}

export interface DashboardSnapshot {
  state: SwarmState;
  stats: DashboardStats;
  latestRun: SwarmRun | null;
  system: SystemInfo;
}

export const SIMULATION_DISCLAIMER =
  "SENTINEL is a simulation. Incidents, depots, inventory, positions, roads and travel times are simulated scenario data, not live information. It is not a real emergency dispatch service.";

export function availableUnits(level: InventoryLevel | undefined): number {
  if (!level) return 0;
  return Math.max(0, level.total - level.allocated - level.unavailable);
}
