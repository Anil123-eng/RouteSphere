import logging
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

import asyncpg
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.responses import JSONResponse

from .config import get_settings
from .db import close_pool, get_pool, init_pool
from .geo import haversine_km, implied_speed_kph, road_distance_km
from .models import (
    AnomalyInfo,
    EtaOut,
    FleetReportOut,
    FleetVehicle,
    IngestResponse,
    PositionOut,
    TrackingEventIn,
)

settings = get_settings()
logging.basicConfig(
    level=settings.log_level,
    format='{"level":"%(levelname)s","service":"routesphere-tracking","message":"%(message)s"}',
)
logger = logging.getLogger("routesphere.tracking")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        await init_pool()
    except Exception as exc:  # pragma: no cover - startup resilience
        logger.error("database pool unavailable at startup: %s", exc)
    yield
    await close_pool()


app = FastAPI(
    title="RouteSphere Tracking Service",
    version="1.0.0",
    description=(
        "GPS ingestion, trustworthy latest-position projection, ETA and fleet reporting. "
        "Owns tracking_events and vehicle_positions."
    ),
    lifespan=lifespan,
)


async def verify_api_key(x_api_key: str | None = Header(default=None)) -> None:
    if not x_api_key or not secrets.compare_digest(x_api_key, settings.tracking_api_key):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")


async def pool_dependency() -> asyncpg.Pool:
    pool = await get_pool()
    if pool is None:
        raise HTTPException(status_code=503, detail="Tracking database is unavailable")
    return pool


@app.get("/health/live")
async def health_live():
    return {"status": "ok", "service": settings.service_name}


@app.get("/health/ready")
async def health_ready():
    pool = await get_pool()
    if pool is None:
        return JSONResponse(status_code=503, content={"status": "not_ready", "database": "down"})
    try:
        await pool.fetchval("SELECT 1")
    except Exception:
        return JSONResponse(status_code=503, content={"status": "not_ready", "database": "down"})
    return {"status": "ready", "database": "ok"}


@app.get("/")
async def root():
    return {
        "service": settings.service_name,
        "docs": "/docs",
        "ownership": ["tracking_events", "vehicle_positions"],
    }


@app.post(
    "/v1/events",
    response_model=IngestResponse,
    status_code=201,
    dependencies=[Depends(verify_api_key)],
)
async def ingest_event(
    event: TrackingEventIn,
    response: Response,
    pool: asyncpg.Pool = Depends(pool_dependency),
) -> IngestResponse:
    async with pool.acquire() as conn:
        vehicle = await conn.fetchrow("SELECT id FROM vehicles WHERE id = $1", event.vehicle_id)
        if not vehicle:
            raise HTTPException(status_code=404, detail="Vehicle not found")

        previous = await conn.fetchrow(
            "SELECT lat, lng, recorded_at FROM vehicle_positions WHERE vehicle_id = $1",
            event.vehicle_id,
        )

        try:
            inserted = await conn.fetchrow(
                """
                INSERT INTO tracking_events
                  (event_id, vehicle_id, driver_id, shipment_id, lat, lng, speed_kph,
                   heading_deg, accuracy_m, recorded_at, source)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
                ON CONFLICT (event_id) DO NOTHING
                RETURNING id, recorded_at
                """,
                event.event_id,
                event.vehicle_id,
                event.driver_id,
                event.shipment_id,
                event.lat,
                event.lng,
                event.speed_kph,
                event.heading_deg,
                event.accuracy_m,
                event.recorded_at,
                event.source,
            )
        except asyncpg.ForeignKeyViolationError:
            raise HTTPException(
                status_code=422, detail="driverId or shipmentId does not reference an existing record"
            )

        if not inserted:
            existing = await conn.fetchrow(
                "SELECT is_anomaly, anomaly_reason FROM tracking_events WHERE event_id = $1",
                event.event_id,
            )
            latest = await conn.fetchrow(
                "SELECT recorded_at FROM vehicle_positions WHERE vehicle_id = $1",
                event.vehicle_id,
            )
            response.status_code = 200
            return IngestResponse(
                event_id=event.event_id,
                accepted=True,
                duplicate=True,
                projection_updated=False,
                latest_recorded_at=latest["recorded_at"] if latest else None,
                anomaly=(
                    AnomalyInfo(reason=existing["anomaly_reason"], detail="Previously stored anomaly")
                    if existing and existing["is_anomaly"]
                    else None
                ),
            )

        anomaly_reason: str | None = None
        anomaly_detail: str | None = None

        if event.speed_kph > settings.max_plausible_speed_kph:
            anomaly_reason = "IMPLAUSIBLE_SPEED"
            anomaly_detail = f"Reported speed {event.speed_kph} km/h exceeds the plausible limit"
        elif event.accuracy_m is not None and event.accuracy_m > settings.max_accuracy_m:
            anomaly_reason = "LOW_ACCURACY"
            anomaly_detail = f"Accuracy {event.accuracy_m}m is worse than {settings.max_accuracy_m}m"
        elif previous is not None and event.recorded_at > previous["recorded_at"]:
            seconds = (event.recorded_at - previous["recorded_at"]).total_seconds()
            implied = implied_speed_kph(
                float(previous["lat"]),
                float(previous["lng"]),
                event.lat,
                event.lng,
                seconds,
            )
            if implied > settings.max_implied_speed_kph:
                anomaly_reason = "IMPOSSIBLE_JUMP"
                anomaly_detail = (
                    f"Implied speed {implied:.0f} km/h between fixes exceeds "
                    f"{settings.max_implied_speed_kph:.0f} km/h"
                )

        if anomaly_reason:
            await conn.execute(
                "UPDATE tracking_events SET is_anomaly = true, anomaly_reason = $2 WHERE event_id = $1",
                event.event_id,
                anomaly_reason,
            )

        projection_updated = False
        if anomaly_reason is None:
            projected = await conn.fetchrow(
                """
                INSERT INTO vehicle_positions
                  (vehicle_id, event_id, lat, lng, speed_kph, heading_deg, accuracy_m, recorded_at)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                ON CONFLICT (vehicle_id) DO UPDATE SET
                  event_id = EXCLUDED.event_id,
                  lat = EXCLUDED.lat,
                  lng = EXCLUDED.lng,
                  speed_kph = EXCLUDED.speed_kph,
                  heading_deg = EXCLUDED.heading_deg,
                  accuracy_m = EXCLUDED.accuracy_m,
                  recorded_at = EXCLUDED.recorded_at,
                  updated_at = now()
                WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at
                RETURNING recorded_at
                """,
                event.vehicle_id,
                event.event_id,
                event.lat,
                event.lng,
                event.speed_kph,
                event.heading_deg,
                event.accuracy_m,
                event.recorded_at,
            )
            projection_updated = projected is not None

        latest = await conn.fetchrow(
            "SELECT recorded_at FROM vehicle_positions WHERE vehicle_id = $1",
            event.vehicle_id,
        )
        logger.info(
            "event processed vehicle=%s duplicate=false projection_updated=%s anomaly=%s",
            event.vehicle_id,
            projection_updated,
            anomaly_reason,
        )
        return IngestResponse(
            event_id=event.event_id,
            accepted=True,
            duplicate=False,
            projection_updated=projection_updated,
            latest_recorded_at=latest["recorded_at"] if latest else None,
            anomaly=(
                AnomalyInfo(reason=anomaly_reason, detail=anomaly_detail or "")
                if anomaly_reason
                else None
            ),
        )


@app.get(
    "/v1/vehicles/{vehicle_id}/position",
    response_model=PositionOut,
    dependencies=[Depends(verify_api_key)],
)
async def latest_position(
    vehicle_id: str, pool: asyncpg.Pool = Depends(pool_dependency)
) -> PositionOut:
    row = await pool.fetchrow(
        """
        SELECT p.vehicle_id, p.event_id, p.lat, p.lng, p.speed_kph, p.heading_deg,
               p.accuracy_m, p.recorded_at, v.plate_number
        FROM vehicle_positions p
        JOIN vehicles v ON v.id = p.vehicle_id
        WHERE p.vehicle_id = $1
        """,
        vehicle_id,
    )
    if not row:
        raise HTTPException(status_code=404, detail="No position recorded for this vehicle")
    age = int((datetime.now(timezone.utc) - row["recorded_at"]).total_seconds())
    return PositionOut(
        vehicle_id=row["vehicle_id"],
        event_id=row["event_id"],
        lat=float(row["lat"]),
        lng=float(row["lng"]),
        speed_kph=float(row["speed_kph"]),
        heading_deg=float(row["heading_deg"]) if row["heading_deg"] is not None else None,
        accuracy_m=float(row["accuracy_m"]) if row["accuracy_m"] is not None else None,
        recorded_at=row["recorded_at"],
        plate_number=row["plate_number"],
        age_seconds=age,
    )


@app.get(
    "/v1/shipments/{shipment_id}/eta",
    response_model=EtaOut,
    dependencies=[Depends(verify_api_key)],
)
async def shipment_eta(
    shipment_id: str, pool: asyncpg.Pool = Depends(pool_dependency)
) -> EtaOut:
    shipment = await pool.fetchrow(
        """
        SELECT id, status, destination_lat, destination_lng, delivery_window_end,
               promised_at, assigned_vehicle_id
        FROM shipments WHERE id = $1
        """,
        shipment_id,
    )
    if not shipment:
        raise HTTPException(status_code=404, detail="Shipment not found")
    if not shipment["assigned_vehicle_id"]:
        raise HTTPException(status_code=409, detail="Shipment has no assigned vehicle")

    position = await pool.fetchrow(
        """
        SELECT lat, lng, recorded_at FROM vehicle_positions WHERE vehicle_id = $1
        """,
        shipment["assigned_vehicle_id"],
    )
    if not position:
        raise HTTPException(status_code=404, detail="No live position for the assigned vehicle")

    now = datetime.now(timezone.utc)
    age_seconds = (now - position["recorded_at"]).total_seconds()
    distance = road_distance_km(
        float(position["lat"]),
        float(position["lng"]),
        float(shipment["destination_lat"]),
        float(shipment["destination_lng"]),
    )

    avg = await pool.fetchval(
        """
        SELECT AVG(speed_kph) FROM tracking_events
        WHERE vehicle_id = $1 AND recorded_at > now() - interval '30 minutes'
          AND is_anomaly = false AND speed_kph > 3
        """,
        shipment["assigned_vehicle_id"],
    )
    average_speed = float(avg) if avg is not None else 35.0
    average_speed = max(8.0, min(average_speed, 90.0))

    if shipment["status"] == "delivered":
        eta_minutes = 0
        estimated_arrival = now
    else:
        eta_minutes = max(1, int(round((distance / average_speed) * 60)))
        estimated_arrival = now + timedelta(minutes=eta_minutes)

    late = (
        shipment["status"] != "delivered"
        and (
            estimated_arrival > shipment["promised_at"]
            or now > shipment["delivery_window_end"]
        )
    )
    if age_seconds <= 300:
        confidence = "high"
    elif age_seconds <= 1800:
        confidence = "medium"
    else:
        confidence = "low"

    return EtaOut(
        shipment_id=shipment["id"],
        status=shipment["status"],
        distance_km=round(distance, 2),
        eta_minutes=eta_minutes,
        estimated_arrival=estimated_arrival,
        late=late,
        confidence=confidence,
        average_speed_kph=round(average_speed, 1),
        position_recorded_at=position["recorded_at"],
    )


@app.get(
    "/v1/fleet/report",
    response_model=FleetReportOut,
    dependencies=[Depends(verify_api_key)],
)
async def fleet_report(pool: asyncpg.Pool = Depends(pool_dependency)) -> FleetReportOut:
    now = datetime.now(timezone.utc)
    counts = await pool.fetch("SELECT status, COUNT(*)::int AS count FROM vehicles GROUP BY status")
    total_vehicles = sum(row["count"] for row in counts)

    rows = await pool.fetch(
        """
        SELECT v.id AS vehicle_id, v.plate_number, v.status,
               p.lat, p.lng, p.speed_kph, p.recorded_at
        FROM vehicles v
        LEFT JOIN vehicle_positions p ON p.vehicle_id = v.id
        ORDER BY v.plate_number
        LIMIT 200
        """
    )
    positions: list[FleetVehicle] = []
    moving = 0
    stale = 0
    for row in rows:
        age = (
            int((now - row["recorded_at"]).total_seconds()) if row["recorded_at"] is not None else None
        )
        is_moving = bool(row["speed_kph"] is not None and float(row["speed_kph"]) > 3)
        if is_moving:
            moving += 1
        if age is None or age > 600:
            stale += 1
        positions.append(
            FleetVehicle(
                vehicle_id=row["vehicle_id"],
                plate_number=row["plate_number"],
                status=row["status"],
                lat=float(row["lat"]) if row["lat"] is not None else None,
                lng=float(row["lng"]) if row["lng"] is not None else None,
                speed_kph=float(row["speed_kph"]) if row["speed_kph"] is not None else None,
                recorded_at=row["recorded_at"],
                age_seconds=age,
                moving=is_moving,
            )
        )

    events_last_hour = int(
        await pool.fetchval(
            "SELECT COUNT(*) FROM tracking_events WHERE received_at > now() - interval '1 hour'"
        )
        or 0
    )
    delayed_shipments = int(
        await pool.fetchval(
            "SELECT COUNT(*) FROM shipments WHERE is_delayed = true AND status NOT IN ('delivered','cancelled')"
        )
        or 0
    )
    avg_speed = await pool.fetchval(
        """
        SELECT AVG(speed_kph) FROM vehicle_positions
        WHERE recorded_at > now() - interval '15 minutes'
        """
    )

    return FleetReportOut(
        generated_at=now,
        vehicles={row["status"]: row["count"] for row in counts},
        total_vehicles=total_vehicles,
        moving_vehicles=moving,
        idle_vehicles=max(0, total_vehicles - moving),
        stale_positions=stale,
        events_last_hour=events_last_hour,
        delayed_shipments=delayed_shipments,
        average_speed_kph=round(float(avg_speed), 1) if avg_speed is not None else 0.0,
        positions=positions,
    )
