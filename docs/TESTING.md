# Testing

## Summary

| Suite | Tool | Tests | Status |
| --- | --- | --- | --- |
| API integration | Jest + Supertest | 69 | passing |
| Web unit/component | Vitest + Testing Library | 13 | passing |
| Web e2e | Playwright (Chromium) | 4 | passing |
| Tracking service | pytest + HTTPX | 12 | passing |
| Routing service | pytest | 8 | passing |
| Static checks | tsc + ESLint + Next build | — | passing |

The API suite runs against an isolated `routesphere_test` database that is created and migrated by
`tests/globalSetup.ts`. It never touches the primary database.

## Commands

```bash
npm run typecheck
npm run lint
npm run build

npm run test:api        # 69 Jest tests, runInBand
npm run test:web        # 13 Vitest tests
npm run test:py         # 20 pytest tests
npm run build --workspace apps/web
npm run e2e --workspace apps/web
```

Local Postgres/Redis for the API tests:

```bash
docker compose up -d postgres redis
# defaults: localhost:55435 and localhost:6380
```

`TEST_DATABASE_URL` overrides the test database. Use a dedicated instance in CI.

## API coverage map

| File | Focus |
| --- | --- |
| `auth.test.ts` | login, generic errors, rotation, reuse detection, logout, disabled accounts, role-gated registration |
| `shipments.test.ts` | creation, validation, scoping, filters, optimistic locking, assignment, capacity/licence/insurance, driver flow, proof, cancellation, labels, tracking privacy, analytics |
| `security.test.ts` | cross-tenant access, fleet/warehouse/notification restrictions, public field leakage, unauthenticated access |
| `dispatch.test.ts` | concurrent assignment races, idempotent replay, delay sweep idempotency, notification retry |
| `database.test.ts` | duplicate event ids, coordinate checks, state trigger, active-resource constraints, FK errors, monotonic projection, transactional rollback, required indexes |
| `fleet.test.ts` | vehicle/driver CRUD, maintenance lifecycle, insurance expiry, overview |
| `warehouses.test.ts` | role-gated list, creation, workload overview, 404 |
| `routes.test.ts` | optimization persistence, assignment prerequisite, provider 503, infeasible capacity, incomplete provider payload, authorization |
| `health.test.ts` | liveness, readiness, metrics, 404 envelope, malformed JSON, OpenAPI document |

Notable assertions:

- **Concurrency:** two `Promise.all` assignments; exactly one succeeds and the loser gets a 409.
- **Monotonic projection:** inserting an older event never changes `vehicle_positions`.
- **State machine:** direct SQL transition to `delivered` without proof is rejected by the trigger.
- **Idempotency:** the same key replays the same body; a different payload gets 409.
- **Privacy:** the public tracking response has no phone, street address, customer or driver fields.

## Python coverage map

Tracking (`services/tracking/tests/test_tracking.py`):

- valid ingest, duplicate idempotency, out-of-order history/projection split;
- coordinate and future-time rejection;
- implausible speed and impossible-jump quarantine;
- API-key auth, unknown vehicle 404;
- ETA from the latest position, fleet report contents, readiness.

Routing (`services/routing/tests/test_routing.py`):

- ordering/scheduling, capacity unassignment, `maxStops`;
- invalid coordinates, duplicate ids, API-key auth;
- wait/late window reporting;
- 50-stop benchmark under budget.

## Web coverage map

| File | Focus |
| --- | --- |
| `lib/format.test.ts` | title case, distance, duration, currency, percent, invalid dates, relative time, class names |
| `components/StatusBadge.test.tsx` | label, tone mapping, empty fallback |
| `components/PublicTrackingView.test.tsx` | successful lookup, privacy-safe error, timeline rendering |
| `app/login/page.test.tsx` | demo account fill, login call, role redirect |
| `e2e/smoke.spec.ts` | login page, auth guard redirect, tracking form, unknown reference error |

## Benchmarks

Tracking (300 events, seeded database, single process):

```
total       0.981 s
throughput  ~306 events/s
p50         3.07 ms
p95         4.71 ms
p99         5.40 ms
```

Routing (50 synthetic stops):

```
< 2 s wall clock
```

Run them:

```bash
cd services/tracking && ..\..\.venv\Scripts\python.exe -m benchmarks.bench_ingest
cd services/routing  && ..\..\.venv\Scripts\python.exe -m benchmarks.bench_optimize
```

## Incident drill

```bash
node scripts/incident-drill.mjs
```

Replays a newer fix, a 45-minute-late fix, a duplicate id and an impossible jump inside a rolled-back
transaction. Expected output:

```
late fix rewound projection        no (correct)
duplicate accepted                 no (correct)
anomaly moved projection           no (correct)
matches newest trusted fix         yes
Transaction rolled back — no demo data was changed.
```

## Known gaps

- No coverage threshold is enforced yet; the suites are behavioural rather than line-coverage driven.
- Playwright covers smoke paths, not every role/flow.
- The GPS benchmark is single-process and not a substitute for a device-scale load test.
- Provider integrations are tested through their sandbox paths; contract tests against real providers
  are out of scope for the demo.
