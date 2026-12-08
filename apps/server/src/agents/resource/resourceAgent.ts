import {
  type Allocation,
  type AllocationStatus,
  availableUnits,
  type Depot,
  type Incident,
  type InventoryLevel,
  RESOURCE_LABELS,
  type ResourceCategory,
  type SwarmState,
} from "@sentinel/shared";
import { REUSABLE_CATEGORIES, SUITABILITY } from "../config.js";
import { type AgentOutcome, type RunContext, recordChange } from "../context.js";
import { DomainError } from "../errors.js";
import { compareByPriority } from "../triage/triageAgent.js";

/**
 * Agent 3 — Resource Management Agent.
 * Single owner of depot inventory. Every reservation and release goes through this module so
 * that double allocation, negative stock and allocation beyond stock are impossible.
 */

export function getDepot(state: SwarmState, depotId: string): Depot {
  const depot = state.depots.find((item) => item.id === depotId);
  if (!depot) throw new DomainError("NOT_FOUND", `Depot ${depotId} does not exist`);
  return depot;
}

export function getLevel(depot: Depot, category: ResourceCategory): InventoryLevel {
  const level = depot.inventory[category];
  if (!level) {
    throw new DomainError("NOT_FOUND", `${depot.name} does not stock ${RESOURCE_LABELS[category].toLowerCase()}`);
  }
  return level;
}

export function suitability(incident: Incident, category: ResourceCategory): number {
  return SUITABILITY[incident.type][category] ?? 0;
}

/** Reserve units for an allocation. Throws instead of over-allocating. */
export function reserve(state: SwarmState, depotId: string, category: ResourceCategory, quantity: number): void {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new DomainError("INVARIANT_VIOLATION", `Invalid reservation quantity ${quantity}`);
  }
  const depot = getDepot(state, depotId);
  const level = getLevel(depot, category);
  const available = availableUnits(level);
  if (quantity > available) {
    throw new DomainError(
      "CONFLICT",
      `Cannot reserve ${quantity} ${category} at ${depot.name}: only ${available} available`,
    );
  }
  level.allocated += quantity;
}

/**
 * Close an active allocation and update inventory accordingly.
 * - returned / invalidated / preempted: units go back to the depot's free stock.
 * - consumed: units are used up and leave the depot's inventory.
 */
export function closeAllocation(
  ctx: RunContext,
  allocation: Allocation,
  status: Exclude<AllocationStatus, "active">,
  reason: string,
): void {
  if (allocation.status !== "active") {
    throw new DomainError("CONFLICT", `Allocation ${allocation.id} is already ${allocation.status}`);
  }
  const level = getLevel(getDepot(ctx.state, allocation.depotId), allocation.category);
  if (level.allocated < allocation.quantity) {
    throw new DomainError("INVARIANT_VIOLATION", `Depot ledger for ${allocation.id} is inconsistent`);
  }
  level.allocated -= allocation.quantity;
  if (status === "consumed") {
    level.total -= allocation.quantity;
  }
  allocation.status = status;
  allocation.closedInRun = ctx.runId;
  allocation.closedReason = reason;
}

/**
 * When usable capacity (total − unavailable) drops below what is committed, release the
 * lowest-priority allocations from that depot/category until the ledger fits again.
 */
export function enforceCapacity(
  ctx: RunContext,
  depot: Depot,
  category: ResourceCategory,
  cause: string,
): Allocation[] {
  const level = getLevel(depot, category);
  const released: Allocation[] = [];
  const incidents = new Map(ctx.state.incidents.map((incident) => [incident.id, incident]));
  const candidates = ctx.state.allocations
    .filter((a) => a.status === "active" && a.depotId === depot.id && a.category === category)
    .sort((a, b) => {
      // lowest priority first, newest first within equal priority
      const ia = incidents.get(a.incidentId);
      const ib = incidents.get(b.incidentId);
      const byPriority = ia && ib ? compareByPriority(ib, ia) : 0;
      return byPriority || b.id.localeCompare(a.id);
    });
  for (const allocation of candidates) {
    if (level.allocated <= level.total - level.unavailable) break;
    closeAllocation(ctx, allocation, "invalidated", cause);
    released.push(allocation);
    recordChange(ctx, {
      kind: "allocation_invalidated",
      agentId: "resource",
      subjectId: allocation.id,
      before: `${allocation.quantity} ${category} from ${depot.name} → ${allocation.incidentId}`,
      after: "released for re-planning",
      reason: cause,
    });
  }
  return released;
}

/** Throws if any ledger is inconsistent. Used by the coordinator before committing. */
export function verifyInventory(state: SwarmState): void {
  for (const depot of state.depots) {
    for (const [category, level] of Object.entries(depot.inventory) as Array<[ResourceCategory, InventoryLevel]>) {
      const committed = state.allocations
        .filter((a) => a.status === "active" && a.depotId === depot.id && a.category === category)
        .reduce((sum, a) => sum + a.quantity, 0);
      if (level.total < 0 || level.allocated < 0 || level.unavailable < 0) {
        throw new DomainError("INVARIANT_VIOLATION", `Negative inventory for ${category} at ${depot.name}`);
      }
      if (level.allocated + level.unavailable > level.total) {
        throw new DomainError("INVARIANT_VIOLATION", `Over-allocation of ${category} at ${depot.name}`);
      }
      if (committed !== level.allocated) {
        throw new DomainError(
          "INVARIANT_VIOLATION",
          `Ledger mismatch for ${category} at ${depot.name}: ${committed} committed vs ${level.allocated} recorded`,
        );
      }
    }
  }
}

function inventorySummary(state: SwarmState): string {
  const totals = new Map<ResourceCategory, { available: number; allocated: number; total: number }>();
  for (const depot of state.depots) {
    for (const [category, level] of Object.entries(depot.inventory) as Array<[ResourceCategory, InventoryLevel]>) {
      const entry = totals.get(category) ?? { available: 0, allocated: 0, total: 0 };
      entry.available += availableUnits(level);
      entry.allocated += level.allocated;
      entry.total += level.total;
      totals.set(category, entry);
    }
  }
  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, t]) => `${RESOURCE_LABELS[category]} ${t.available}/${t.total} free`)
    .join(" · ");
}

export function runResourceAgent(ctx: RunContext): AgentOutcome {
  const { event, state } = ctx;
  const reasons: string[] = [];
  let decision = "Inventory unchanged; ledgers verified";
  let input = "Depot inventory ledgers";

  if (event.type === "depot_stock_out") {
    const depot = getDepot(state, event.depotId);
    const level = getLevel(depot, event.category);
    const before = `${level.total} held (${availableUnits(level)} free, ${level.allocated} committed)`;
    level.total = 0;
    level.unavailable = 0;
    input = `Stock-out report: ${RESOURCE_LABELS[event.category]} at ${depot.name}`;
    const released = enforceCapacity(
      ctx,
      depot,
      event.category,
      `${depot.name} ran out of ${RESOURCE_LABELS[event.category].toLowerCase()}; undispatched commitment cancelled`,
    );
    recordChange(ctx, {
      kind: "inventory_changed",
      agentId: "resource",
      subjectId: `${depot.id}:${event.category}`,
      before,
      after: "0 held",
      reason: "Depot reported a stock-out (simulated event).",
    });
    decision = `Set ${RESOURCE_LABELS[event.category].toLowerCase()} stock at ${depot.name} to 0 and released ${released.length} dependent allocation(s)`;
    reasons.push(`Released allocations: ${released.map((a) => a.id).join(", ") || "none"}.`);
  } else if (event.type === "resource_unavailable") {
    const depot = getDepot(state, event.depotId);
    const level = getLevel(depot, event.category);
    const inService = level.total - level.unavailable;
    if (inService <= 0) {
      throw new DomainError("CONFLICT", `No in-service ${event.category} remain at ${depot.name}`);
    }
    const affected = Math.min(event.quantity, inService);
    const before = `${inService} in service`;
    level.unavailable += affected;
    input = `${event.quantity} ${RESOURCE_LABELS[event.category].toLowerCase()} at ${depot.name} reported out of service`;
    const released = enforceCapacity(
      ctx,
      depot,
      event.category,
      `${affected} ${RESOURCE_LABELS[event.category].toLowerCase()} at ${depot.name} became unavailable; capacity no longer covers this commitment`,
    );
    recordChange(ctx, {
      kind: "inventory_changed",
      agentId: "resource",
      subjectId: `${depot.id}:${event.category}`,
      before,
      after: `${level.total - level.unavailable} in service`,
      reason: `${affected} unit(s) marked unavailable (simulated breakdown).`,
    });
    decision = `Marked ${affected} unit(s) unavailable; ${released.length} allocation(s) released to stay within capacity`;
    if (affected < event.quantity) reasons.push(`Only ${affected} unit(s) were still in service.`);
    reasons.push(
      `Released allocations: ${released.map((a) => a.id).join(", ") || "none — free stock absorbed the loss"}.`,
    );
  } else if (event.type === "incident_resolved") {
    const incidentAllocations = state.allocations.filter(
      (a) => a.status === "active" && a.incidentId === event.incidentId,
    );
    input = `${incidentAllocations.length} active allocation(s) of resolved incident ${event.incidentId}`;
    for (const allocation of incidentAllocations) {
      const reusable = REUSABLE_CATEGORIES.has(allocation.category);
      closeAllocation(
        ctx,
        allocation,
        reusable ? "returned" : "consumed",
        reusable
          ? "Incident resolved; reusable asset returned to depot"
          : "Incident resolved; consumables delivered and used",
      );
      recordChange(ctx, {
        kind: "allocation_closed",
        agentId: "resource",
        subjectId: allocation.id,
        before: `${allocation.quantity} ${allocation.category} committed`,
        after: reusable ? "returned to stock" : "consumed",
        reason: `Incident ${event.incidentId} resolved.`,
      });
    }
    decision = `Closed ${incidentAllocations.length} allocation(s): reusable assets returned, consumables recorded as delivered`;
  }

  verifyInventory(state);
  reasons.push(`Network stock: ${inventorySummary(state)}.`);
  return { status: "completed", input, decision, reasons };
}
