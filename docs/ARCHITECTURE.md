# SENTINEL Architecture

## 1. Architectural Style: Modular Monolith

SENTINEL is implemented as a **modular monolith** managed through npm workspaces (`packages/shared`, `apps/server`, `apps/web`).

- **Single runtime service:** In production (targeting **Google Cloud Run**), a single Node.js + Express process (`@sentinel/server`) serves both the `/api/*` HTTP endpoints and the compiled frontend static assets (`apps/web/dist`).
- **Local development:** Vite (`@sentinel/web`) serves the frontend with HMR on port `5173` and proxies `/api` requests to the Express server on port `3001`.
- **No microservices:** All domain modules, orchestrator coordination, API routing, and persistence adapters live inside one deployable backend service with clear internal module boundaries.
- **No paid APIs or LLM dependencies:** Swarm coordination and decision logic are designed to be deterministic, explainable, and locally testable without external LLM API keys.

## 2. Separation of Concerns

| Layer | Location | Responsibility |
| --- | --- | --- |
| Shared Contracts | `packages/shared/src` | Zod schemas and TypeScript types shared by client and server (`@sentinel/shared`). |
| Frontend UI | `apps/web/src` | React SPA, Tailwind styling, Leaflet/OpenStreetMap maps, and Recharts visualizations (future). Never stores secrets or DB credentials. |
| API Layer | `apps/server/src/api` | Express routers, input/output validation, and HTTP status mapping. |
| Server Config | `apps/server/src/config` | Zod-validated environment configuration (`PORT`, `NODE_ENV`, `DB_ADAPTER`, planned GCP settings). |
| Agent Logic | `apps/server/src/agents` | Deterministic swarm agents and central orchestrator contracts. Isolated from Express HTTP and DB transport details so agents are independently unit-testable. |
| Infrastructure | `apps/server/src/infrastructure` | Server-only external integrations and persistence adapters implementing `DatabaseAdapter`. |

## 3. Workspace Dependency Resolution & Build Ordering

`@sentinel/shared` is declared as a standard workspace dependency in both `apps/server/package.json` and `apps/web/package.json` and resolved via npm workspace symlinks (`node_modules/@sentinel/shared`) and explicit `package.json` `"exports"` (`./dist/index.js` and `./dist/index.d.ts`).

Required build order:
1. `@sentinel/shared` (`packages/shared`) emits ESM JavaScript and `.d.ts` declarations to `packages/shared/dist`.
2. `@sentinel/web` (`apps/web`) typechecks and bundles the React SPA into `apps/web/dist`.
3. `@sentinel/server` (`apps/server`) typechecks and compiles the Express server into `apps/server/dist`.

## 4. Database Adapter Boundary & Planned Firestore Integration

Persistence is abstracted behind `DatabaseAdapter` in `apps/server/src/infrastructure/db/adapter.ts`.

### Current Implementation
- **`InMemoryDatabaseAdapter`** (`apps/server/src/infrastructure/db/inMemoryAdapter.ts`): Active for local development and automated tests (`DB_ADAPTER=memory`). Stores state in process memory with zero external dependencies.

### Planned Production Integration (Reserved)
- **Reserved path:** `apps/server/src/infrastructure/db/firestoreAdapter.ts` (not yet implemented; `firebase-admin` not yet installed).
- **Planned design:**
  1. Install `firebase-admin` strictly inside `apps/server` (never in `packages/shared` or `apps/web`).
  2. Initialize Firebase Admin SDK on the server using Application Default Credentials (Cloud Run service account) or `GOOGLE_APPLICATION_CREDENTIALS` in controlled environments.
  3. Implement `DatabaseAdapter` against Cloud Firestore collections and inject it via `createDatabaseAdapter()` when `DB_ADAPTER=firestore`.
  4. Keep all credentials, project IDs, and Firestore access exclusively server-side.

## 5. Agent & Orchestrator Boundary (Planned)

`apps/server/src/agents/` defines the boundary for future deterministic swarm agents and the central orchestrator (`apps/server/src/agents/orchestrator/types.ts`). Agents will receive immutable state snapshots, emit deterministic, explainable decisions/events, and remain decoupled from Express and Firestore so they can be tested purely in isolation.
