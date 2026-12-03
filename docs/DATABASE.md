# Database

PostgreSQL 16 is the system of record. The schema is versioned SQL, applied by a migration runner
that stores a SHA-256 checksum per file and refuses to run if an applied migration was edited.

```
apps/api/db/migrations/001_init.sql   schema, constraints, indexes, triggers
apps/api/src/db/migrate.ts            checksum-verified runner
apps/api/src/db/seed.ts               deterministic demo data
```

## Entity map

```
users ──1:1── drivers ──┐
  │                     ├── shipments ──1:N── shipment_stops
  │                     │        │
  │                     │        ├──1:N── route_plans ──1:N── route_stops
  │                     │        ├──1:N── shipment_status_history
  │                     │        ├──1:1── delivery_proofs
  │                     │        ├──1:1── shipping_labels
  │                     │        └──1:N── tracking_events
  │                     │
  └──1:N── refresh_tokens│
                         │
warehouses ──1:N── vehicles ──1:N── maintenance_records
     │                │
     └──1:N── users   └──1:1── vehicle_positions (latest trusted fix)

notifications · webhook_events · idempotency_keys · job_failures
```

## Tables

| Table | Purpose | Key constraints |
| --- | --- | --- |
| `users` | Staff and customers | case-insensitive unique email; role enum; `warehouse_id` for operators |
| `refresh_tokens` | Hashed rotating refresh tokens | `family_id`, `revoked_at`, `replaced_by`; family index |
| `warehouses` | Depots | unique code |
| `vehicles` | Fleet | capacity > 0; status enum; insurance date |
| `drivers` | Driver profile linked to a user | one profile per user; licence expiry; status |
| `shipments` | Consignments | status enum; weight/volume > 0; coordinate ranges; `version` |
| `shipment_stops` | Pickup/delivery stop windows | sequence unique per shipment |
| `shipping_labels` | Generated labels | one active label per shipment |
| `route_plans` | Optimizer output header | totals, algorithm, feasibility |
| `route_stops` | Ordered plan lines | sequence unique per plan |
| `tracking_events` | Immutable GPS history | unique `event_id`; anomaly flag + reason |
| `vehicle_positions` | Latest trusted projection | one row per vehicle |
| `shipment_status_history` | Audit trail | from/to status, actor, reason |
| `delivery_proofs` | Proof of delivery | one per shipment; type + payload |
| `maintenance_records` | Service history | status enum; vehicle index |
| `notifications` | Transactional outbox | status, attempts, dedupe key, next attempt |
| `webhook_events` | Inbound webhook idempotency | unique provider + event id |
| `idempotency_keys` | HTTP idempotency | unique (user, key); request hash + stored response |
| `job_failures` | Dead-letter visibility | queue, job, payload, error, status |

## Integrity rules enforced in the database

These are deliberately in SQL, not only in application code, so a bug or a manual script cannot
bypass them:

1. **One active shipment per driver** — partial unique index on `assigned_driver_id` where status is
   `assigned` or `in_transit`.
2. **One active shipment per vehicle** — same pattern on `assigned_vehicle_id`.
3. **Active shipments need both resources** — check constraint ties status to non-null driver and
   vehicle.
4. **State machine trigger** — `shipments_transition_trg` rejects illegal status transitions even if
   a caller writes SQL directly.
5. **Coordinates** — latitude between -90 and 90, longitude between -180 and 180.
6. **GPS idempotency** — `tracking_events.event_id` is unique.
7. **One projection per vehicle** — `vehicle_positions.vehicle_id` is the primary key.
8. **One proof and one active label per shipment** — unique indexes.
9. **Referential integrity** — foreign keys on every relationship, with deliberate `ON DELETE`
   behaviour (restrict for business records, cascade for child lines).

## Concurrency

- Assignment runs in a transaction, locks the shipment and the candidate driver/vehicle rows
  (`SELECT … FOR UPDATE`), re-checks availability, then writes.
- Shipment edits use `version` (`UPDATE … WHERE id = ? AND version = ?`); a zero-row update becomes
  `409 CONFLICT`.
- Serialization/deadlock errors (`40001`, `40P01`) are mapped to a retryable `409 CONCURRENT_UPDATE`.
- The test suite runs two assignments concurrently and asserts exactly one succeeds.

## Indexes

Indexes exist for the access paths the application actually uses:

- dispatch: `shipments(status, promised_at)`, driver/vehicle partial uniques;
- customer history: `shipments(customer_id, created_at DESC)`;
- warehouse workload: `shipments(origin_warehouse_id, created_at DESC)`;
- delay sweep: partial index on open, not-yet-delayed shipments by `promised_at`;
- tracking: `tracking_events(vehicle_id, recorded_at DESC)`, `(shipment_id, recorded_at DESC)`,
  `(received_at DESC)`, partial anomaly index;
- notifications: `(status, next_attempt_at)`;
- tokens: `(user_id, expires_at DESC)`, `(family_id)`.

## Migrations

```bash
npm run migrate     # apply pending migrations
npm run seed        # deterministic demo data (idempotent)
```

Rules:

- never edit an applied migration; add a new numbered file;
- migrations run in a transaction per file;
- CI applies migrations to a clean Postgres before running tests;
- the test suite creates `routesphere_test` itself and must never point at the primary database.

## Backups

`deploy/backup.sh` runs `pg_dump --clean --if-exists | gzip -9` inside the Postgres container and
keeps 14 daily files. Restore:

```bash
gunzip -c backups/routesphere-<stamp>.sql.gz \
  | docker exec -i routesphere-postgres psql -U routesphere -d routesphere
```

A restore rehearsal is part of the deployment checklist in [DEPLOYMENT.md](DEPLOYMENT.md).
