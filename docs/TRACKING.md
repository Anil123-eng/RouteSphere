# Tracking service

FastAPI + asyncpg. Owns `tracking_events` (immutable history) and `vehicle_positions` (latest trusted
projection). Stateless HTTP; all state is in PostgreSQL.

```
services/tracking/app/
  main.py     endpoints, validation, projection, ETA, fleet report
  models.py   pydantic request/response models
  geo.py      haversine, road factor, implied speed
  db.py       asyncpg pool lifecycle
```

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/v1/events` | `x-api-key` | Ingest a GPS event |
| GET | `/v1/vehicles/{id}/position` | `x-api-key` | Latest trusted fix |
| GET | `/v1/shipments/{id}/eta` | `x-api-key` | Distance, ETA, confidence, lateness |
| GET | `/v1/fleet/report` | `x-api-key` | Counts, staleness, positions |
| GET | `/health/live` | none | Liveness |
| GET | `/health/ready` | none | Database readiness |

The Express API is the only client in normal operation; it proxies the read endpoints and adds
role/resource checks. The API key uses constant-time comparison.

## Ingest contract

```json
{
  "eventId": "2f1c…",
  "vehicleId": "8a7d…",
  "driverId": "…",
  "shipmentId": "…",
  "lat": 12.9716,
  "lng": 77.5946,
  "speedKph": 32.4,
  "headingDeg": 91,
  "accuracyM": 8,
  "recordedAt": "2026-12-03T10:15:00Z",
  "source": "gps_device"
}
```

Response:

```json
{
  "eventId": "2f1c…",
  "accepted": true,
  "duplicate": false,
  "projectionUpdated": true,
  "latestRecordedAt": "2026-12-03T10:15:00Z",
  "anomaly": null
}
```

- `201` for a newly stored event.
- `200` with `duplicate: true` for a replay; the projection is untouched.
- `422` for invalid payloads (bad coordinates, naive timestamp, window violation).
- `404` for an unknown vehicle.
- `401` for a missing/wrong API key.

## Validation and anomaly rules

Hard validation (rejected, `422`):

- latitude ∈ [-90, 90], longitude ∈ [-180, 180];
- `recordedAt` must include a timezone;
- not more than **5 minutes** in the future;
- not older than the **30-day** replay window;
- speed 0–400 km/h at the schema level;
- accuracy 0–10 000 m at the schema level.

Soft anomalies (stored, flagged, excluded from projection and ETA):

| Reason | Condition |
| --- | --- |
| `IMPLAUSIBLE_SPEED` | reported speed > 200 km/h |
| `LOW_ACCURACY` | accuracy > 2 000 m |
| `IMPOSSIBLE_JUMP` | implied speed from the previous fix > 250 km/h |

Anomalies remain queryable for audit and are shown in the operator's raw GPS history with their
reason.

## Projection algorithm

```
INSERT tracking_events ... ON CONFLICT (event_id) DO NOTHING
if duplicate: return duplicate=true, projectionUpdated=false
classify anomaly
if not anomaly:
    INSERT INTO vehicle_positions ... ON CONFLICT (vehicle_id) DO UPDATE
    WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at
```

Consequences:

- **Duplicates** are idempotent by `event_id`.
- **Out-of-order** events are stored but the `WHERE` clause prevents the live position from moving
  backwards.
- **Anomalies** never reach the projection.
- **Status** is untouched by ingest; shipment status is owned by the Express state machine. A late
  fix cannot resurrect a delivered shipment.

## ETA

1. Load the shipment and its assigned vehicle's latest trusted fix.
2. Compute road distance: haversine × 1.25 (conservative urban factor).
3. Average speed = mean of non-anomalous events with speed > 3 km/h in the last 30 minutes, clamped
   to 8–90 km/h; default 35 km/h when there is no history.
4. `etaMinutes = max(1, round(distance / speed × 60))`; delivered shipments get 0.
5. `late` when the ETA is after `promised_at` or now is after `delivery_window_end`.
6. Confidence: high ≤ 5 min old fix, medium ≤ 30 min, low otherwise.

The response includes `provider`, `averageSpeedKph` and `positionRecordedAt` so the UI can explain
the estimate instead of showing a bare number.

## Fleet report

- totals and per-status counts from `vehicles`;
- `moving` = latest speed > 3 km/h;
- `stale_positions` = no fix, or a fix older than 10 minutes;
- `events_last_hour` from `tracking_events.received_at`;
- `delayed_shipments` from the business table;
- average speed over positions from the last 15 minutes;
- up to 200 vehicle positions.

The Express proxy normalises the camelCase Python payload to the API's snake_case convention.

## Tests

`services/tracking/tests/test_tracking.py` — 12 tests:

- valid ingest updates the projection;
- duplicate event is idempotent;
- out-of-order event preserves history but not the latest position;
- impossible coordinates rejected;
- future timestamp rejected;
- implausible speed quarantined;
- impossible jump quarantined;
- missing API key rejected;
- unknown vehicle returns 404;
- ETA uses the latest position;
- fleet report includes positions and counts;
- readiness checks the database.

Run:

```bash
cd services/tracking
..\..\.venv\Scripts\python.exe -m pytest tests -q
```

## Benchmark

```bash
cd services/tracking
..\..\.venv\Scripts\python.exe -m benchmarks.bench_ingest
```

Measured locally against the seeded database:

```
events: 300
total: 0.981 s
throughput: ~306 events/s
p50: 3.07 ms · p95: 4.71 ms · p99: 5.40 ms
```

This is a single-process engineering benchmark, not a load test. The projection is one upsert per
event, so horizontal scaling is limited by the `vehicle_positions` row contention for a single
vehicle — acceptable for per-vehicle GPS streams.

## Failure behaviour

- Database down at startup: the service starts, `/health/ready` returns `503`, requests return `503`.
- Database down mid-request: `503` from the pool dependency; the Express proxy converts it to a safe
  `503 TRACKING_UNAVAILABLE`.
- Invalid provider response: the Express API rejects incomplete plans/ETAs rather than persisting
  partial data.
