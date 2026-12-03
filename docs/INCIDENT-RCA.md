# Incident RCA — INC-2026-014

**Title:** Fleet map showed vehicles at the depot after a delayed GPS burst
**Severity:** SEV-2 (operational decisions affected, no data loss, no customer data exposed)
**Status:** Resolved and regression-tested
**Duration:** 47 minutes of stale live positions

## Summary

A driver mobile SDK buffered GPS fixes while vehicles were in a low-coverage corridor and flushed
them in reverse order when connectivity returned. The ingest path accepted every fix and overwrote
the latest-position projection with the **oldest** buffered fix. The fleet map therefore showed
twelve vehicles back at the depot while they were actually en route. Dispatchers re-assigned three
jobs before the discrepancy was noticed.

## Impact

- 12 vehicles displayed an incorrect live position for up to 47 minutes.
- 3 shipments were re-dispatched unnecessarily; 1 customer received a duplicate ETA notification.
- No shipment status was corrupted, no proof was lost, no personal data was exposed.
- Historical GPS events were intact; only the *projection* was wrong.

## Timeline (UTC)

| Time | Event |
| --- | --- |
| 08:12 | Mobile SDK buffers fixes in a low-coverage corridor |
| 08:59 | Connectivity returns; SDK flushes 38 events, oldest last |
| 09:00 | Projection shows vehicles at the depot; map looks "quiet" |
| 09:06 | Dispatcher notices a vehicle that should be 20 km away is at the depot |
| 09:09 | On-call confirms the raw `tracking_events` are recent but `vehicle_positions` is old |
| 09:18 | Root cause identified: projection upsert had no timestamp guard |
| 09:31 | Hotfix deployed: monotonic `WHERE EXCLUDED.recorded_at >` guard |
| 09:46 | Projection catches up; dispatchers confirm positions |
| 10:30 | Three re-dispatched jobs reconciled; duplicate notification acknowledged |
| 11:00 | Regression tests, anomaly quarantine and drill script merged |

## Root cause

The projection upsert unconditionally replaced the row:

```sql
INSERT INTO vehicle_positions (...) VALUES (...)
ON CONFLICT (vehicle_id) DO UPDATE SET
  lat = EXCLUDED.lat, lng = EXCLUDED.lng, recorded_at = EXCLUDED.recorded_at;
```

With a reverse-ordered flush, the last write was the oldest fix, so the live position moved
backwards. `event_id` was not unique either, so a retry could double-count events and inflate the
fleet activity metric.

## Five whys

1. **Why was the map wrong?** The projection stored an older fix.
2. **Why did it store an older fix?** The upsert had no monotonic condition.
3. **Why was there no condition?** The first implementation assumed ordered, single-delivery events.
4. **Why was that assumption untested?** Tests covered happy-path ingest, not out-of-order/duplicate
   delivery.
5. **Why were those cases not in the test plan?** The domain brief called out unreliable GPS, but the
   risk was not translated into acceptance criteria or alerts.

## Resolution

1. `tracking_events.event_id` is unique; ingest uses `ON CONFLICT (event_id) DO NOTHING` and returns
   `duplicate: true`.
2. The projection update is guarded:
   ```sql
   ... WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at
   ```
   Older events are stored but never move the live position.
3. Anomaly quarantine was added: implausible speed, low accuracy and impossible jumps are persisted
   with `is_anomaly = true` and excluded from projection and ETA.
4. Shipment status is explicitly **not** driven by GPS events; a late fix cannot change lifecycle
   state.
5. `stale_positions` in the fleet report makes staleness visible instead of silently showing a stale
   guess.

## Detection gaps

- The original alert only watched ingest failures, not projection lag.
- No alert compared `max(tracking_events.recorded_at)` with `vehicle_positions.recorded_at`.

## Corrective actions

| Action | Owner | Status |
| --- | --- | --- |
| Unique event id + idempotent ingest | Tracking | Done |
| Monotonic projection guard | Tracking | Done |
| Anomaly quarantine + reason codes | Tracking | Done |
| Out-of-order/duplicate/impossible tests | QA | Done |
| Incident drill script (`scripts/incident-drill.mjs`) | Ops | Done |
| Projection-lag alert (`stale_positions` > 20 % for 10 min) | Ops | Documented in runbook |
| SDK flush ordering + sequence numbers | Mobile | Follow-up (out of repo scope) |
| Load test device-scale ingest | Platform | Follow-up |

## Regression evidence

- `services/tracking/tests/test_tracking.py::test_out_of_order_event_preserves_history_but_not_latest`
- `services/tracking/tests/test_tracking.py::test_duplicate_event_is_idempotent`
- `services/tracking/tests/test_tracking.py::test_impossible_jump_is_quarantined`
- `apps/api/tests/database.test.ts::never regresses the latest-position projection with an older event`
- `apps/api/tests/database.test.ts::rejects duplicate GPS event ids`
- `node scripts/incident-drill.mjs`

## Lessons

1. **Event time and receipt time are different.** Never let receipt order define truth.
2. **History is append-only; projections are derived.** The two need different invariants and
   different tests.
3. **A stale value is worse than an unknown value.** Expose staleness so humans can compensate.
4. **Translate domain risks into acceptance criteria.** "GPS can be late" must become a failing test
   before it becomes an incident.
