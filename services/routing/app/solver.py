import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from .models import (
    OptimizeRequest,
    OptimizeResponse,
    RoutedStop,
    StopIn,
    UnassignedStop,
    Violation,
)

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


@dataclass
class Schedule:
    stops: list[RoutedStop]
    violations: list[Violation]
    total_distance_km: float
    total_duration_min: float


def _schedule(req: OptimizeRequest, sequence: list[StopIn]) -> Schedule:
    speed = req.options.average_speed_kph
    now = req.options.start_at or datetime.now(timezone.utc)
    current = now
    prev_lat, prev_lng = req.depot.lat, req.depot.lng
    routed: list[RoutedStop] = []
    violations: list[Violation] = []
    total_distance = 0.0

    for index, stop in enumerate(sequence, start=1):
        distance = haversine_km(prev_lat, prev_lng, stop.lat, stop.lng)
        travel_min = (distance / speed) * 60
        current = current + timedelta(minutes=travel_min)
        arrival = current
        waited = 0.0
        if stop.window_start and arrival < stop.window_start:
            waited = (stop.window_start - arrival).total_seconds() / 60
            current = stop.window_start
            arrival = stop.window_start
        late = bool(stop.window_end and arrival > stop.window_end)
        if late:
            violations.append(
                Violation(
                    stop_id=stop.id,
                    type="WINDOW_LATE",
                    message=f"Arrival {arrival.isoformat()} is after window end {stop.window_end.isoformat()}",
                )
            )
        elif waited > 0:
            violations.append(
                Violation(
                    stop_id=stop.id,
                    type="WINDOW_WAIT",
                    message=f"Waited {waited:.0f} minutes for the delivery window",
                )
            )

        routed.append(
            RoutedStop(
                id=stop.id,
                sequence=index,
                address=stop.address,
                lat=stop.lat,
                lng=stop.lng,
                demand_weight_kg=stop.demand_weight_kg,
                window_start=stop.window_start,
                window_end=stop.window_end,
                eta_at=arrival,
                distance_from_prev_km=round(distance, 3),
                duration_from_prev_min=round(travel_min, 1),
                late=late,
                waited_min=round(waited, 1),
            )
        )
        total_distance += distance
        current = current + timedelta(minutes=stop.service_minutes)
        prev_lat, prev_lng = stop.lat, stop.lng

    returned = False
    if req.options.return_to_depot:
        back = haversine_km(prev_lat, prev_lng, req.depot.lat, req.depot.lng)
        total_distance += back
        current = current + timedelta(minutes=(back / speed) * 60)
        returned = True

    duration = (current - now).total_seconds() / 60
    return Schedule(
        stops=routed,
        violations=violations,
        total_distance_km=round(total_distance, 2),
        total_duration_min=round(duration, 1),
    )


def _prefix_capacity_ok(sequence: list[StopIn], capacity: float) -> bool:
    total = 0.0
    for stop in sequence:
        total += stop.demand_weight_kg
        if total > capacity + 1e-9:
            return False
    return True


def _sequence_distance(req: OptimizeRequest, sequence: list[StopIn]) -> float:
    total = 0.0
    prev_lat, prev_lng = req.depot.lat, req.depot.lng
    for stop in sequence:
        total += haversine_km(prev_lat, prev_lng, stop.lat, stop.lng)
        prev_lat, prev_lng = stop.lat, stop.lng
    if req.options.return_to_depot:
        total += haversine_km(prev_lat, prev_lng, req.depot.lat, req.depot.lng)
    return total


def _two_opt(req: OptimizeRequest, sequence: list[StopIn], initial: Schedule) -> tuple[list[StopIn], Schedule]:
    """Bounded 2-opt on distance, then a time-window guard.

    Candidate evaluation uses cheap distance/capacity checks; the winning
    sequence is re-scheduled once and reverted if it introduced more window
    violations than the greedy solution. This keeps 50-stop plans interactive.
    """
    if len(sequence) < 3 or len(sequence) > 120:
        return sequence, initial

    best = list(sequence)
    best_distance = _sequence_distance(req, best)
    improved = True
    passes = 0
    while improved and passes < 10:
        improved = False
        passes += 1
        for i in range(len(best) - 1):
            for j in range(i + 2, len(best) + 1):
                candidate = best[:i] + list(reversed(best[i:j])) + best[j:]
                if not _prefix_capacity_ok(candidate, req.vehicle.capacity_weight_kg):
                    continue
                distance = _sequence_distance(req, candidate)
                if distance < best_distance - 1e-9:
                    best = candidate
                    best_distance = distance
                    improved = True

    improved_schedule = _schedule(req, best)
    if len(improved_schedule.violations) > len(initial.violations):
        return sequence, initial
    return best, improved_schedule


def optimize(req: OptimizeRequest) -> OptimizeResponse:
    remaining = list(req.stops)
    sequence: list[StopIn] = []
    unassigned: list[UnassignedStop] = []
    load = 0.0
    prev_lat, prev_lng = req.depot.lat, req.depot.lng
    max_stops = min(req.vehicle.max_stops, len(remaining))

    while remaining and len(sequence) < max_stops:
        feasible = [
            stop
            for stop in remaining
            if load + stop.demand_weight_kg <= req.vehicle.capacity_weight_kg + 1e-9
        ]
        if not feasible:
            break
        # Nearest-neighbour selection, with tighter windows breaking distance ties.
        feasible.sort(
            key=lambda stop: (
                round(haversine_km(prev_lat, prev_lng, stop.lat, stop.lng), 3),
                stop.window_end.timestamp() if stop.window_end else float("inf"),
            )
        )
        chosen = feasible[0]
        sequence.append(chosen)
        remaining.remove(chosen)
        load += chosen.demand_weight_kg
        prev_lat, prev_lng = chosen.lat, chosen.lng

    for stop in remaining:
        if len(sequence) >= req.vehicle.max_stops:
            unassigned.append(UnassignedStop(id=stop.id, reason="MAX_STOPS"))
        else:
            unassigned.append(UnassignedStop(id=stop.id, reason="CAPACITY_EXCEEDED"))

    if not sequence:
        return OptimizeResponse(
            algorithm="nearest_neighbor+2opt",
            stops=[],
            unassigned=unassigned,
            violations=[],
            total_distance_km=0.0,
            total_duration_min=0.0,
            returned_to_depot=False,
            improvement_km=0.0,
            limitations=[
                "No stop fits the vehicle capacity; split the load across vehicles.",
            ],
        )

    greedy = _schedule(req, sequence)
    improved_sequence, improved = _two_opt(req, sequence, greedy)
    return OptimizeResponse(
        algorithm="nearest_neighbor+2opt",
        stops=improved.stops,
        unassigned=unassigned,
        violations=improved.violations,
        total_distance_km=improved.total_distance_km,
        total_duration_min=improved.total_duration_min,
        returned_to_depot=req.options.return_to_depot,
        improvement_km=round(greedy.total_distance_km - improved.total_distance_km, 2),
        limitations=[
            "Distance uses great-circle geometry, not live road network or traffic.",
            "Time windows are soft: late arrivals are reported as violations, not rejected.",
            "The heuristic is not guaranteed optimal; it is deterministic and bounded for dispatcher use.",
            "Capacity is a single weight dimension; volume and axle limits are not modelled here.",
        ],
    )
