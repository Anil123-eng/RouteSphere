import os
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import asyncpg
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere",
)
os.environ.setdefault("TRACKING_API_KEY", "test-tracking-key")

from app.main import app  # noqa: E402  (environment must be set first)
import app.main as main_module  # noqa: E402

CUSTOMER_ID = UUID("11111111-1111-4111-8111-111111111111")
DISPATCHER_ID = UUID("22222222-2222-4222-8222-222222222222")
WAREHOUSE_ID = UUID("33333333-3333-4333-8333-333333333333")
VEHICLE_ID = UUID("44444444-4444-4444-8444-444444444444")
SHIPMENT_ID = UUID("55555555-5555-4555-8555-555555555555")
API_KEY = "test-tracking-key"


@pytest_asyncio.fixture
async def pool(monkeypatch):
    connection = await asyncpg.create_pool(os.environ["DATABASE_URL"], min_size=1, max_size=5)
    async with connection.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO users (id, email, password_hash, full_name, role)
            VALUES ($1, 'tracking-customer@test.local', 'x', 'Tracking Customer', 'customer'),
                   ($2, 'tracking-dispatcher@test.local', 'x', 'Tracking Dispatcher', 'dispatcher')
            ON CONFLICT (id) DO NOTHING
            """,
            CUSTOMER_ID,
            DISPATCHER_ID,
        )
        await conn.execute(
            """
            INSERT INTO warehouses (id, name, code, address_line, city, lat, lng)
            VALUES ($1, 'Tracking Test Warehouse', 'TST-TRK', '1 Test Road', 'Bengaluru', 12.97, 77.60)
            ON CONFLICT (id) DO NOTHING
            """,
            WAREHOUSE_ID,
        )
        await conn.execute(
            """
            INSERT INTO vehicles (id, warehouse_id, plate_number, vehicle_type,
                                  capacity_weight_kg, capacity_volume_m3, status)
            VALUES ($1, $2, 'TST-TRK-01', 'truck', 3000, 15, 'available')
            ON CONFLICT (id) DO NOTHING
            """,
            VEHICLE_ID,
            WAREHOUSE_ID,
        )
        now = datetime.now(timezone.utc)
        await conn.execute(
            """
            INSERT INTO shipments
              (id, reference, customer_id, created_by, origin_warehouse_id, recipient_name,
               recipient_phone, destination_address, destination_city, destination_lat,
               destination_lng, status, priority, weight_kg, volume_m3, pickup_window_start,
               pickup_window_end, delivery_window_start, delivery_window_end, promised_at,
               assigned_vehicle_id, is_delayed)
            VALUES ($1, 'RS-2026-900001', $2, $3, $4, 'Test Recipient', '+919800009999',
                    '99 Test Avenue', 'Bengaluru', 12.975, 77.755, 'pending', 'standard',
                    100, 1, $5, $6, $7, $8, $9, $10, false)
            ON CONFLICT (id) DO NOTHING
            """,
            SHIPMENT_ID,
            CUSTOMER_ID,
            DISPATCHER_ID,
            WAREHOUSE_ID,
            now - timedelta(hours=1),
            now + timedelta(hours=1),
            now + timedelta(hours=1),
            now + timedelta(hours=4),
            now + timedelta(hours=4),
            VEHICLE_ID,
        )
        await conn.execute("DELETE FROM vehicle_positions WHERE vehicle_id = $1", VEHICLE_ID)
        await conn.execute("DELETE FROM tracking_events WHERE vehicle_id = $1", VEHICLE_ID)

    async def fake_pool():
        return connection

    monkeypatch.setattr(main_module, "get_pool", fake_pool)
    yield connection
    await connection.close()


@pytest_asyncio.fixture
async def client(pool):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as http:
        yield http


def auth_headers(key: str = API_KEY) -> dict:
    return {"x-api-key": key}


def event_payload(**overrides) -> dict:
    payload = {
        "eventId": str(uuid4()),
        "vehicleId": str(VEHICLE_ID),
        "lat": 12.975,
        "lng": 77.755,
        "speedKph": 30,
        "headingDeg": 90,
        "accuracyM": 6,
        "recordedAt": datetime.now(timezone.utc).isoformat(),
        "source": "simulated",
    }
    payload.update(overrides)
    return payload
