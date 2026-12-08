# SENTINEL Emergency Management Model

> SENTINEL is a decision-support **simulation**. It is not a dispatch system, it receives no live
> data, and it has not been assessed against any official emergency management standard. The
> rules below are a transparent, simplified model inspired by common incident-management ideas
> (life safety first, prioritise scarce resources, reassess when conditions change). Every number
> is a tunable simulation parameter in `apps/server/src/agents/config.ts`, not an operational
> figure.

## 1. Assumptions

* One emergency operations centre (EOC) coordinates a small, fixed network: three depots, a
  9-junction, 12-road graph and six resource categories.
* Reports arrive already structured (type, location, population, urgency 1–5, life-safety risk,
  whether people who cannot self-evacuate are affected, optional resource list). Free-text intake,
  verification of reports and multi-source fusion are out of scope.
* Resources are either **reusable** (ambulances, rescue boats, generators, personnel crews), which
  return to their depot when an incident is resolved, or **consumable** (medical kits, food
  packages), which are recorded as delivered and used.
* An allocation is a **planning commitment** from a depot to an incident. SENTINEL does not track
  dispatch, travel or arrival.
* Travel times are estimates on a hand-built graph: straight-line distance × 1.25, divided by a
  fixed speed per category, plus 10 minutes of loading. They are not traffic forecasts.

## 2. Incident classification

| Type | Base weight (of 30) | Suitable resources (1 = primary) | Default requirement if none reported |
|---|---|---|---|
| Medical supply shortage | 30 | medical kit 1, ambulance 1, personnel 0.6, generator 0.5 | 20 kits, 1 ambulance |
| Infrastructure damage | 24 | personnel 1, ambulance 0.9, medical kit 0.7, generator 0.6 | 8 personnel, 1 ambulance |
| Flooding | 22 | rescue boat 1, personnel 1, food 0.8, medical kit 0.6, ambulance 0.5 | 2 boats, 8 personnel |
| Power outage | 14 | generator 1, personnel 0.7 | 2 generators, 2 personnel |
| Food shortage | 14 | food package 1, personnel 0.6 | 100 food packages |
| Other | 10 | every category 0.5 | 4 personnel |

The Intake Agent rejects a request for a resource with no suitability for the type (for example,
a rescue boat for a power outage), a location outside the simulated area, a duplicate of an active
incident, or a report beyond the demo's limit of 25 active / 100 total incidents.

## 3. Prioritisation

The Triage Agent scores every active incident from six additive factors (capped at 100):

| Factor | Points | Why it is there |
|---|---|---|
| Incident type | ≤ 30 | Some incident types threaten life more directly |
| Affected population | ≤ 25, log scale, saturates at 100 000 | Scale matters, but 10× the people should not mean 10× the priority |
| Reported urgency | 5 per level (≤ 25) | Time pressure reported by the field |
| Life-safety / medical risk | none 0 · moderate 7 · severe 15 | Life safety first |
| Vulnerable people | 10 | People who cannot self-evacuate (patients, elderly, young children, trapped casualties) need help sooner |
| Resource scarcity | 5 | Network-wide usable stock cannot cover one of the requirements, so the decision is more consequential |

Levels: **Critical ≥ 75, High ≥ 55, Medium ≥ 35, Low otherwise.**

**Life-safety floor.** A score is a blend, so a small incident with severe life-safety risk could
otherwise land in Medium or Low. SENTINEL never ranks severe life-safety risk below **High**, and
the explanation says when the floor was applied.

**Explaining one incident over another.** Each assessment lists every factor with its points,
maximum and a sentence of detail, plus the three strongest drivers. Ties are broken by earlier
report time, then id, so the order is always reproducible.

Initial scenario (all fictional): hospital supply shortage → Critical 97; flooded residential
blocks → High 68; power outage → Medium 50.

## 4. Resource suitability and allocation

The Logistics Agent serves incidents in priority order. Within an incident it fills the most
suitable requirement first. For each outstanding need it ranks depots that have free stock and a
feasible route by `0.6 × proximity + 0.4 × coverage`, where proximity is `1 − ETA / 120 min` and
coverage is how much of the need the depot can supply. It reserves through the Resource Agent,
which refuses anything beyond available stock.

**Scarcity and preemption.** If a Critical incident is still short, the swarm takes units from
active allocations of strictly lower-priority incidents, lowest priority first, then shortest ETA.
Partial preemption leaves the donor what it does not need to give up. Every preempted allocation
stays in history with its reason. Two Critical incidents never preempt each other; the shortfall is
reported as unmet critical demand for a human to resolve.

## 5. Logistics constraints

* A delivery whose estimated time exceeds 120 minutes is treated as infeasible.
* Closed roads are removed from the graph; the Route Agent recomputes the shortest open path and
  records the ETA before and after. A detour longer than baseline raises a disruption alert.
* If no open road reaches an incident for a category it still needs, the Monitoring Agent raises
  a critical "cannot be reached" alert that names those categories.

## 6. Reassessment

Every event runs the full agent pipeline on a private copy of the state:

1. Intake registers or resolves incidents.
2. Resource applies stock changes and releases commitments it can no longer honour, lowest
   priority first.
3. Triage re-scores everything (scarcity can change after a stock-out).
4. Route recomputes every active delivery.
5. Monitoring releases allocations whose route became infeasible or whose incident closed.
6. Logistics re-plans released and unmet demand.
7. Monitoring publishes alerts for the final plan.

The coordinator checks inventory consistency before committing. Any failure discards the copy,
so a half-applied decision is never saved.

## 7. Simulation limitations

* Fixed scenario network, fictional places, invented population and stock figures.
* No live traffic, weather, GPS, hospital capacity or telephony data.
* No resupply or replenishment event: stock only returns when reusable assets come back.
* Resolution assumes consumables were delivered and used.

## 8. Operational limitations

* No dispatch, en-route or arrival tracking, and no communication with field teams.
* No user accounts or roles beyond one shared operator token.
* Critical-versus-critical conflicts are reported, not resolved automatically.
* The scoring weights are illustrative. A real deployment would need them set and validated with
  emergency managers, and tested against historical incidents.
