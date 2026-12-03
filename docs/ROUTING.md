# Route optimization

FastAPI service in `services/routing`. Stateless: it receives a depot, stops, vehicle capacity and
options, and returns an ordered plan. The Express API persists the accepted plan.

## Algorithm

1. **Nearest-neighbour construction**
   - start at the depot;
   - repeatedly choose the closest remaining stop that still fits the remaining weight capacity;
   - ties are broken by the earlier window end, so urgent stops win when distances are equal.
2. **Bounded 2-opt improvement**
   - reverse segments to reduce total distance;
   - capacity is checked on every candidate prefix;
   - candidate scoring uses distance only (cheap), then the winning sequence is re-scheduled once;
   - if the improved sequence introduces more time-window violations than the greedy plan, the
     improvement is reverted;
   - capped at 10 passes and skipped above 120 stops to keep latency bounded.
3. **Scheduling**
   - travel time = distance / average speed;
   - wait until `windowStart` if early (reported as `WINDOW_WAIT`);
   - flag `WINDOW_LATE` when arrival is after `windowEnd` (soft constraint);
   - add per-stop service time (default 10 min);
   - optionally return to the depot.

The result is deterministic for the same input and options.

## Request

```json
{
  "depot": { "lat": 12.9352, "lng": 77.6245, "address": "Bengaluru DC" },
  "stops": [
    {
      "id": "5c2e…",
      "address": "42 MG Road",
      "lat": 12.9719,
      "lng": 77.6412,
      "demandWeightKg": 35,
      "windowStart": "2026-12-03T13:00:00Z",
      "windowEnd": "2026-12-03T17:00:00Z",
      "serviceMinutes": 15
    }
  ],
  "vehicle": { "capacityWeightKg": 750, "maxStops": 12 },
  "options": { "returnToDepot": false, "averageSpeedKph": 30 }
}
```

Constraints: 1–200 stops, unique stop ids, capacity > 0, `maxStops` 1–200, windows must be
timezone-aware and start before end.

## Response

```json
{
  "algorithm": "nearest_neighbor+2opt",
  "stops": [
    {
      "id": "5c2e…",
      "sequence": 1,
      "address": "42 MG Road",
      "lat": 12.9719,
      "lng": 77.6412,
      "demandWeightKg": 35,
      "etaAt": "2026-12-03T13:18:00Z",
      "distanceFromPrevKm": 7.41,
      "durationFromPrevMin": 14.8,
      "late": false,
      "waitedMin": 0
    }
  ],
  "unassigned": [],
  "violations": [],
  "totalDistanceKm": 7.41,
  "totalDurationMin": 29.8,
  "returnedToDepot": false,
  "improvementKm": 1.2,
  "limitations": ["…"]
}
```

- `unassigned` lists stops that do not fit capacity or `maxStops`, with a reason.
- `violations` reports soft window breaches (`WINDOW_LATE`, `WINDOW_WAIT`).
- `improvementKm` shows what 2-opt saved versus greedy.
- `limitations` is returned with every response so clients do not mistake the heuristic for a
  guarantee.

## Integration with the API

`POST /api/v1/routes/optimize`:

1. requires dispatcher or fleet admin;
2. loads the shipment, vehicle, warehouse and stops;
3. rejects delivered/cancelled shipments;
4. calls the optimizer with `x-api-key` and a timeout;
5. rejects incomplete responses and infeasible plans (non-empty `unassigned`) with `422`;
6. persists `route_plans` + `route_stops` and points the shipment at the plan in one transaction;
7. returns `201 { plan, optimization }`.

Provider failure becomes `503 ROUTE_SERVICE_UNAVAILABLE`; an incomplete payload becomes
`502 ROUTE_PROVIDER_ERROR`. No partial plan is persisted.

## Honest limitations

- Distances are great-circle × 1.0 (the solver) — no live traffic or road network. The tracking ETA
  applies a 1.25 road factor separately.
- Capacity models a single weight dimension; volume, axle and hazardous-goods rules are out of scope.
- Time windows are soft: late arrivals are reported, not rejected. A dispatcher can still accept the
  plan knowingly.
- The heuristic is not optimal. It is deterministic, explainable and bounded for interactive use.
- Multi-vehicle partitioning is not performed; the API plans one vehicle at a time.

## Tests

`services/routing/tests/test_routing.py` — 8 tests:

- valid route is ordered and scheduled;
- capacity forces unassigned stops;
- `maxStops` is enforced;
- invalid coordinates rejected;
- duplicate stop ids rejected;
- missing API key rejected;
- wait and late are reported for delivery windows;
- 50-stop instance completes under the benchmark budget.

```bash
cd services/routing
..\..\.venv\Scripts\python.exe -m pytest tests -q
```

## Benchmark

```bash
cd services/routing
..\..\.venv\Scripts\python.exe -m benchmarks.bench_optimize
```

The 50-stop synthetic instance completes in under 2 seconds on the development machine after
switching candidate evaluation to distance-only scoring. The benchmark prints distance, violations
and wall-clock time.
