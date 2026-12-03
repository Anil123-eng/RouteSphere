# Dispatch engine

The dispatch engine turns a pending shipment into an assigned, plannable job without ever
double-booking a driver or vehicle.

## Assignment flow

`POST /api/v1/shipments/:id/assign` with `{ driverId, vehicleId }`.

1. **Authenticate and authorize** — dispatcher or fleet admin.
2. **Validate** the payload (UUIDs) and, if present, the `Idempotency-Key`.
3. **Open a transaction** and lock:
   - the shipment row (`FOR UPDATE`);
   - the driver row (`FOR UPDATE`);
   - the vehicle row (`FOR UPDATE`).
4. **Re-check state inside the lock**:
   - shipment must be `pending` (re-assignment requires an explicit flow);
   - driver must exist, be `available` or `on_duty`, belong to the shipment's origin warehouse, and
     have a valid licence;
   - vehicle must be `available`, belong to the same warehouse, have valid insurance, and not be in
     open maintenance;
   - `weight_kg <= capacity_weight_kg` and `volume_m3 <= capacity_volume_m3`;
   - neither resource may already have an active shipment.
5. **Write**:
   - shipment → `assigned`, `assigned_driver_id`, `assigned_vehicle_id`, `version + 1`;
   - driver → `on_duty`, `current_vehicle_id`;
   - vehicle → `in_use`;
   - status history row;
   - notification outbox row (customer + driver).
6. **Commit**, then return the full shipment detail.

If any step fails the transaction rolls back, so a partial assignment can never be observed.

## Database-level guarantees

Even if application code regresses, PostgreSQL enforces:

```sql
CREATE UNIQUE INDEX shipments_active_driver_uq
  ON shipments (assigned_driver_id)
  WHERE assigned_driver_id IS NOT NULL
    AND status IN ('assigned', 'in_transit');

CREATE UNIQUE INDEX shipments_active_vehicle_uq
  ON shipments (assigned_vehicle_id)
  WHERE assigned_vehicle_id IS NOT NULL
    AND status IN ('assigned', 'in_transit');
```

Concurrent assignments of the same shipment: the row lock serialises them; the second transaction
sees `status = 'assigned'` and returns `409 CONFLICT`.

Concurrent assignments of the same driver/vehicle to *different* shipments: the unique index makes
one transaction fail with `23505`, which the error handler maps to `409 DUPLICATE`. The test suite
exercises both races.

## Shipment state machine

```
pending ──assign──▶ assigned ──start──▶ in_transit ──proof──▶ delivered
   │                    │                    │
   └────cancel──────────┴────cancel──────────┴────cancel────▶ cancelled
                        │                    │
                        └────fail────────────┴────fail──────▶ failed
```

Rules:

- `delivered` requires proof of delivery; the proof endpoint performs the transition atomically.
- `cancelled` and `delivered` are terminal.
- `failed` releases the driver and vehicle so they can be dispatched again.
- Illegal transitions are rejected in the service **and** by the `shipments_transition_trg` trigger.
- Every transition appends to `shipment_status_history` with actor and optional reason.

Optimistic concurrency: status changes require the `version` the client last saw. A stale version
returns `409 CONFLICT`; the UI reloads and asks the user to retry.

## Release of resources

`cancel` and `fail`:

- set shipment status;
- clear driver/vehicle from the active projection (kept in history);
- set driver `available` and `current_vehicle_id = null`;
- set vehicle `available`;
- enqueue a notification.

This is what makes the partial unique indexes reusable.

## Delayed-shipment sweep

A BullMQ scheduler runs `detect-delayed` every 60 seconds:

1. select open shipments whose `promised_at < now()` and `is_delayed = false`, using the partial
   index;
2. set `is_delayed = true`, `delay_notified_at = now()`;
3. insert a notification with a dedupe key derived from shipment + delay event.

The dedupe key and the `is_delayed` flag make the job idempotent: running it twice does not create a
second notification. The test suite invokes the sweep twice and asserts one notification.

## Outbox and notifications

Shipment events write to the `notifications` table in the same transaction as the business change.
A separate worker publishes queued rows to BullMQ and sends them with retries. If Redis or the
provider is down, the outbox row remains queued and an outbox sweep republishes it every 2 minutes.
Exhausted jobs move to `dead_letter` and are visible in `/notifications` for manual retry.

## Idempotent assignment

A client retry after a timeout with the same `Idempotency-Key`:

- if the first request completed, the stored status/body is replayed — no second assignment;
- if the first is still running, the retry gets `409` rather than racing;
- if the first failed, the key is released so the retry can proceed.

## Tests

`apps/api/tests/dispatch.test.ts`:

- one of two concurrent assignments of the same shipment succeeds;
- one of two concurrent assignments of the same driver/vehicle succeeds;
- idempotent replay does not apply twice;
- delayed detection is idempotent and creates one notification;
- notification retries increment attempts and record errors.

`apps/api/tests/shipments.test.ts` adds assignment validation, capacity/licence/insurance checks,
warehouse mismatch rejection, the driver status flow, proof requirements, cancellation and
optimistic concurrency.
