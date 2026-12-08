# SENTINEL agents & Swarm Coordinator

Deterministic, explainable, independently testable decision engine. No Express, database or
network access in this directory.

| Folder | Agent |
|---|---|
| `intake/` | 1 · Incident Intake — validate, normalise, register, resolve |
| `triage/` | 2 · Triage & Priority — explainable 0–100 score and level |
| `resource/` | 3 · Resource Management — inventory ledgers, reservations, capacity |
| `route/` | 4 · Route Intelligence — simulated road graph, detours, ETAs |
| `logistics/` | 5 · Logistics Allocation — scored, constrained matching and preemption |
| `monitoring/` | 6 · Monitoring & Reassessment — invalidation and alerts |
| `orchestrator/` | Swarm Coordinator — pipeline, conflict detection, plan, rollback |

Tunable constants: `config.ts`. Simulated scenario: `scenario.ts`.
