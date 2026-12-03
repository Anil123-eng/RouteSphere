"""Route optimizer correctness/performance benchmark.

Run from services/routing:
    python benchmarks/bench_optimize.py

Solves synthetic instances and prints distance, violations and runtime.
"""

import time
import uuid
from datetime import datetime, timedelta, timezone

from app.models import Depot, OptimizeRequest, OptionsIn, StopIn, VehicleIn
from app.solver import optimize


def instance(count: int) -> OptimizeRequest:
    now = datetime.now(timezone.utc)
    stops = [
        StopIn(
            id=uuid.uuid4(),
            address=f"Stop {i}",
            lat=12.85 + (i % 10) * 0.02,
            lng=77.50 + (i // 10) * 0.04,
            demand_weight_kg=5,
            window_start=now + timedelta(minutes=30 + (i % 5) * 15),
            window_end=now + timedelta(hours=3),
            service_minutes=8,
        )
        for i in range(count)
    ]
    return OptimizeRequest(
        depot=Depot(lat=12.97, lng=77.60),
        stops=stops,
        vehicle=VehicleIn(capacity_weight_kg=count * 5, max_stops=count),
        options=OptionsIn(return_to_depot=True, average_speed_kph=32, start_at=now),
    )


def main() -> None:
    for count in (10, 25, 50, 100):
        request = instance(count)
        started = time.perf_counter()
        result = optimize(request)
        elapsed = time.perf_counter() - started
        print(
            f"stops={count:3d} routed={len(result.stops):3d} "
            f"distance_km={result.total_distance_km:8.2f} "
            f"violations={len(result.violations):2d} "
            f"improvement_km={result.improvement_km:6.2f} "
            f"elapsed_ms={elapsed * 1000:7.1f}"
        )


if __name__ == "__main__":
    main()
