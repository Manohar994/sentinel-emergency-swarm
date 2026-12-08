import {
  INCIDENT_TYPE_LABELS,
  IncidentReportSchema,
  RESOURCE_LABELS,
  type Incident,
  type Junction,
  type NormalizedIncidentReport,
  type ResourceCategory,
  type ResourceRequirement,
} from "@sentinel/shared";
import {
  MAX_ACTIVE_INCIDENTS,
  MAX_INCIDENTS_IN_STATE,
  REQUIREMENT_TEMPLATES,
  SIMULATION_BOUNDS,
  SUITABILITY,
} from "../config.js";
import { DomainError } from "../errors.js";
import { haversineKm } from "../geo.js";
import { recordChange, skipped, type AgentOutcome, type RunContext } from "../context.js";

/**
 * Agent 1 — Incident Intake Agent.
 * Validates and normalizes incoming reports, assigns ids, attaches the incident to the
 * simulated road network and maintains the incident registry (including resolution).
 */

export interface IntakeResult {
  incident: Incident;
  notes: string[];
}

/** Pure validation + normalization. Throws DomainError(VALIDATION_FAILED) on bad input. */
export function validateReport(raw: unknown): NormalizedIncidentReport {
  const parsed = IncidentReportSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DomainError(
      "VALIDATION_FAILED",
      "Incident report is invalid or incomplete",
      parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
    );
  }
  const report = parsed.data;
  const { lat, lng } = report.location;
  if (
    lat < SIMULATION_BOUNDS.minLat ||
    lat > SIMULATION_BOUNDS.maxLat ||
    lng < SIMULATION_BOUNDS.minLng ||
    lng > SIMULATION_BOUNDS.maxLng
  ) {
    throw new DomainError("VALIDATION_FAILED", "Incident location is outside the simulation area", [
      { path: "location", message: "Location must lie inside the simulated operating area" },
    ]);
  }
  return report;
}

/** Merge duplicate categories and apply the type template when no requirements are given. */
export function normalizeRequirements(
  type: NormalizedIncidentReport["type"],
  requested: ResourceRequirement[] | undefined,
): { requirements: ResourceRequirement[]; notes: string[] } {
  const notes: string[] = [];
  const source = requested && requested.length > 0 ? requested : REQUIREMENT_TEMPLATES[type];
  if (!requested || requested.length === 0) {
    notes.push(`No resource requirements reported; applied the standard ${INCIDENT_TYPE_LABELS[type]} template.`);
  }
  const merged = new Map<ResourceCategory, number>();
  for (const req of source) {
    merged.set(req.category, (merged.get(req.category) ?? 0) + req.quantity);
  }
  if (requested && merged.size < requested.length) {
    notes.push("Duplicate resource categories were merged.");
  }
  const unsuitable = [...merged.keys()].filter((category) => !(SUITABILITY[type][category] ?? 0));
  if (unsuitable.length > 0) {
    throw new DomainError(
      "VALIDATION_FAILED",
      "Requested resources are not suitable for this incident type",
      unsuitable.map((category) => ({
        path: "requirements",
        message: `${RESOURCE_LABELS[category]} cannot be used for ${INCIDENT_TYPE_LABELS[type]}`,
      })),
    );
  }
  const requirements = [...merged.entries()]
    .map(([category, quantity]) => ({ category, quantity }))
    .sort((a, b) => a.category.localeCompare(b.category));
  return { requirements, notes };
}

export function nearestJunction(junctions: Junction[], point: { lat: number; lng: number }): Junction {
  let best: Junction | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const junction of [...junctions].sort((a, b) => a.id.localeCompare(b.id))) {
    const distance = haversineKm(junction.location, point);
    if (distance < bestDistance) {
      best = junction;
      bestDistance = distance;
    }
  }
  if (!best) {
    throw new DomainError("INVARIANT_VIOLATION", "Road network has no junctions");
  }
  return best;
}

/** Validate, normalize and register a new incident in the draft state. */
export function registerIncident(ctx: RunContext, raw: unknown): IntakeResult {
  const report = validateReport(raw);
  const { requirements, notes } = normalizeRequirements(report.type, report.requirements);

  const duplicate = ctx.state.incidents.find(
    (incident) =>
      incident.status === "active" &&
      incident.type === report.type &&
      incident.title.toLowerCase() === report.title.toLowerCase() &&
      haversineKm(incident.location, report.location) < 0.25,
  );
  if (duplicate) {
    throw new DomainError(
      "CONFLICT",
      `This incident appears to duplicate active incident ${duplicate.id}`,
      [{ path: "title", message: `Same type, title and location as ${duplicate.id}` }],
    );
  }

  const activeCount = ctx.state.incidents.filter((incident) => incident.status === "active").length;
  if (activeCount >= MAX_ACTIVE_INCIDENTS || ctx.state.incidents.length >= MAX_INCIDENTS_IN_STATE) {
    throw new DomainError(
      "CONFLICT",
      "The simulation has reached its incident limit; resolve incidents or reset the simulation",
      [
        {
          path: "incidents",
          message: `Limits: ${MAX_ACTIVE_INCIDENTS} active and ${MAX_INCIDENTS_IN_STATE} total incidents per simulation`,
        },
      ],
    );
  }

  const junction = nearestJunction(ctx.state.junctions, report.location);
  const incident: Incident = {
    id: ctx.nextId("incident"),
    type: report.type,
    title: report.title,
    locationName: report.locationName,
    location: report.location,
    junctionId: junction.id,
    affectedPopulation: report.affectedPopulation,
    urgency: report.urgency,
    lifeSafetyRisk: report.lifeSafetyRisk,
    vulnerablePeople: report.vulnerablePeople,
    requirements,
    reportedAt: report.reportedAt ?? ctx.now,
    registeredInRun: ctx.runId,
    status: "active",
    serviceStatus: "awaiting_resources",
    resolvedAt: null,
    priority: null,
  };
  ctx.state.incidents.push(incident);
  recordChange(ctx, {
    kind: "incident_registered",
    agentId: "intake",
    subjectId: incident.id,
    before: null,
    after: `${INCIDENT_TYPE_LABELS[incident.type]} at ${incident.locationName}`,
    reason: `Report validated; attached to ${junction.name} on the simulated road network.`,
  });
  return { incident, notes: [`Attached to nearest junction ${junction.name}.`, ...notes] };
}

export function resolveIncident(ctx: RunContext, incidentId: string): Incident {
  const incident = ctx.state.incidents.find((item) => item.id === incidentId);
  if (!incident) {
    throw new DomainError("NOT_FOUND", `Incident ${incidentId} does not exist`);
  }
  if (incident.status === "resolved") {
    throw new DomainError("CONFLICT", `Incident ${incidentId} is already resolved`);
  }
  incident.status = "resolved";
  incident.serviceStatus = "resolved";
  incident.resolvedAt = ctx.now;
  recordChange(ctx, {
    kind: "incident_resolved",
    agentId: "intake",
    subjectId: incident.id,
    before: "active",
    after: "resolved",
    reason: "Incident reported as resolved; its resources will be returned or marked consumed.",
  });
  return incident;
}

export function runIntakeAgent(ctx: RunContext): AgentOutcome {
  const { event } = ctx;
  if (event.type === "incident_reported" || event.type === "new_critical_emergency") {
    const { incident, notes } = registerIncident(ctx, event.report);
    return {
      status: "completed",
      input: `New ${event.type === "new_critical_emergency" ? "critical emergency" : "incident"} report`,
      decision: `Registered ${incident.id} — ${incident.title}`,
      reasons: [
        "All required fields present and within valid ranges.",
        `Requirements: ${incident.requirements.map((r) => `${r.quantity} ${RESOURCE_LABELS[r.category].toLowerCase()}`).join(", ")}.`,
        ...notes,
      ],
    };
  }
  if (event.type === "initial_assessment" || event.type === "simulation_reset") {
    const registered = event.reports.map((report) => registerIncident(ctx, report).incident);
    return {
      status: "completed",
      input: `${event.reports.length} initial scenario report(s)`,
      decision: `Registered ${registered.map((i) => i.id).join(", ")}`,
      reasons: registered.map((i) => `${i.id}: ${INCIDENT_TYPE_LABELS[i.type]} at ${i.locationName}.`),
    };
  }
  if (event.type === "incident_resolved") {
    const incident = resolveIncident(ctx, event.incidentId);
    return {
      status: "completed",
      input: `Resolution report for ${event.incidentId}`,
      decision: `Marked ${incident.id} as resolved in the incident registry`,
      reasons: ["Incident existed and was still active."],
    };
  }
  const active = ctx.state.incidents.filter((incident) => incident.status === "active").length;
  return skipped(`${active} active incidents in registry`, "No new incident report or registry change in this event.");
}
