# Assessment index

This page maps each of the 15 mandatory assessments to its implementation, verification command and
written evidence. Every item is implemented in this repository — nothing is a placeholder document.

| # | Assessment | Where the code lives | How to verify | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Frontend application | `apps/web` | `npm run build --workspace apps/web`, `npm run test:web` | [FRONTEND.md](FRONTEND.md) |
| 2 | Backend REST APIs | `apps/api/src/modules` | `npm run test:api` | [API.md](API.md) |
| 3 | Database design | `apps/api/db/migrations/001_init.sql` | `npm run migrate`, `tests/database.test.ts` | [DATABASE.md](DATABASE.md) |
| 4 | Role & location security | `lib/access.ts`, `auth.routes.ts`, `tests/security.test.ts` | `npm run test:api -- security` | [SECURITY.md](SECURITY.md) |
| 5 | Python route optimization | `services/routing` | `npm run test:py` | [ROUTING.md](ROUTING.md) |
| 6 | FastAPI tracking service | `services/tracking` | `npm run test:py` | [TRACKING.md](TRACKING.md) |
| 7 | Dispatch engine | `shipment.service.ts`, `tests/dispatch.test.ts` | `npm run test:api -- dispatch` | [DISPATCH.md](DISPATCH.md) |
| 8 | Integrations | `apps/api/src/integrations`, `webhooks` | `tests` + `/api/v1/integrations/status` | [INTEGRATIONS.md](INTEGRATIONS.md) |
| 9 | Docker stack | `docker-compose.yml`, `deploy/` | `docker compose config --quiet` | [DEPLOYMENT.md](DEPLOYMENT.md) |
| 10 | Git collaboration | commit graph, `.github/` | `git log --graph --oneline` | [GIT-WORKFLOW.md](GIT-WORKFLOW.md) |
| 11 | CI/CD | `.github/workflows/ci.yml` | push to GitHub, Actions tab | [DEPLOYMENT.md](DEPLOYMENT.md#cicd) |
| 12 | Tracking & dispatch testing | `apps/api/tests`, `services/*/tests` | `npm run test:api && npm run test:py` | [TESTING.md](TESTING.md) |
| 13 | API documentation | `docs/openapi.yaml`, `docs/postman` | open `/api/docs` | [API.md](API.md) |
| 14 | Deployment | `docker-compose.yml`, `deploy/Caddyfile` | `docker compose up -d --build` | [DEPLOYMENT.md](DEPLOYMENT.md) |
| 15 | Incident simulation | `tests/dispatch.test.ts`, `services/tracking/tests` | `npm run test:api -- dispatch` | [INCIDENT-RCA.md](INCIDENT-RCA.md) |

## One-command verification

```bash
npm run typecheck
npm run lint
npm run build
npm run test:api
npm run test:web
npm run test:py
docker compose config --quiet
```

## What is real vs sandbox

| Capability | Status |
| --- | --- |
| Shipment, dispatch, fleet, warehouse, auth, notifications | Fully implemented against PostgreSQL |
| GPS ingestion, projection, anomaly quarantine, ETA | Fully implemented in FastAPI |
| Route optimization | Fully implemented; heuristic, not a commercial solver |
| Maps / geocoding | Deterministic sandbox by default; configurable HTTP provider |
| Shipping labels | Deterministic sandbox by default; configurable HTTP provider |
| Email/SMS notification delivery | Sandbox by default; configurable HTTP provider + HMAC webhook |
| OTP proof verification | Sandbox stub (documented in code and UI) |
| Proof photo upload | URL-based; no object storage configured in the demo |
