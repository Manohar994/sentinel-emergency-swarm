# SENTINEL Architecture

> SENTINEL is a simulation and not a real emergency dispatch service. All operational data in it
> is simulated.

## 1. Style: modular monolith, one deployable

npm workspaces, one runtime service:

| Workspace | Role |
|---|---|
| `packages/shared` (`@sentinel/shared`) | Domain model (`domain.ts`), labels, Zod request schemas (`schemas.ts`), health contract. Compiled to `dist/` and consumed by server and web. |
| `apps/server` (`@sentinel/server`) | Express 5 API, the agent engine, the coordinator, persistence adapters. In production also serves `apps/web/dist`. |
| `apps/web` (`@sentinel/web`) | React 19 + Vite + Tailwind 4 command center. No decision logic, no secrets. |

Build order: shared → web → server (`npm run build`).

## 2. Server layers

```
src/
  index.ts                      process entry: .env loading, config, listen, graceful shutdown
  app.ts                        buildApp(): adapter → repository → service → HTTP; createApp(): middleware & routes
  config/env.ts                 Zod-validated environment (fails fast with safe messages)
  api/                          HTTP only: validation, status mapping, auth, error handler
    swarmRoutes.ts  health.ts  auth.ts  errorHandler.ts  http.ts
  services/swarmService.ts      serialised execution queue, atomic persist-then-apply, snapshot/stats
  agents/                       pure decision engine (no Express, no database)
    config.ts                   all tunable constants (weights, thresholds, speeds, suitability)
    context.ts                  CoordinatorEvent, RunContext, id formatting
    scenario.ts                 simulated network, depots, initial and scripted reports
    intake/ triage/ resource/ route/ logistics/ monitoring/
    orchestrator/coordinator.ts pipeline, conflict detection, plan, rollback
  infrastructure/
    db/                         DatabaseAdapter (+ atomic commit), in-memory, Firestore, Redis (Upstash REST)
    persistence/swarmRepository.ts  state ⇄ collections, minimal diff writes
  observability/logger.ts       JSON-lines logger with audit entries
```

Business logic lives only in `agents/`; routes and UI never decide allocations.

## 3. Coordinator run lifecycle

1. `SwarmService` takes the next slot in its promise queue (no concurrent mutations).
2. `coordinate(previous, event)` deep-copies state into a draft and allocates the run/event ids.
3. Pipeline: Intake → Resource → Triage → Route → Monitoring (reassess) → Logistics → Monitoring
   (alerts). Each agent returns `{status, input, decision, reasons}`; changes are appended as
   `DecisionChange {kind, agentId, subjectId, before, after, reason}`.
4. `verifyConsistency` (conflict detection) and `buildPlan`.
5. Result: committed state + `SwarmRun`, or on any exception the **previous** state with only the
   run/event counters advanced, the failing agent marked `error`, and a `failed` run in history.
6. `SwarmRepository.commit` writes changed documents + run + event + meta in one atomic batch;
   only then does the service swap its in-memory state. A write failure returns HTTP 503 and leaves
   state untouched.

Agent status shown in the UI (`state`, `runs`, `lastRunId`, `lastSummary`, `lastError`) is written
by the coordinator from these executions; there is no client-side animation of agent activity.

### 3a. Agent responsibilities and data flow

Each agent owns one slice of the draft state; the next agent reads what the previous one wrote.

| Agent | Owns | Reads | Writes |
|---|---|---|---|
| Intake | incident registry | the event's report | new or resolved incidents, requirement lists (template if none given), nearest junction; rejects invalid, out-of-area, duplicate or over-limit reports |
| Resource | depot inventory | inventory events | stock levels; reserve/release is only possible through this module (no negative stock, no over-allocation); on a stock-out or units going out of service it releases dependent commitments, lowest priority first |
| Triage | priority assessments | incidents, network stock | 0–100 score from six factors, level, life-safety floor, explanation |
| Route | route plans | road graph, allocations | shortest open path, simulated ETA, detour flag, feasibility |
| Monitoring (reassess) | allocation validity | routes, incident status | releases allocations whose route became infeasible or whose incident is no longer active |
| Logistics | allocations | priorities, routes, stock | new allocations in priority order; Critical-only preemption; unmet demand |
| Monitoring (alerts) | alerts | everything above | unmet critical demand, shortages, unreachable incidents (per unmet category), detours, low stock |

Monitoring runs twice on purpose: once before Logistics so released stock can be re-planned in
the same run, and once after it so alerts describe the final plan. Route computes ETAs; it does
not decide whether to keep an allocation, which keeps the invalidation rule in one place.

**Event reassessment.** Every event, including a manual "re-run assessment", goes through the
full pipeline. Existing allocations are kept unless Monitoring or preemption releases them, so a
road closure reroutes deliveries instead of reshuffling the whole plan.

**Allocation logic** is described in the README (§8) and in
[EMERGENCY_MANAGEMENT_MODEL.md](EMERGENCY_MANAGEMENT_MODEL.md).

## 4. Data model & persistence

`SwarmState` = version, id counters, incidents, depots (inventory ledgers
`{total, allocated, unavailable}`; available is derived), junctions, roads, allocations (with
route, ETA history and closing reason), alerts, agent statuses, event log, response plan.

Collections (prefix `FIRESTORE_COLLECTION_PREFIX`, default `sentinel_`; Redis: `REDIS_KEY_PREFIX`, default `sentinel:`):

| Collection | Documents |
|---|---|
| `meta/state` | version, counters, junctions, alerts, agents, plan |
| `meta/version` | `{version}` — the optimistic-concurrency check |
| `incidents/{INC-…}` `depots/{D-…}` `roads/{R-…}` `allocations/{ALC-…}` | one per entity |
| `events/{EVT-…}` | timeline entries |
| `runs/{RUN-…}` | full decision history with execution traces |

* **InMemoryDatabaseAdapter** — default; `commit` stages on a copy and swaps.
* **RedisRestDatabaseAdapter** — Upstash REST API over `fetch` (no SDK). One hash per
  collection (`REDIS_KEY_PREFIX` + collection; field = id, value = JSON). `commit` runs one Lua
  script that checks the precondition and applies every write atomically.
* **Optimistic concurrency** — `meta/version` holds the committed state version. Every commit
  carries the expected previous version; a mismatch raises `ConcurrentUpdateError`. Before each
  mutation the service compares the stored version with its own and reloads if another instance
  moved ahead; a lost race is retried up to 3 times, then answered with 409
  `CONCURRENT_UPDATE`. GET requests call a throttled `sync()` (≤ one version read per 500 ms) so
  readers on other instances see new runs.
* **FirestoreDatabaseAdapter** — `@google-cloud/firestore` loaded lazily; `WriteBatch` commits
  (atomic up to 450 writes; a normal run writes ~5–20); Application Default Credentials only.
* On startup the service loads persisted state or seeds the initial scenario via an
  `initial_assessment` run. Reset re-seeds while keeping run/event ids increasing.

## 5. HTTP API

All JSON responses: `{ ok: true, data }` or `{ ok: false, error: { code, message, details?, runId? } }`.
`/api/health` keeps its original probe shape.

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | – | Liveness (DB ping) |
| `GET /api/ready` | – | Readiness (state loaded + DB reachable) |
| `GET /api/state` | – | Dashboard snapshot (state, stats, latest run, system info) |
| `GET /api/status` | – | System status summary |
| `GET /api/incidents[?status=]`, `GET /api/incidents/:id` | – | Incident registry |
| `POST /api/incidents` | operator | Report incident → full coordinator run (201) |
| `POST /api/incidents/:id/resolve` | operator | Resolve → run |
| `GET /api/resources` | – | Depots + per-category totals |
| `GET /api/allocations[?status=]` | – | Allocations incl. history |
| `GET /api/agents` | – | Agent statuses |
| `GET /api/swarm/plan`, `POST /api/swarm/assess` | –, operator | Plan / manual reassessment |
| `GET /api/history[?limit=]`, `GET /api/history/:runId` | – | Decision history |
| `GET /api/events` | – | Timeline |
| `POST /api/simulation/events` | operator | One of the five dynamic events (discriminated union) |
| `POST /api/simulation/reset` | operator | Restore initial scenario |

Status mapping: 400 schema/JSON errors, 401/403 auth, 404 unknown ids, 409 conflicts and detected
invariant violations, 413 body > 32 kB, 422 agent-level rejection (e.g. unsuitable resource,
out-of-area location), 429 rate limit, 503 persistence unavailable, 500 generic (no stack traces).

## 6. Security

* Helmet with a strict CSP (`script-src 'self'`; images only from self/data/OpenStreetMap tiles;
  `frame-ancestors 'none'`), nosniff, HSTS, referrer policy; `x-powered-by` disabled.
* CORS allow-list (`CORS_ORIGINS`); production SPA is same-origin.
* `express.json` 32 kB limit, strict JSON; malformed JSON → 400.
* Zod `strictObject` schemas reject unknown fields; control characters rejected in text.
* Rate limits: 300 req/min per IP on `/api`, 30 mutations/min (configurable); probes exempt.
* Operator authorization: `ADMIN_API_TOKEN` bearer token compared in constant time (SHA-256 +
  `timingSafeEqual`); or explicit `PUBLIC_DEMO_MODE` for simulated data; production refuses to
  start with neither. The token is typed by the operator into the UI and kept in `sessionStorage`;
  it is never part of the bundle.
* Audit log: JSON line per mutation (`action`, `actor` role, `outcome`, `runId`) — no tokens,
  bodies or IPs.
* Inventory integrity: single-writer queue, reservation checks, ledger verification, rollback.
* Container runs as non-root `node`; `.dockerignore`/`.gitignore` exclude env files and keys.

Remaining limitations: single shared operator token (no per-user identity); per-instance rate
limiting; Leaflet needs `style-src 'unsafe-inline'`. See [SECURITY.md](SECURITY.md).

## 7. Frontend

* Hash-routed sections: Overview, Incidents, Resources, Map, Agents, Logistics, Simulation,
  Timeline. Leaflet and the inventory view are code-split and lazy-loaded; inventory bars are plain
  markup (no chart library) with the numbers printed as text.
* `useSwarm` loads `/api/state` + `/api/history`, polls every 15 s while visible, and replaces
  state with the snapshot returned by each mutation (no client-side state invention).
* Loading, error (with retry), empty and success/rejection states; `aria-live` result region;
  skip link; keyboard-accessible controls; tables behind every chart.
* Colours: categorical chart series validated for colour-vision deficiency on the dark surface;
  priority and alert states always pair colour with an icon and a text label.

## 8. Deployment

**Vercel (current).** The SPA is served from Vercel's CDN (`apps/web/dist`); `vercel.json`
rewrites `/api/*` to `api/index.mjs`, a Node function that imports the compiled server
(`apps/server/dist/app.js`), builds the Express app once per instance with `serveWeb: false`, and
strips the `?path=` parameter the rewrite adds. State lives in Upstash Redis (free plan via the
Vercel integration) so any number of instances share it; without a store, each instance runs its
own in-memory demo. Static security headers (CSP, nosniff, frame denial) come from `vercel.json`.

**Cloud Run (alternative).** Single Docker image (`Dockerfile`, multi-stage, Node 22 slim,
non-root) with `--max-instances 1`. `PORT` from the environment; `TRUST_PROXY=1`. See README §17
for exact commands.
