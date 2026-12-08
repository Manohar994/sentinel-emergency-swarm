import {
  type Depot,
  INCIDENT_TYPE_LABELS,
  type Incident,
  PRIORITY_LABELS,
  PRIORITY_RANK,
  type PriorityAssessment,
  type PriorityFactor,
  type PriorityLevel,
  RESOURCE_LABELS,
  type ResourceCategory,
} from "@sentinel/shared";
import {
  LIFE_SAFETY_POINTS,
  POPULATION_MAX_POINTS,
  POPULATION_SATURATION,
  PRIORITY_THRESHOLDS,
  SCARCITY_POINTS,
  SEVERE_RISK_MIN_LEVEL,
  TYPE_WEIGHTS,
  URGENCY_POINTS_PER_LEVEL,
  VULNERABLE_PEOPLE_POINTS,
} from "../config.js";
import { type AgentOutcome, type RunContext, recordChange } from "../context.js";
import { required } from "../errors.js";

/**
 * Agent 2 — Triage & Priority Agent.
 * Deterministic, explainable 0–100 score built from six additive factors (capped at 100):
 *   incident type (≤30) + affected population (≤25, log scale) + urgency (≤25)
 *   + life-safety risk (≤15) + vulnerable people (≤10) + network-wide resource scarcity (≤5).
 * Life-safety floor: severe life-safety risk is never ranked below High, whatever the score.
 */

export function populationPoints(population: number): number {
  if (population <= 0) return 0;
  const ratio = Math.log10(1 + population) / Math.log10(1 + POPULATION_SATURATION);
  return Math.min(POPULATION_MAX_POINTS, Math.round(POPULATION_MAX_POINTS * ratio));
}

export function levelForScore(score: number): PriorityLevel {
  for (const { level, min } of PRIORITY_THRESHOLDS) {
    if (score >= min) return level;
  }
  return "low";
}

/** Usable network stock (held minus out-of-service) per category, across all depots. */
export function usableNetworkStock(depots: Depot[]): Map<ResourceCategory, number> {
  const stock = new Map<ResourceCategory, number>();
  for (const depot of depots) {
    for (const [category, level] of Object.entries(depot.inventory) as Array<
      [ResourceCategory, NonNullable<Depot["inventory"][ResourceCategory]>]
    >) {
      stock.set(category, (stock.get(category) ?? 0) + Math.max(0, level.total - level.unavailable));
    }
  }
  return stock;
}

export function assessPriority(incident: Incident, depots: Depot[], runId: string): PriorityAssessment {
  const stock = usableNetworkStock(depots);
  const scarce = incident.requirements.filter((req) => (stock.get(req.category) ?? 0) < req.quantity);

  const factors: PriorityFactor[] = [
    {
      key: "incident_type",
      label: "Incident type",
      points: TYPE_WEIGHTS[incident.type],
      maxPoints: 30,
      detail: `${INCIDENT_TYPE_LABELS[incident.type]} carries a base weight of ${TYPE_WEIGHTS[incident.type]}.`,
    },
    {
      key: "population",
      label: "Affected population",
      points: populationPoints(incident.affectedPopulation),
      maxPoints: POPULATION_MAX_POINTS,
      detail: `${incident.affectedPopulation.toLocaleString("en-US")} people affected (log scale, saturates at ${POPULATION_SATURATION.toLocaleString("en-US")}).`,
    },
    {
      key: "urgency",
      label: "Urgency",
      points: incident.urgency * URGENCY_POINTS_PER_LEVEL,
      maxPoints: 5 * URGENCY_POINTS_PER_LEVEL,
      detail: `Reported urgency ${incident.urgency}/5.`,
    },
    {
      key: "life_safety",
      label: "Life-safety / medical risk",
      points: LIFE_SAFETY_POINTS[incident.lifeSafetyRisk],
      maxPoints: LIFE_SAFETY_POINTS.severe,
      detail: `Life-safety risk reported as ${incident.lifeSafetyRisk}.`,
    },
    {
      key: "vulnerable_people",
      label: "Vulnerable people",
      points: incident.vulnerablePeople ? VULNERABLE_PEOPLE_POINTS : 0,
      maxPoints: VULNERABLE_PEOPLE_POINTS,
      detail: incident.vulnerablePeople
        ? "People who cannot self-evacuate (patients, elderly, young children or trapped casualties) are affected."
        : "No people unable to self-evacuate were reported.",
    },
    {
      key: "resource_scarcity",
      label: "Resource scarcity",
      points: scarce.length > 0 ? SCARCITY_POINTS : 0,
      maxPoints: SCARCITY_POINTS,
      detail:
        scarce.length > 0
          ? `Network-wide usable stock cannot cover ${scarce.map((r) => RESOURCE_LABELS[r.category].toLowerCase()).join(", ")}.`
          : "Network-wide usable stock can cover every requirement.",
    },
  ];

  const score = Math.min(
    100,
    factors.reduce((sum, factor) => sum + factor.points, 0),
  );
  const scored = levelForScore(score);
  const floorApplies =
    incident.lifeSafetyRisk === "severe" && PRIORITY_RANK[scored] > PRIORITY_RANK[SEVERE_RISK_MIN_LEVEL];
  const level = floorApplies ? SEVERE_RISK_MIN_LEVEL : scored;
  const top = [...factors]
    .filter((factor) => factor.points > 0)
    .sort((a, b) => b.points / b.maxPoints - a.points / a.maxPoints || a.key.localeCompare(b.key))
    .slice(0, 3)
    .map((factor) => factor.label.toLowerCase());
  const threshold = PRIORITY_THRESHOLDS.find((t) => t.level === level)?.min ?? 0;
  const explanation = floorApplies
    ? `${PRIORITY_LABELS[level]} priority: raised from ${PRIORITY_LABELS[scored]} (score ${score}/100) because severe life-safety risk is never ranked below ${PRIORITY_LABELS[SEVERE_RISK_MIN_LEVEL]}. Main drivers: ${top.join(", ") || "none"}.`
    : `${PRIORITY_LABELS[level]} priority (score ${score}/100, threshold ${threshold}). Main drivers: ${top.join(", ") || "none"}.`;

  return { level, score, factors, explanation, assessedInRun: runId };
}

/** Deterministic ordering: priority score desc, then earliest report, then id. */
export function compareByPriority(a: Incident, b: Incident): number {
  const scoreA = a.priority?.score ?? -1;
  const scoreB = b.priority?.score ?? -1;
  if (scoreA !== scoreB) return scoreB - scoreA;
  if (a.reportedAt !== b.reportedAt) return a.reportedAt.localeCompare(b.reportedAt);
  return a.id.localeCompare(b.id);
}

export function priorityRank(incident: Incident): number {
  return incident.priority ? PRIORITY_RANK[incident.priority.level] : PRIORITY_RANK.low + 1;
}

export function runTriageAgent(ctx: RunContext): AgentOutcome {
  const active = ctx.state.incidents.filter((incident) => incident.status === "active");
  const reasons: string[] = [];
  let changed = 0;

  for (const incident of active) {
    const previous = incident.priority;
    const next = assessPriority(incident, ctx.state.depots, ctx.runId);
    // Keep the existing assessment object when nothing changed, so `assessedInRun` records
    // when the current priority was established (and unchanged incidents are not rewritten).
    const unchanged = previous && JSON.stringify(previous.factors) === JSON.stringify(next.factors);
    if (!unchanged) incident.priority = next;
    if (!previous) {
      changed += 1;
      recordChange(ctx, {
        kind: "priority_assessed",
        agentId: "triage",
        subjectId: incident.id,
        before: null,
        after: `${PRIORITY_LABELS[next.level]} (${next.score})`,
        reason: next.explanation,
      });
    } else if (previous.level !== next.level || previous.score !== next.score) {
      changed += 1;
      recordChange(ctx, {
        kind: "priority_changed",
        agentId: "triage",
        subjectId: incident.id,
        before: `${PRIORITY_LABELS[previous.level]} (${previous.score})`,
        after: `${PRIORITY_LABELS[next.level]} (${next.score})`,
        reason: next.explanation,
      });
    }
    reasons.push(`${incident.id}: ${next.explanation}`);
  }

  const ordered = [...active].sort(compareByPriority);
  return {
    status: "completed",
    input: `${active.length} active incidents and current depot stock`,
    decision:
      active.length === 0
        ? "No active incidents to prioritise"
        : `Priority order: ${ordered.map((i) => `${i.id} (${describePriority(i.priority)})`).join(" > ")}${changed ? `; ${changed} assessment(s) new or changed` : "; no priority changes"}`,
    reasons,
  };
}

function describePriority(priority: Incident["priority"]): string {
  const p = required(priority, "incident priority");
  return `${PRIORITY_LABELS[p.level]} ${p.score}`;
}
