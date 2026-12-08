# SENTINEL Security

> SENTINEL holds only simulated data. The controls below protect the integrity and availability of
> the shared demo; they are not a substitute for the identity, audit and resilience controls a real
> emergency system would need.

## Threat assumptions

* Anyone on the internet can reach the public deployment and call the API directly.
* No real personal or operational data is stored, so the main risks are **tampering with the
  shared simulation**, **making it unavailable** (flooding it with requests or incidents),
  **injecting content** into the UI, and **leaking deployment secrets** (Redis token, operator
  token).
* The hosting platform (Vercel, or Cloud Run) and Upstash are trusted to keep environment
  variables secret and to terminate TLS.

## Permissions: demo versus operator

| Mode | When | Reads | State-changing actions |
|---|---|---|---|
| `token` | `ADMIN_API_TOKEN` is set | anyone | only with `Authorization: Bearer <token>`; 401 without, 403 with a wrong token |
| `open-demo` | `PUBLIC_DEMO_MODE=true` and no token | anyone | anyone, as actor `public-demo`, under the limits below |
| `open-development` | local development only | anyone | anyone, as actor `local-developer` |

Production refuses to start with neither a token nor an explicit `PUBLIC_DEMO_MODE=true`, so a
deployment cannot become open by accident. The Vercel entry point turns public demo mode on only
when no operator token is configured. The current mode is returned by `/api/state`
(`system.authMode`); the Simulation page shows the token field in `token` mode and a public-demo
notice in `open-demo` mode.

The operator token is typed into the Simulation page and kept in `sessionStorage` for that tab.
It is never in the bundle, the URL or the logs, and it is compared in constant time.

## API security

* Request bodies: JSON only, 32 kB limit (413 above), malformed JSON → 400.
* Zod schemas validate every body and query; request bodies reject unknown fields; text fields
  reject control characters; numbers are range-checked.
* Agent-level rules (location inside the simulated area, suitable resources, duplicates, incident
  limits) return 422 or 409 and are recorded as failed runs without changing state.
* Errors are JSON with a code and safe message; stack traces and upstream response bodies are
  never returned.
* Security headers: a strict CSP (`script-src 'self'`, images only from self, data URLs and
  OpenStreetMap tiles, `frame-ancestors 'none'`), `nosniff`, `strict-origin-when-cross-origin`
  referrer policy and `x-powered-by` disabled. Helmet sets them (plus HSTS) on every server
  response; `vercel.json` repeats the CSP and related headers for static files served by Vercel,
  but does not set HSTS itself.
* CORS is an explicit allow-list (`CORS_ORIGINS`); the deployed UI is same-origin.

## Abuse protection for the public demo

* Rate limits per client IP: 300 API requests per minute, 30 state-changing requests per minute
  (both configurable). Health probes are exempt.
* At most **25 active and 100 total incidents** per simulation; beyond that, reports get 409 until
  incidents are resolved or the simulation is reset. This bounds the work every run does.
* The run history kept in state is capped at 200 events.
* Every state change runs through one serialised queue and an atomic commit, so concurrent
  requests cannot corrupt inventory. With Redis, commits carry a version check, so several
  serverless instances cannot overwrite each other.

## Secret handling

* Secrets come only from environment variables (`ADMIN_API_TOKEN`,
  `UPSTASH_REDIS_REST_TOKEN` / `KV_REST_API_TOKEN`, Firestore credentials through the platform).
* `.env*` files (except `.env.example`), service-account keys, `.vercel/` and build output are
  git-ignored; `.env.example` contains names only.
* Configuration errors name the variable but never echo its value.
* The Redis adapter does not include Upstash response bodies in errors.

## Logging and audit

Each state-changing request writes one JSON audit line: action, actor role (`operator`,
`public-demo`, `local-developer`, `anonymous`), outcome and run id. Tokens, request bodies and IP
addresses are not logged. Every decision is also kept in the run history with before/after values
and reasons.

## Public demo risks (accepted for a simulation)

* In `open-demo` mode anyone can change or reset the shared simulation. Visitors can see each
  other's changes. To restrict it, set `ADMIN_API_TOKEN` in the deployment.
* Rate limits are held in memory per instance. On Vercel each function instance counts
  separately, so the effective limit is higher than configured.
* With the in-memory store on Vercel, each instance has its own copy of the state and it resets
  on cold start. Connect Upstash Redis for one shared, persistent state.

## Known security limitations

* One shared operator token; no user accounts, roles, token rotation or expiry.
* No per-user audit identity: audit lines record a role, not a person.
* `style-src 'unsafe-inline'` is required by Leaflet's inline positioning.
* No WAF or bot protection beyond rate limiting.
* `npm audit` reported 0 known vulnerabilities on 8 December 2026; this changes over time.
