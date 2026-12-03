from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest

from tests.conftest import SHIPMENT_ID, VEHICLE_ID, auth_headers, event_payload


@pytest.mark.asyncio
async def test_ingest_valid_event_updates_projection(client):
    payload = event_payload()
    response = await client.post("/v1/events", json=payload, headers=auth_headers())
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["accepted"] is True
    assert body["duplicate"] is False
    assert body["projectionUpdated"] is True
    assert body["anomaly"] is None

    position = await client.get(f"/v1/vehicles/{VEHICLE_ID}/position", headers=auth_headers())
    assert position.status_code == 200
    assert position.json()["lat"] == pytest.approx(12.975)
    assert position.json()["eventId"] == payload["eventId"]


@pytest.mark.asyncio
async def test_duplicate_event_is_idempotent(client):
    payload = event_payload()
    first = await client.post("/v1/events", json=payload, headers=auth_headers())
    second = await client.post("/v1/events", json=payload, headers=auth_headers())
    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["duplicate"] is True
    assert second.json()["projectionUpdated"] is False


@pytest.mark.asyncio
async def test_out_of_order_event_preserves_history_but_not_latest(client):
    now = datetime.now(timezone.utc)
    newer = event_payload(lat=12.98, lng=77.70, recordedAt=(now - timedelta(minutes=1)).isoformat())
    older = event_payload(lat=12.90, lng=77.55, recordedAt=(now - timedelta(minutes=20)).isoformat())

    assert (await client.post("/v1/events", json=newer, headers=auth_headers())).status_code == 201
    response = await client.post("/v1/events", json=older, headers=auth_headers())
    assert response.status_code == 201
    assert response.json()["projectionUpdated"] is False

    position = await client.get(f"/v1/vehicles/{VEHICLE_ID}/position", headers=auth_headers())
    assert position.json()["lat"] == pytest.approx(12.98)
    assert position.json()["lng"] == pytest.approx(77.70)


@pytest.mark.asyncio
async def test_impossible_coordinates_rejected(client):
    payload = event_payload(lat=123.4)
    response = await client.post("/v1/events", json=payload, headers=auth_headers())
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_future_timestamp_rejected(client):
    future = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
    response = await client.post(
        "/v1/events", json=event_payload(recordedAt=future), headers=auth_headers()
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_implausible_speed_is_quarantined(client):
    response = await client.post(
        "/v1/events", json=event_payload(speedKph=399), headers=auth_headers()
    )
    assert response.status_code == 201
    body = response.json()
    assert body["projectionUpdated"] is False
    assert body["anomaly"]["reason"] == "IMPLAUSIBLE_SPEED"
    position = await client.get(f"/v1/vehicles/{VEHICLE_ID}/position", headers=auth_headers())
    assert position.status_code == 404


@pytest.mark.asyncio
async def test_impossible_jump_is_quarantined(client):
    now = datetime.now(timezone.utc)
    first = event_payload(lat=12.90, lng=77.60, recordedAt=(now - timedelta(minutes=2)).isoformat())
    assert (await client.post("/v1/events", json=first, headers=auth_headers())).status_code == 201
    jump = event_payload(lat=13.60, lng=78.60, recordedAt=now.isoformat())
    response = await client.post("/v1/events", json=jump, headers=auth_headers())
    assert response.status_code == 201
    assert response.json()["anomaly"]["reason"] == "IMPOSSIBLE_JUMP"
    position = await client.get(f"/v1/vehicles/{VEHICLE_ID}/position", headers=auth_headers())
    assert position.json()["lat"] == pytest.approx(12.90)


@pytest.mark.asyncio
async def test_missing_api_key_rejected(client):
    response = await client.post("/v1/events", json=event_payload())
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_unknown_vehicle_returns_404(client):
    response = await client.post(
        "/v1/events", json=event_payload(vehicleId=str(uuid4())), headers=auth_headers()
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_eta_uses_latest_position(client):
    await client.post(
        "/v1/events", json=event_payload(lat=12.96, lng=77.73), headers=auth_headers()
    )
    response = await client.get(f"/v1/shipments/{SHIPMENT_ID}/eta", headers=auth_headers())
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["distanceKm"] > 0
    assert body["etaMinutes"] >= 1
    assert body["confidence"] == "high"
    assert body["provider"] == "routesphere-tracking"


@pytest.mark.asyncio
async def test_fleet_report_includes_latest_positions(client):
    await client.post("/v1/events", json=event_payload(), headers=auth_headers())
    response = await client.get("/v1/fleet/report", headers=auth_headers())
    assert response.status_code == 200
    body = response.json()
    assert body["totalVehicles"] >= 1
    assert body["eventsLastHour"] >= 1
    assert any(item["vehicleId"] == str(VEHICLE_ID) for item in body["positions"])


@pytest.mark.asyncio
async def test_readiness_checks_database(client):
    response = await client.get("/health/ready")
    assert response.status_code == 200
    assert response.json()["database"] == "ok"
