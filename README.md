# SENTINEL — Autonomous Emergency Response & Supply Chain Logistics Swarm

> **One emergency. Multiple intelligent agents. One coordinated response.**

> ⚠️ **SENTINEL is a simulation, not a real emergency dispatch service.** Every incident, depot,
> stock level, map position, road and travel time in this application is simulated scenario data.
> Place names are fictional. Do not use it to make real emergency decisions.

---

## 1. Problem statement

During a disaster many incidents compete for the same limited resources. A hospital runs out of
medical supplies while a residential area floods and a grid sector loses power. Each needs
ambulances, boats, generators, food or crews, and the information about stock, roads and priorities
is usually scattered across teams that coordinate by phone. Allocations go stale the moment a road
closes or a depot runs dry, and nobody can say *why* a crew was sent where it was.

## 2. Chosen vertical

**Emergency response & supply-chain logistics** — a smart, dynamic decision assistant for a
disaster-operations command center.

## 3. Target users and use case

* **Emergency operations coordinators** who must decide which incident gets which resource *now*,
  and re-decide when conditions change.
* **Logistics / depot managers** who need to see stock, commitments and shortages per depot.
* **Reviewers and trainers** who need an auditable, explainable record of every decision.

Use case: an operator watches the coordinated response plan, injects events (a new critical
emergency, a road closure, a stock-out, a breakdown, a resolution) and sees the swarm re-plan
with a clear before → after explanation.

## 4. Solution overview

SENTINEL is a **working decision engine**: six specialised agents and a central coordinator run on
the server for every event, mutate a private copy of the shared state, and commit a new coordinated
response plan atomically. The React command center only displays backend state and sends events;
it holds no decision logic of its own.

* Deterministic and explainable — no LLM, no randomness, no paid APIs. The same events always
  produce the same plan, and every decision carries its reasons.
* Consistent — inventory can never go negative, be double-allocated, or exceed stock; any agent
  failure rolls back the whole run.
* Auditable — every run (including rejected ones) is kept with its full execution trace and the
  list of previous → updated decisions.

## 5. Six-agent architecture

| # | Agent | Owns | Decides |
|---|---|---|---|
| 1 | **Incident Intake** (`agents/intake`) | Incident registry | Validates (Zod + semantic checks: simulation bounds, resource suitability, duplicates), normalises, applies requirement templates, assigns `INC-nnnn` ids, attaches to the road network, records resolutions. Rejects invalid input safely. |
| 2 | **Triage & Priority** (`agents/triage`) | Priority assessments | Deterministic 0–100 score from five factors with a human-readable explanation; maps to Critical / High / Medium / Low. |
| 3 | **Resource Management** (`agents/resource`) | Depot inventory ledgers | Single gatekeeper for reservations and releases; applies stock-outs, breakdowns, returns and consumption; enforces capacity lowest-priority-first; verifies ledgers. |
| 4 | **Route Intelligence** (`agents/route`) | Road network, delivery routes | Dijkstra over a simulated road graph, detours around closures, simulated ETAs, feasibility (≤120 min). Clearly labelled *simulated* — no live traffic. |
| 5 | **Logistics Allocation** (`agents/logistics`) | Allocations | Transparent scoring + constraints; serves incidents in priority order; explains each choice and its alternatives; reports unmet demand; preempts lower-priority commitments only for Critical incidents. |
| 6 | **Monitoring & Reassessment** (`agents/monitoring`) | Alerts | Before allocation: releases allocations that are no longer suitable (infeasible route, inactive incident). After allocation: detects shortages, unmet critical demand, unreachable incidents, delivery disruptions, low stock. |

## 6. Swarm Coordinator

`agents/orchestrator/coordinator.ts` runs this fixed sequence for **every** event:

```
Intake → Resource Mgmt → Triage → Route → Monitoring (reassess) → Logistics → Monitoring (alerts) → Coordinator (verify + plan)
```

1. Deep-copies the committed state into a **draft**; agents communicate only through that draft
   (data passing), never through globals.
2. Records a trace step per agent: *what it received, what it decided, why*. Agents with nothing to
   do record `skipped` with the reason.
3. **Conflict detection** before commit: ledgers must equal active allocations, no negative or
   over-allocated stock, no incident over-supplied, no active allocation to an inactive incident or
   on an infeasible route. Competing demand resolved by preemption is logged as `conflict_resolved`.
4. Builds the **coordinated response plan** (ranked incidents, assignments, ETAs, unmet needs,
   overall status: stable / strained / critical gaps).
5. On any failure the draft is discarded, the run is stored as `failed` with the failing step, and
   the agent shows an error state. Nothing is partially applied.

The `SwarmService` serialises all state changes through a single async queue (no two requests can
allocate the same stock concurrently) and only advances in-memory state after the persistence
commit succeeds.

## 7. Decision-making logic (Triage)

```
score = min(100, type (≤30) + population (≤25, log scale) + urgency (≤25) + life-safety (≤15)
                 + vulnerable people (≤10) + scarcity (≤5))
```

| Factor | Points |
|---|---|
| Incident type | medical supply 30 · infrastructure 24 · flooding 22 · power 14 · food 14 · other 10 |
| Affected population | `round(25 × log10(1+pop) / log10(1+100 000))`, capped at 25 |
| Urgency (1–5) | 5 per level |
| Life-safety risk | none 0 · moderate 7 · severe 15 |
| Vulnerable people | +10 if people who cannot self-evacuate are affected (patients, elderly, young children, trapped casualties) |
| Resource scarcity | +5 if network-wide usable stock cannot cover one of the incident's requirements |

Levels: **Critical ≥ 75**, **High ≥ 55**, **Medium ≥ 35**, otherwise Low. **Life-safety floor:** an
incident with severe life-safety risk is never ranked below High, whatever its score, and its
explanation says so. Ordering ties break by report time, then id. All constants live in `apps/server/src/agents/config.ts`.

## 8. Resource allocation algorithm (Logistics)

1. Active incidents in priority order; within an incident, requirements by suitability (essential
   resources first, from the suitability matrix).
2. Outstanding need = required − already committed (existing allocations are kept, not recomputed).
3. Candidate depots must have **free stock** and a **feasible route**. Score:
   `0.6 × proximity (1 − ETA/120) + 0.4 × coverage (min(free, need)/need)`; ties by depot id.
4. Reserve `min(free, need)` through the Resource agent (which throws instead of over-allocating);
   repeat until covered or no candidate remains.
5. **Preemption**: if a *Critical* incident is still short, take units from active allocations of
   strictly lower-priority incidents (lowest priority first, then shortest ETA). Partial preemption
   leaves the donor a retained allocation. Preempted allocations stay in history with the reason.
6. Anything still uncovered is reported as unmet demand and raises alerts.

## 9. Dynamic simulation

Initial scenario (simulated): **Riverside General Hospital supply shortage → Critical (97)**,
**Lowland Colony flooding → High (68)**, **Lighthouse Ward power outage → Medium (50)**; three depots
(Central Medical, North Rescue, South Supply) with limited stock; a 9-junction, 12-road graph.

| Event | What happens |
|---|---|
| New critical emergency | Market overpass collapse is registered (Critical 86). Free personnel run out, so the swarm **preempts the 6 crew committed to the Medium power outage**; the High flood keeps its crew. |
| Road closure | Routes using the road are recalculated; ETAs before/after are recorded; detours raise disruption alerts; unreachable deliveries are released and re-planned. |
| Depot stock-out | Stock of that category at the depot drops to 0; dependent commitments are invalidated and re-planned from other depots; triage may raise scarcity scores. |
| Resource unavailable | Units marked out of service; if capacity < commitments, the lowest-priority allocations are released first. |
| Incident resolved | Reusable assets (ambulances, boats, generators, crews) return to stock; consumables are recorded as delivered; freed stock flows to unmet incidents (e.g. resolving the overpass collapse gives the power outage its 6 crew back). |

Also: report a custom incident (through the Intake Agent), re-run a full assessment, and reset.

## 10. Technology stack

* **TypeScript** everywhere, npm workspaces (`packages/shared`, `apps/server`, `apps/web`)
* **Server:** Node.js 22+, Express 5, Zod 4, Helmet, cors, express-rate-limit; optional
  Upstash Redis (REST, no SDK) or `@google-cloud/firestore` persistence
* **Web:** React 19, Vite, Tailwind CSS 4, Leaflet + OpenStreetMap tiles (no chart library)
* **Tests:** Vitest, Supertest, Testing Library (jsdom)
* **Deploy:** Vercel (static SPA on the CDN + one serverless function for `/api`, Upstash Redis
  for shared state); alternatively a single Docker image on Google Cloud Run

## 11. Architecture diagram

```mermaid
flowchart LR
  subgraph Browser["React command center (apps/web)"]
    UI[Overview · Incidents · Resources · Map · Agents · Logistics · Simulation · Timeline]
  end
  subgraph CloudRun["Express service (apps/server) — one container"]
    MW[Helmet · CORS · rate limits · JSON limit · operator auth · audit log]
    API[/api routes + Zod validation/]
    SVC[SwarmService<br/>serialised queue · atomic commit]
    subgraph Swarm["Swarm Coordinator"]
      I[1 Intake] --> R[3 Resource] --> T[2 Triage] --> RT[4 Route] --> M1[6 Monitoring: reassess] --> L[5 Logistics] --> M2[6 Monitoring: alerts] --> V[Verify + plan]
    end
    REPO[SwarmRepository]
  end
  DB[(In-memory, Upstash Redis<br/>or Firestore adapter)]
  UI -- fetch /api --> MW --> API --> SVC --> Swarm
  SVC --> REPO --> DB
  CloudRun -- static SPA --> Browser
```

More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 12. Installation

Prerequisites: Node.js **22+** and npm 10+.

```bash
git clone https://github.com/Manohar994/sentinel-emergency-swarm.git
cd sentinel-emergency-swarm
npm ci
```

## 13. Environment configuration

Copy `.env.example` to `.env` for local overrides (optional — defaults need no credentials).

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `PORT` | `3001` | HTTP port (Cloud Run injects `8080`; unused on Vercel) |
| `DB_ADAPTER` | `memory` (Vercel: `redis` when a store is connected) | `memory`, `redis` or `firestore` |
| `REDIS_REST_URL`, `REDIS_REST_TOKEN` | unset | Upstash REST endpoint and token. `KV_REST_API_URL`/`KV_REST_API_TOKEN` and `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` (injected by Vercel's Upstash integration) are accepted as-is |
| `REDIS_KEY_PREFIX` | `sentinel:` | Namespaces SENTINEL keys in a shared Redis database |
| `GCP_PROJECT_ID`, `FIRESTORE_DATABASE_ID`, `FIRESTORE_COLLECTION_PREFIX` | auto / `(default)` / `sentinel_` | Firestore settings (server-side only) |
| `ADMIN_API_TOKEN` | unset | ≥24-char bearer token required for all `POST` endpoints |
| `PUBLIC_DEMO_MODE` | `false` | Allow anyone to trigger *simulated* events (rate limited, audited) |
| `CORS_ORIGINS` | dev: `http://localhost:5173` | Extra allowed origins; production SPA is same-origin |
| `TRUST_PROXY` | `0` (Docker: `1`) | Proxy hops to trust for client IPs |
| `RATE_LIMIT_PER_MINUTE` / `MUTATION_RATE_LIMIT_PER_MINUTE` | `300` / `30` | Per-IP limits |

Production refuses to start unless `ADMIN_API_TOKEN` is set or `PUBLIC_DEMO_MODE=true`.

## 14. Local development

```bash
npm run dev
# web:    http://localhost:5173  (Vite, proxies /api → :3001)
# server: http://localhost:3001  (API)
```

## 15. Testing

```bash
npm run lint        # Biome: lint (incl. accessibility rules), formatting and import order
npm run format      # apply Biome formatting and import order
npm run typecheck   # strict TypeScript across shared, server, web
npm test            # 94 server tests + 17 web tests (6 Redis tests skip without redis-server)
```

Coverage highlights: every agent; coordinator sequence, data passing, rollback, conflict detection,
determinism and history; seeded random event sequences that assert no negative stock, no
over-allocation and consistent ledgers after every step; every API route with valid/invalid input,
status codes, auth (401/403), rate limiting (429), malformed JSON, oversized payloads, concurrent
requests, and persistence failure (503 with state unchanged); Firestore adapter against a fake
client; the Redis adapter and multi-instance consistency (stale instances, lost commit races)
against a real `redis-server` behind an Upstash-compatible test shim (skipped if Redis is not
installed); restart-reload from persistence; and UI rendering, loading/error states, simulation
controls, rejection display, accessible names for every control on every page, an axe-core accessibility scan of every page,
and translation completeness. Web tests use fixtures generated by the real engine
(`npm run fixtures`).

## 16. Build

```bash
npm run build                   # shared → web → server
NODE_ENV=production PUBLIC_DEMO_MODE=true PORT=8080 npm start
# open http://localhost:8080
```

## 17. Deployment

### 17a. Vercel (current public deployment)

`vercel.json` makes Vercel build the whole workspace (`npm ci`, `npm run build`), serve
`apps/web/dist` from its CDN, and rewrite every `/api/*` request to one Node function,
`api/index.mjs`, which builds the Express app once per instance. Security headers for static
files are set in `vercel.json`; the API keeps Helmet's headers.

1. Import the GitHub repository in Vercel. Leave **Root Directory** empty (repository root) and
   the framework preset as **Other**; `vercel.json` supplies the commands.
2. Optional but recommended: **Storage → Upstash (Redis) → free plan**, connect it to the
   project. Vercel injects `KV_REST_API_URL`/`KV_REST_API_TOKEN`; the function then uses
   `DB_ADAPTER=redis` automatically so every instance shares one state.
3. Redeploy and verify:

```bash
curl https://YOUR-PROJECT.vercel.app/api/health   # "databaseAdapter":"redis" once a store is connected
curl https://YOUR-PROJECT.vercel.app/api/ready
```

Defaults applied by `api/index.mjs` unless set in the project's Environment Variables:
`NODE_ENV=production`, `TRUST_PROXY=1`, `PUBLIC_DEMO_MODE=true` (only when no
`ADMIN_API_TOKEN` is set), `DB_ADAPTER=redis` with a connected store, else `memory`.
Without a store each function instance keeps its own in-memory demo state.

### 17b. Google Cloud Run (alternative)

The `Dockerfile` builds one image that serves the API and the SPA, runs as the unprivileged
`node` user, and listens on `$PORT`. Health: `GET /api/health` (liveness), `GET /api/ready`
(readiness: state loaded and database reachable).

```bash
# One-time setup (requires a GCP project with billing enabled)
gcloud auth login
gcloud config set project YOUR_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# Deploy from source (Cloud Build builds the Dockerfile)
gcloud run deploy sentinel \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --port 8080 \
  --cpu 1 --memory 512Mi \
  --min-instances 0 --max-instances 1 \
  --set-env-vars NODE_ENV=production,PUBLIC_DEMO_MODE=true,DB_ADAPTER=memory

# Verify
URL=$(gcloud run services describe sentinel --region asia-south1 --format 'value(status.url)')
curl -s "$URL/api/health"; curl -s "$URL/api/ready"
```

**Operator-token mode instead of public demo** (store the token in Secret Manager, never in git):

```bash
gcloud services enable secretmanager.googleapis.com
openssl rand -hex 32 | gcloud secrets create sentinel-admin-token --data-file=-
gcloud secrets add-iam-policy-binding sentinel-admin-token \
  --member "serviceAccount:$(gcloud projects describe YOUR_PROJECT_ID --format 'value(projectNumber)')-compute@developer.gserviceaccount.com" \
  --role roles/secretmanager.secretAccessor
gcloud run deploy sentinel --source . --region asia-south1 --allow-unauthenticated \
  --max-instances 1 --set-env-vars NODE_ENV=production \
  --set-secrets ADMIN_API_TOKEN=sentinel-admin-token:latest
```

**Firestore persistence (optional):**

```bash
gcloud services enable firestore.googleapis.com
gcloud firestore databases create --location=asia-south1
gcloud projects add-iam-policy-binding YOUR_PROJECT_ID \
  --member "serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" \
  --role roles/datastore.user
gcloud run services update sentinel --region asia-south1 \
  --update-env-vars DB_ADAPTER=firestore,GCP_PROJECT_ID=YOUR_PROJECT_ID
```

Credentials come from the Cloud Run service account (Application Default Credentials); no key
files are used or committed. `--max-instances 1` keeps a single authoritative coordinator (see
limitations).

## 18. Assumptions and limitations

* **Simulation only.** Positions, stock, roads and ETAs are scenario data; ETAs use straight-line
  distance × 1.25 over a 12-road graph at fixed simulated speeds. There is no live traffic, GPS or
  external data feed.
* **Concurrency across instances.** State changes are serialised inside one process. With
  Redis, commits carry an optimistic version check (atomic Lua script), so several serverless
  instances stay consistent: a stale instance reloads and recomputes (up to 3 attempts, then
  HTTP 409). Firestore commits do not enforce that check, so run one Cloud Run instance
  (`--max-instances 1`) with Firestore.
* **In-memory mode is ephemeral.** With `DB_ADAPTER=memory` the simulation resets to the initial
  scenario whenever the instance restarts (and on Vercel, each instance has its own copy) — acceptable for a public demo, documented in the UI
  header (`Store: process-memory`).
* **Firestore** writes each run as one atomic batch; the adapter is tested against a fake client
  in CI but has not been exercised against a live project from this repository.
* **Authorization** is a single shared operator token (or an explicit public-demo mode for
  simulated data). There are no per-user accounts or roles.
* Rate limiting is per instance and in memory (on Vercel, also per function instance).
* **Abuse limits:** at most 25 active and 100 total incidents per simulation; further reports are
  rejected with HTTP 409 until incidents are resolved or the simulation is reset.
* **Allocations are planning commitments.** There is no dispatch, en-route or arrival tracking, and
  no resupply/replenishment event; see [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).
* Preemption is a policy choice: only Critical incidents preempt, and only from strictly
  lower-priority incidents. Critical-vs-critical competition is reported as unmet demand rather
  than resolved automatically.
* Resolution assumes consumables were delivered and used; reusable assets return to their depot.

## 19. Simulated data disclosure

All scenario content is invented for demonstration: fictional hospital, colony, ward, overpass and
depot names; made-up population figures and inventory; a hand-built road graph whose junctions are
placed on an OpenStreetMap basemap only for visual context. Map tiles © OpenStreetMap
contributors. No real-world facility, road condition or emergency is represented.

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Layers, coordinator run lifecycle, persistence, API, security boundaries |
| [docs/EMERGENCY_MANAGEMENT_MODEL.md](docs/EMERGENCY_MANAGEMENT_MODEL.md) | Assumptions, classification, prioritisation, suitability, logistics, reassessment |
| [docs/TESTING.md](docs/TESTING.md) | Strategy, commands, categories, latest results, gaps |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat assumptions, auth, API security, public demo risks |
| [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) | Step-by-step demo with expected decisions |
| [docs/PITCH_DECK.md](docs/PITCH_DECK.md) · [docs/PITCHING_SCRIPT.md](docs/PITCHING_SCRIPT.md) | Slides and 3-minute script |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) | What is simulated, implemented, not implemented |

## Repository layout

```
packages/shared   Domain types, labels, Zod API schemas (shared by server and web)
apps/server       Express API, agents, coordinator, persistence, tests
apps/web          React command center, tests
docs/             Architecture notes
api/index.mjs     Vercel serverless entry (wraps the Express app)
vercel.json       Vercel build, rewrites and security headers
Dockerfile        Production image for Cloud Run
```
