# SENTINEL Testing

## Strategy

* **The decision engine is pure and deterministic**, so most tests call the agents and the
  coordinator directly with a fixed clock and assert exact outcomes.
* **Invariant tests** replay 8 seeded random event sequences and check, after every step, that
  stock is never negative, never over-allocated and the inventory ledger is consistent.
* **API tests** drive the real Express app through `supertest` with an in-memory database, plus
  failure-injecting adapters for persistence errors.
* **Redis tests** run the real adapter against a local `redis-server` behind a small
  Upstash-compatible REST shim (`apps/server/tests/support/upstashEmulator.ts`). They skip when
  `redis-server` is not installed.
* **Web tests** render the real React app with Testing Library against API fixtures that the real
  engine generates (`npm run fixtures`), so UI tests cannot drift from server behaviour.

## Commands

```bash
npm run lint        # Biome: lint (incl. accessibility rules), formatting, import order
npm run format      # apply formatting and import order
npm run typecheck   # strict TypeScript for shared, server and web
npm test            # server + web test suites
npm run check       # lint + typecheck + test
npm run build       # production build: shared → web → server
npm run fixtures    # regenerate web fixtures after changing engine behaviour
```

## Categories

| Area | Where | What is checked |
|---|---|---|
| Incident validation | `agents/intake.test.ts`, `api.test.ts` | missing fields, unknown fields, control characters, out-of-range values, out-of-area locations, duplicates, unsuitable resources, incident limit |
| Severity and priority | `agents/triage.test.ts` | scenario levels, factor sums, thresholds, determinism, scarcity factor, vulnerable-people factor, life-safety floor |
| Priority ordering | `triage.test.ts`, `coordinator.test.ts` | severe low-urgency hospital ranks above a mild large outage; tie-breaks |
| Resource suitability and inventory | `agents/resource.test.ts` | reserve beyond stock refused, invalid quantities refused, ledger mismatch detected, suitability matrix |
| Allocation conflicts | `logistics.test.ts`, `coordinator.test.ts` | Critical-only preemption, partial preemption, double-allocation detection before commit |
| Route closures and alternatives | `agents/route.test.ts`, `monitoring.test.ts` | shortest path, recalculated ETA after closure, infeasible when cut off, per-category unreachable alert |
| Shortages and unavailability | `resource.test.ts`, `monitoring.test.ts` | stock-out invalidates dependants, units out of service release lowest priority first, alerts raised and cleared |
| Critical arrival, resolution, reassessment | `logistics.test.ts`, `coordinator.test.ts`, `api.test.ts` | preemption on critical arrival; reusable assets return, consumables consumed, freed stock re-planned; all five simulation events through the API |
| Coordinator rollback | `coordinator.test.ts` | a failing agent leaves the previous state untouched and records a failed run |
| Concurrency | `api.test.ts`, `redis.test.ts` | parallel emergencies never over-allocate; several instances stay consistent; lost commit race retried |
| API validation and errors | `api.test.ts`, `app.test.ts`, `health.test.ts` | 400/404/409/413/422/500/503 mapping, malformed JSON, no stack traces |
| Auth and rate limiting | `api.test.ts` | 401 without token, 403 with wrong token, 429 on mutation limit |
| Security headers and CORS | `app.test.ts` | CSP, nosniff, frame protection, CORS allow-list |
| Persistence | `persistence.test.ts`, `redis.test.ts` | atomic commits, minimal writes, restart reload, safe config errors |
| Frontend | `App.test.tsx`, `components/MapView.test.tsx`, `lib/i18n.test.ts` | loading, error and retry, overview, incident board and filter, simulation controls, rejection display, language and theme switch, agents and trace, vulnerable flag sent, text route list for the map, every language translates the same strings |
| Accessibility | `App.test.tsx`, Biome a11y rules | axe-core finds no violations on any page (colour contrast excluded: jsdom has no layout); every control on every page has an accessible name; each page has section headings |

## Latest results

Run in the review environment on 8 December 2026 (Node 22, Linux). Re-run before quoting them.

| Check | Result |
|---|---|
| `npm run lint` | 80 files checked: 0 errors, 0 warnings, formatting clean |
| `npm run typecheck` | exit 0 |
| Server tests | 12 files, **94 passed, 0 failed, 0 skipped** (`redis-server` installed) |
| Web tests | 3 files, **17 passed, 0 failed, 0 skipped** |
| `npm run build` | success; largest JS chunk 396 kB (116 kB gzip) |
| `npm audit` | 0 vulnerabilities |

On a machine without `redis-server`, 6 of the Redis tests skip and the other 88 server tests run.

## Known gaps

* No browser end-to-end suite in CI; UI checks use jsdom. The map view (Leaflet) is not exercised
  in jsdom.
* Colour contrast is not checked automatically (axe cannot compute it in jsdom).
* The Firestore adapter is tested against a fake client, not a live project.
* No load or soak testing; the incident limits are generous demo values, not measured capacity.
* Deployment smoke tests (health, state, one simulation event against the public URL) are run by
  hand after each deploy; they are not automated.
