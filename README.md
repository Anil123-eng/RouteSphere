# RouteSphere

RouteSphere is a full-stack logistics control tower: shipment intake, driver and vehicle dispatch,
capacity- and time-window-aware route optimization, real-time GPS tracking, proof of delivery,
customer notifications and operational analytics.

It was built against a 15-part assessment brief and every assessment has a working implementation,
automated tests and written evidence in [`docs/`](docs/).

> **Demo data and integrations:** maps/geocoding, shipping labels, notification delivery and OTP
> proof verification use deterministic **sandbox** implementations by default. They are labelled as
> sandbox in the UI and API responses. Setting a provider URL in `.env` switches to a real HTTP call
> with timeout, retry and error handling.

---

## Contents

- [Architecture](#architecture)
- [Feature coverage](#feature-coverage)
- [Quick start](#quick-start)
- [Demo accounts](#demo-accounts)
- [The hard part: trustworthy GPS](#the-hard-part-trustworthy-gps)
- [Testing](#testing)
- [Docker](#docker)
- [Deployment](#deployment)
- [Security model](#security-model)
- [API documentation](#api-documentation)
- [Assessment evidence](#assessment-evidence)
- [Repository layout](#repository-layout)

---

## Architecture

```
                        ┌─────────────────────────────┐
   browser ───────────▶ │ Caddy (TLS, gzip, headers)  │
                        └──────┬──────────┬───────────┘
                               │          │
                     /api/*    │          │  /tracking/*  /routing/*
                               ▼          ▼
                    ┌──────────────┐  ┌──────────────────────────┐
                    │ Express API  │  │ FastAPI services         │
                    │ TypeScript   │  │ tracking · routing       │
                    │ JWT + RBAC   │  │ Python 3.12              │
                    └───┬───────┬──┘  └───────────┬──────────────┘
                        │       │                 │
                        │       └─── BullMQ ──────┘
                        ▼                 ▼
                 ┌────────────┐    ┌────────────┐
                 │ PostgreSQL │    │   Redis    │
                 │ system of  │    │ queues,    │
                 │ record     │    │ rate limit │
                 └────────────┘    └────────────┘
                        ▲
                        │
                 ┌──────┴───────┐
                 │ Next.js web  │  App Router · React 19 · Tailwind
                 └──────────────┘
```

| Layer | Technology | Location |
| --- | --- | --- |
| Web app | Next.js 15 App Router, React 19, TypeScript, Tailwind | `apps/web` |
| Business API | Express 4, TypeScript, Kysely, Zod, Pino | `apps/api` |
| Worker | BullMQ workers for notifications, delay sweeps, outbox | `apps/api/src/worker.ts` |
| Database | PostgreSQL 16, SQL migrations, triggers, partial indexes | `apps/api/db/migrations` |
| Cache / queue | Redis 7, BullMQ, express-rate-limit store | infrastructure |
| Tracking service | FastAPI, asyncpg, event projection and ETA | `services/tracking` |
| Routing service | FastAPI, nearest-neighbour + bounded 2-opt | `services/routing` |
| Edge | Caddy 2, single origin, security headers | `deploy/Caddyfile` |
| CI | GitHub Actions: API, web, e2e, Python, Docker | `.github/workflows/ci.yml` |

**Why two runtimes?** Route optimization and GPS event processing are CPU/IO-shaped problems with
mature Python tooling. Keeping them as independently deployable FastAPI services also demonstrates a
real service boundary: the Express API owns transactional business state, the Python services own
optimization and position projection, and they communicate over authenticated HTTP with explicit
timeouts.

---

## Feature coverage

| Area | What is implemented |
| --- | --- |
| Shipments | Create, list/filter/search, detail, update with optimistic `version`, cancel, status machine, proof of delivery, labels, analytics |
| Dispatch | Assign driver + vehicle in one transaction, one active shipment per driver/vehicle, capacity checks, warehouse scoping |
| Fleet | Vehicles, drivers, maintenance scheduling/completion, fleet overview, driver status |
| Warehouses | CRUD, per-warehouse operational overview, inbound/outbound workload |
| Route optimization | Capacity + time-window validation, nearest-neighbour construction, bounded 2-opt, ETA per stop, persisted route plan |
| Tracking | GPS ingestion with duplicate/out-of-order/anomaly handling, latest trusted position, ETA, fleet report, raw history |
| Notifications | Transactional outbox, BullMQ retries with backoff, dedupe keys, dead-letter queue, manual retry, delivery stats |
| Integrations | Sandbox/real geocoding, labels, notification provider, HMAC-verified idempotent webhooks |
| Security | JWT access + rotating refresh tokens with reuse detection, RBAC, resource-level and location scoping, rate limits, Helmet, CORS allow-list |
| Ops | Health/readiness, Prometheus metrics, structured logs with request IDs, graceful shutdown, backup script, runbook, incident RCA |
| Quality | 69 API tests, 13 web unit tests, 4 Playwright smoke tests, 20 Python tests, benchmarks, CI |

---

## Quick start

### Option A — Docker (recommended)

```bash
cp .env.example .env          # edit secrets for anything beyond a demo
docker compose up -d --build  # postgres, redis, api, worker, web, tracking, routing, caddy
docker compose run --rm migrate
docker compose exec api node dist/db/seed.js   # optional demo data
```

Open <http://localhost:8080>. The API is proxied at `/api`, so the web app and API share an origin.

### Option B — local processes

Prerequisites: Node.js ≥ 20, Python 3.12, Docker (for Postgres/Redis) or your own servers.

```bash
cp .env.example .env
npm install

docker compose up -d postgres redis   # exposed on 55435 / 6380 by default
npm run migrate
npm run seed

# terminal 1 — API on http://localhost:4000
npm run dev:api

# terminal 2 — web on http://localhost:3000
npm run dev:web

# terminal 3 — Python services
cd services/tracking && uvicorn app.main:app --reload --port 8001
cd services/routing  && uvicorn app.main:app --reload --port 8002

# terminal 4 — queue worker
npm run worker --workspace apps/api
```

If port 4000 is already taken, set `API_PORT=4100`, `API_PUBLIC_URL=http://localhost:4100` and
`NEXT_PUBLIC_API_URL=http://localhost:4100/api/v1` in `.env` before starting.

---

## Demo accounts

All seeded accounts use password `Password123!`.

| Role | Email | Landing page |
| --- | --- | --- |
| Fleet admin | `admin@routesphere.test` | `/dashboard` |
| Dispatcher | `dispatcher@routesphere.test` | `/dashboard` |
| Driver | `driver@routesphere.test` | `/driver` |
| Warehouse operator | `warehouse@routesphere.test` | `/warehouse` |
| Customer | `customer@routesphere.test` | `/shipments` |

Public tracking demo: reference `RS-2026-100003` with recipient phone last four `3333`.

---

## The hard part: trustworthy GPS

GPS feeds are unreliable: events arrive late, out of order, duplicated, or physically impossible.
RouteSphere keeps **history** and **truth** separate:

1. **Append-only history.** Every accepted event is stored in `tracking_events` with a unique
   `event_id`. Replays are idempotent (`ON CONFLICT DO NOTHING`), so duplicates cannot inflate history.
2. **Monotonic projection.** `vehicle_positions` holds the latest *trusted* fix. An event updates the
   projection only when its `recorded_at` is newer than the current fix **and** the event is not
   anomalous. Late events are stored but never rewind the live position.
3. **Anomaly quarantine.** Events failing validation — future skew beyond the allowed clock window,
   impossible coordinates, accuracy worse than 2 km, reported speed above 200 km/h, or implied speed
   between consecutive fixes above 250 km/h — are persisted with `is_anomaly = true` and a reason,
   and excluded from the projection and ETA.
4. **Status is event-driven, not position-driven.** A late fix cannot move a delivered shipment back
   to in-transit; shipment status changes only through the validated state machine.
5. **Observable staleness.** The fleet report counts vehicles with no trusted fix in 10 minutes so the
   UI can show *unknown*, not a stale guess.

The full design, invariants and test matrix are in [`docs/TRACKING.md`](docs/TRACKING.md).

---

## Testing

```bash
# API — Jest + Supertest against an isolated routesphere_test database
npm run test:api

# Web — Vitest + React Testing Library
npm run test:web

# Python services — pytest
npm run test:py

# Web end-to-end — Playwright (builds first, serves on :3100)
npm run build --workspace apps/web
npm run e2e --workspace apps/web

# Static checks
npm run typecheck
npm run lint
```

Current results are recorded in [`docs/TESTING.md`](docs/TESTING.md), including benchmark numbers
for 300 GPS events and a 50-stop optimization.

The API test suite creates and migrates `routesphere_test` automatically. Set `TEST_DATABASE_URL` to
point at a different test database; it must never be the primary database.

---

## Docker

| Service | Container | Internal port | Host port |
| --- | --- | --- | --- |
| Caddy | `routesphere-caddy` | 80/443 | 8080/8443 |
| Web | `routesphere-web` | 3000 | — |
| API | `routesphere-api` | 4000 | — |
| Worker | `routesphere-worker` | — | — |
| Tracking | `routesphere-tracking` | 8001 | — |
| Routing | `routesphere-routing` | 8002 | — |
| PostgreSQL | `routesphere-postgres` | 5432 | 55435 |
| Redis | `routesphere-redis` | 6379 | 6380 |

Health checks gate startup: the API waits for Postgres and Redis; the worker waits for the API; Caddy
waits for all upstreams. `docker compose config --quiet` validates the stack in CI.

Backups:

```bash
./deploy/backup.sh ./backups     # pg_dump | gzip, keeps 14 daily files
```

---

## Deployment

The stack is deployment-ready for a single VM or any Docker host. [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
covers:

- environment and secret management, with rotation guidance;
- TLS termination and domain setup in Caddy;
- migration and rollback procedure;
- health checks, metrics scraping and log shipping;
- backup/restore rehearsal;
- zero-downtime release order (migrate → API → worker → web);
- what to change before production (managed Postgres, external Redis, object storage for proof files,
  real map/label/notification providers).

---

## Security model

- **Authentication:** short-lived JWT access tokens (15 min) and rotating refresh tokens stored as
  SHA-256 hashes. Refresh-token reuse revokes the whole token family and forces re-login.
- **Authorization:** role checks at the route layer plus resource checks in the service layer.
  Customers see only their shipments; drivers only their assignments; warehouse operators only
  shipments originating at their warehouse. Raw GPS history is limited to dispatchers, fleet admins
  and the assigned driver.
- **Location privacy:** public tracking requires the reference **and** the last four digits of the
  recipient phone, returns masked names and never exposes full contact details.
- **Input safety:** every body, query and param is parsed by Zod; SQL is parameterised through
  Kysely; the JSON body limit is 1 MB.
- **Abuse controls:** login (10/min), public tracking (30/min) and general API (600/min) rate limits;
  `Idempotency-Key` support on assignment, proof and label creation.
- **Webhooks:** HMAC-SHA256 over the raw body with constant-time comparison, plus an idempotent event table.
- **Headers:** Helmet on the API, explicit security headers in Next.js and Caddy, `x-request-id`
  propagated for tracing.

Details and the role matrix: [`docs/SECURITY.md`](docs/SECURITY.md).

---

## API documentation

- Interactive Swagger UI: `/api/docs`
- Raw OpenAPI 3.0.3: [`docs/openapi.yaml`](docs/openapi.yaml) (served at `/api/openapi.yaml`)
- Postman collection: [`docs/postman/RouteSphere.postman_collection.json`](docs/postman/RouteSphere.postman_collection.json)

The Postman collection logs in, saves tokens and IDs into collection variables, and includes
idempotency headers on the unsafe operations.

---

## Assessment evidence

| # | Assessment | Implementation | Evidence |
| --- | --- | --- | --- |
| 1 | Frontend application | Next.js App Router, role-aware UI, responsive Tailwind design | [`docs/FRONTEND.md`](docs/FRONTEND.md) |
| 2 | Backend REST APIs | Express + Zod + Kysely, consistent envelopes | [`docs/API.md`](docs/API.md) |
| 3 | Database design | Normalised schema, constraints, triggers, indexes, migrations | [`docs/DATABASE.md`](docs/DATABASE.md) |
| 4 | Role & location security | JWT/RBAC, resource scoping, public-tracking privacy | [`docs/SECURITY.md`](docs/SECURITY.md) |
| 5 | Python route optimization | FastAPI solver with capacity + windows + 2-opt | [`docs/ROUTING.md`](docs/ROUTING.md) |
| 6 | FastAPI tracking service | GPS ingest, projection, ETA, fleet report | [`docs/TRACKING.md`](docs/TRACKING.md) |
| 7 | Dispatch engine | Transactional assignment, capacity, concurrency guards | [`docs/DISPATCH.md`](docs/DISPATCH.md) |
| 8 | Integrations | Sandbox/real providers, webhooks, HMAC, idempotency | [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) |
| 9 | Docker stack | 8-service Compose stack, health checks, Caddy, backup | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| 10 | Git collaboration | Feature branches, conventional commits, PR-style merges | [`docs/GIT-WORKFLOW.md`](docs/GIT-WORKFLOW.md) |
| 11 | CI/CD | GitHub Actions: API, web, e2e, Python, Docker | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |
| 12 | Tracking & dispatch tests | Unit, integration and concurrency tests | [`docs/TESTING.md`](docs/TESTING.md) |
| 13 | API documentation | OpenAPI 3.0.3 + Swagger UI + Postman | [`docs/API.md`](docs/API.md) |
| 14 | Deployment | Compose deployment, TLS, migrations, rollback, backups | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| 15 | Incident simulation | Delayed detection RCA, runbook, prevention | [`docs/INCIDENT-RCA.md`](docs/INCIDENT-RCA.md) |

A one-page index with the exact commands and artefacts for each item is in
[`docs/ASSESSMENTS.md`](docs/ASSESSMENTS.md).

---

## Repository layout

```
apps/
  api/                 Express API, worker, migrations, seed, Jest tests
    db/migrations/     SQL schema and indexes
    src/modules/       auth, shipments, fleet, warehouses, routes,
                       tracking, integrations, notifications, webhooks
    tests/             Supertest integration suite
  web/                 Next.js app, components, unit tests, Playwright e2e
services/
  tracking/            FastAPI GPS ingestion + projection + ETA
  routing/             FastAPI route optimizer
deploy/                Caddyfile, backup script
docs/                  Assessment evidence, OpenAPI, Postman collection
.github/workflows/     CI pipeline
docker-compose.yml     Full eight-service stack
```

---

## License

MIT — see [`LICENSE`](LICENSE).
