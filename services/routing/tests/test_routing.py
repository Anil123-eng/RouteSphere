import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

os.environ.setdefault("ROUTING_API_KEY", "test-routing-key")

from app.main import app  # noqa: E402

API_KEY = "test-routing-key"


@pytest_asyncio.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        yield http


def auth_headers(key: str = API_KEY) -> dict:
    return {"x-api-key": key}


def stop(lat: float, lng: float, demand: float = 20, **overrides) -> dict:
    payload = {
        "id": str(uuid4()),
        "address": f"Stop {lat},{lng}",
        "lat": lat,
        "lng": lng,
        "demandWeightKg": demand,
        "serviceMinutes": 10,
    }
    payload.update(overrides)
    return payload


def optimize_payload(stops: list[dict], **overrides) -> dict:
    payload = {
        "depot": {"lat": 12.97, "lng": 77.60, "address": "Central Hub"},
        "stops": stops,
        "vehicle": {"capacityWeightKg": 500, "maxStops": 20},
        "options": {"returnToDepot": True, "averageSpeedKph": 30},
    }
    payload.update(overrides)
    return payload


@pytest.mark.asyncio
async def test_optimize_valid_route(client):
    response = await client.post(
        "/v1/optimize",
        json=optimize_payload([stop(12.98, 77.64), stop(13.01, 77.70), stop(12.94, 77.62)]),
        headers=auth_headers(),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body["stops"]) == 3
    assert [s["sequence"] for s in body["stops"]] == [1, 2, 3]
    assert body["totalDistanceKm"] > 0
    assert body["totalDurationMin"] > 0
    assert body["returnedToDepot"] is True
    assert body["improvementKm"] >= 0
    assert body["limitations"]


@pytest.mark.asyncio
async def test_capacity_forces_unassigned_stops(client):
    response = await client.post(
        "/v1/optimize",
        json=optimize_payload(
            [stop(12.98, 77.64, 40), stop(13.01, 77.70, 40), stop(12.94, 77.62, 40)],
            vehicle={"capacityWeightKg": 50, "maxStops": 20},
        ),
        headers=auth_headers(),
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["stops"]) == 1
    assert len(body["unassigned"]) == 2
    assert all(item["reason"] == "CAPACITY_EXCEEDED" for item in body["unassigned"])


@pytest.mark.asyncio
async def test_max_stops_is_enforced(client):
    response = await client.post(
        "/v1/optimize",
        json=optimize_payload(
            [stop(12.98, 77.64, 1), stop(13.01, 77.70, 1), stop(12.94, 77.62, 1)],
            vehicle={"capacityWeightKg": 1000, "maxStops": 2},
        ),
        headers=auth_headers(),
    )
    body = response.json()
    assert len(body["stops"]) == 2
    assert body["unassigned"][0]["reason"] == "MAX_STOPS"


@pytest.mark.asyncio
async def test_invalid_coordinates_rejected(client):
    response = await client.post(
        "/v1/optimize", json=optimize_payload([stop(200, 77.64)]), headers=auth_headers()
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_duplicate_stop_ids_rejected(client):
    shared = stop(12.98, 77.64)
    response = await client.post(
        "/v1/optimize",
        json=optimize_payload([shared, {**shared, "lat": 13.0}]),
        headers=auth_headers(),
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_missing_api_key_rejected(client):
    response = await client.post("/v1/optimize", json=optimize_payload([stop(12.98, 77.64)]))
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_delivery_window_wait_and_late_are_reported(client):
    now = datetime.now(timezone.utc)
    waiting = stop(
        12.98,
        77.64,
        windowStart=(now + timedelta(hours=2)).isoformat(),
        windowEnd=(now + timedelta(hours=3)).isoformat(),
    )
    response = await client.post(
        "/v1/optimize", json=optimize_payload([waiting]), headers=auth_headers()
    )
    body = response.json()
    assert body["stops"][0]["waitedMin"] > 0
    assert any(v["type"] == "WINDOW_WAIT" for v in body["violations"])

    late = stop(
        12.98,
        77.64,
        windowStart=(now - timedelta(hours=3)).isoformat(),
        windowEnd=(now - timedelta(hours=2)).isoformat(),
    )
    response = await client.post(
        "/v1/optimize", json=optimize_payload([late]), headers=auth_headers()
    )
    body = response.json()
    assert body["stops"][0]["late"] is True
    assert any(v["type"] == "WINDOW_LATE" for v in body["violations"])


@pytest.mark.asyncio
async def test_fifty_stop_benchmark(client):
    import time

    stops = [stop(12.85 + (i % 10) * 0.02, 77.50 + (i // 10) * 0.04, 1) for i in range(50)]
    started = time.perf_counter()
    response = await client.post(
        "/v1/optimize",
        json=optimize_payload(stops, vehicle={"capacityWeightKg": 1000, "maxStops": 50}),
        headers=auth_headers(),
    )
    elapsed = time.perf_counter() - started
    assert response.status_code == 200
    assert len(response.json()["stops"]) == 50
    assert elapsed < 2.0, f"50-stop optimization took {elapsed:.2f}s"
