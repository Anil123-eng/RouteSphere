"""Tracking service benchmark.

Measures event validation + projection throughput against a live database.
Run from services/tracking:
    python benchmarks/bench_ingest.py

This is a local engineering benchmark, not a load-testing replacement.
"""

import asyncio
import os
import statistics
import time
import uuid
from datetime import datetime, timedelta, timezone

import asyncpg

DSN = os.environ.get(
    "DATABASE_URL",
    "postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere",
)
EVENT_COUNT = int(os.environ.get("BENCH_EVENTS", "300"))


async def main() -> None:
    pool = await asyncpg.create_pool(DSN, min_size=1, max_size=5)
    vehicle = await pool.fetchrow("SELECT id FROM vehicles ORDER BY plate_number LIMIT 1")
    if not vehicle:
        raise SystemExit("Seed the database first: npm run seed")
    vehicle_id = vehicle["id"]

    latencies: list[float] = []
    started = time.perf_counter()
    async with pool.acquire() as conn:
        for index in range(EVENT_COUNT):
            event_id = uuid.uuid4()
            recorded_at = datetime.now(timezone.utc) + timedelta(seconds=index)
            t0 = time.perf_counter()
            await conn.execute(
                """
                INSERT INTO tracking_events
                  (event_id, vehicle_id, lat, lng, speed_kph, recorded_at, source)
                VALUES ($1,$2,$3,$4,$5,$6,'simulated')
                ON CONFLICT (event_id) DO NOTHING
                """,
                event_id,
                vehicle_id,
                12.97 + index * 0.00001,
                77.60 + index * 0.00001,
                25,
                recorded_at,
            )
            await conn.execute(
                """
                INSERT INTO vehicle_positions
                  (vehicle_id, event_id, lat, lng, speed_kph, recorded_at)
                VALUES ($1,$2,$3,$4,$5,$6)
                ON CONFLICT (vehicle_id) DO UPDATE SET
                  event_id = EXCLUDED.event_id, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
                  speed_kph = EXCLUDED.speed_kph, recorded_at = EXCLUDED.recorded_at,
                  updated_at = now()
                WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at
                """,
                vehicle_id,
                event_id,
                12.97 + index * 0.00001,
                77.60 + index * 0.00001,
                25,
                recorded_at,
            )
            latencies.append((time.perf_counter() - t0) * 1000)
    elapsed = time.perf_counter() - started
    latencies.sort()

    print(f"events: {EVENT_COUNT}")
    print(f"elapsed_s: {elapsed:.3f}")
    print(f"throughput_events_per_s: {EVENT_COUNT / elapsed:.0f}")
    print(f"p50_ms: {statistics.median(latencies):.2f}")
    print(f"p95_ms: {latencies[int(len(latencies) * 0.95) - 1]:.2f}")
    print(f"p99_ms: {latencies[int(len(latencies) * 0.99) - 1]:.2f}")
    await pool.close()


if __name__ == "__main__":
    asyncio.run(main())
