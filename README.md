# SENTINEL — Autonomous Emergency Response & Supply Chain Logistics Swarm

Initial project skeleton for **SENTINEL**, structured as a TypeScript modular monolith using npm workspaces.

## Repository Layout

- `packages/shared` (`@sentinel/shared`): Shared TypeScript types, Zod validation schemas, and API contracts.
- `apps/server` (`@sentinel/server`): Node.js + Express + TypeScript backend monolith (HTTP API, production static asset serving, agent/orchestrator boundaries, and persistence adapters).
- `apps/web` (`@sentinel/web`): React + Vite + TypeScript + Tailwind CSS frontend application shell.
- `docs/ARCHITECTURE.md`: Architecture overview, database adapter boundary, and deployment design.

## Prerequisites

- Node.js (v20+ recommended; verified on v24.18.0)
- npm (verified on v11.6.2)

## Environment Setup

Copy `.env.example` to `.env` if you need custom local settings. By default, the server runs with `DB_ADAPTER=memory` and requires **no** external API keys, LLM keys, or cloud credentials.

```bash
cp .env.example .env
```

## Workspace Scripts (Root)

All root scripts build `@sentinel/shared` first so `@sentinel/server` and `@sentinel/web` resolve compiled workspace types and runtime exports without fragile path assumptions.

- `npm run dev` — Builds `@sentinel/shared`, then starts `@sentinel/shared` in watch mode alongside `@sentinel/server` (`http://localhost:3001`) and `@sentinel/web` (`http://localhost:5173`, proxying `/api` to the Express server).
- `npm run build` — Builds workspaces in dependency order: `@sentinel/shared` -> `@sentinel/web` -> `@sentinel/server`.
- `npm run typecheck` — Builds `@sentinel/shared` and runs strict TypeScript checks across `@sentinel/server` and `@sentinel/web`.
- `npm test` — Builds `@sentinel/shared` and executes Vitest test suites in `@sentinel/server` and `@sentinel/web`.
- `npm start` — Starts the compiled production Express server (`apps/server/dist/index.js`), which serves both `/api/*` and the built frontend bundle (`apps/web/dist`).

## Initial Scope Status

This repository currently contains only the project skeleton:
- Health-check endpoint (`GET /api/health`) and integration test
- Minimal React shell verifying connectivity to `/api/health` and frontend test setup
- `DatabaseAdapter` interface and `InMemoryDatabaseAdapter` for local development (Firestore adapter location reserved and documented)
- Agent and orchestrator module boundaries (no simulated agents implemented yet)
