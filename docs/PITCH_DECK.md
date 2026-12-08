# SENTINEL Pitch Deck

Ten slides, about three minutes. Speaker notes under each slide. A PowerPoint version of the same
slides is in [SENTINEL_Pitch.pptx](SENTINEL_Pitch.pptx). The spoken version is in
[PITCHING_SCRIPT.md](PITCHING_SCRIPT.md); the live demo steps are in [DEMO_GUIDE.md](DEMO_GUIDE.md).

---

## Slide 1 — SENTINEL

**One emergency. Multiple intelligent agents. One coordinated response.**

Autonomous emergency response and supply chain coordination, as a working simulation.

> Notes: Introduce the team and the vertical: emergency response logistics.

---

## Slide 2 — The problem

* In a disaster, incidents, stock and roads change by the minute.
* Decisions are split across desks: who is most urgent, what is in stock, which road is open.
* Each desk decides from its own view; a road closure or a new emergency means redoing the plan
  by hand, and the reasons get lost.

> Notes: The cost is time, and resources going to the wrong place first.

---

## Slide 3 — Why fragmented decisions fail

* Two teams can promise the same ambulance.
* A closed road is noticed only when a delivery is late.
* A new mass-casualty event needs resources that are already committed elsewhere.
* Afterwards nobody can explain why one incident was served before another.

---

## Slide 4 — The SENTINEL approach

Six specialised agents, one Swarm Coordinator, one shared, consistent picture.

| Agent | Decides |
|---|---|
| Incident Intake | Is the report valid, what does it need |
| Triage & Priority | How urgent, and why |
| Resource Management | What stock exists; no double booking |
| Route Intelligence | Which roads, how long (simulated) |
| Logistics Allocation | Which depot sends what to whom |
| Monitoring & Reassessment | What broke, what is still unmet |

> Notes: Each agent owns one decision. That keeps each rule simple and testable.

---

## Slide 5 — The coordinator prevents conflicting decisions

* Agents run in a fixed order on a private copy of the state.
* Before anything is saved, the coordinator checks the inventory ledger: no negative stock, no
  unit promised twice.
* If any agent fails, the whole run is discarded. Nothing half-done is ever committed.
* Every run is recorded with before/after values and reasons.

---

## Slide 6 — Prioritisation that puts life safety first

* Six visible factors: incident type, population, urgency, life-safety risk, vulnerable people,
  resource scarcity.
* Severe life-safety risk is never ranked below High.
* Every score shows its factors, so an operator can see why the hospital (Critical 97) comes
  before a large power outage (Medium 50).

---

## Slide 7 — A scenario where conditions change

1. A mass-casualty overpass collapse arrives → Critical 86. Crews are taken from the Medium power
   outage, not from the High flood.
2. River Bridge Road closes → two hospital deliveries rerouted, 23 → 34 and 26 → 41 minutes.
3. A depot runs out of kits → hospital rises to Critical 100; a 35-kit shortfall is flagged for a
   human decision.
4. The overpass is resolved → its crews return and go straight back to the power outage.

> Notes: All figures are simulated outputs of the engine, shown live in the demo.

---

## Slide 8 — Built to be trusted

* TypeScript end to end; deterministic, explainable rules, no black box.
* 94 server and 17 web automated tests, including random event sequences that check stock is never
  negative or over-allocated, and concurrent requests.
* Validation, rate limiting, security headers, operator token mode, audit log.
* Redis persistence keeps several serverless instances consistent.
* Interface in English, Hindi, Tamil and Telugu; light and dark themes; native, keyboard-operable controls.

---

## Slide 9 — Honest limits and next steps

**Today:** a simulation with fictional places, invented stock and estimated travel times. No live
data, no dispatch tracking, no compliance claim.

**Next:** live road and resource feeds, dispatch and field confirmation, user roles, resupply
planning, and validating the priority model with emergency managers.

---

## Slide 10 — Impact

SENTINEL turns scattered, manual decisions into one coordinated, explainable plan that updates the
moment conditions change, and keeps a human in charge of the hard calls.

**One emergency. Multiple intelligent agents. One coordinated response.**
