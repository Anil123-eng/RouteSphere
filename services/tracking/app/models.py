from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pydantic.alias_generators import to_camel

from .config import get_settings


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        allow_inf_nan=False,
    )


class TrackingEventIn(CamelModel):
    event_id: UUID
    vehicle_id: UUID
    driver_id: UUID | None = None
    shipment_id: UUID | None = None
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    speed_kph: float = Field(default=0, ge=0, le=400)
    heading_deg: float | None = Field(default=None, ge=0, lt=360)
    accuracy_m: float | None = Field(default=None, ge=0, le=10000)
    recorded_at: datetime
    source: Literal["gps_device", "mobile_app", "simulated", "manual"] = "simulated"

    @field_validator("recorded_at")
    @classmethod
    def validate_recorded_at(cls, value: datetime) -> datetime:
        settings = get_settings()
        if value.tzinfo is None:
            raise ValueError("recordedAt must include a timezone offset")
        now = datetime.now(timezone.utc)
        if value > now + timedelta(minutes=settings.max_future_skew_minutes):
            raise ValueError("recordedAt cannot be more than 5 minutes in the future")
        if value < now - timedelta(days=settings.max_event_age_days):
            raise ValueError("recordedAt is older than the accepted replay window")
        return value.astimezone(timezone.utc)


class AnomalyInfo(CamelModel):
    reason: str
    detail: str


class IngestResponse(CamelModel):
    event_id: UUID
    accepted: bool
    duplicate: bool
    projection_updated: bool
    latest_recorded_at: datetime | None = None
    anomaly: AnomalyInfo | None = None


class PositionOut(CamelModel):
    vehicle_id: UUID
    event_id: UUID
    lat: float
    lng: float
    speed_kph: float
    heading_deg: float | None
    accuracy_m: float | None
    recorded_at: datetime
    plate_number: str | None = None
    age_seconds: int | None = None


class EtaOut(CamelModel):
    shipment_id: UUID
    status: str
    distance_km: float
    eta_minutes: int
    estimated_arrival: datetime
    late: bool
    confidence: Literal["low", "medium", "high"]
    average_speed_kph: float
    position_recorded_at: datetime
    provider: str = "routesphere-tracking"


class FleetVehicle(CamelModel):
    vehicle_id: UUID
    plate_number: str
    status: str
    lat: float | None
    lng: float | None
    speed_kph: float | None
    recorded_at: datetime | None
    age_seconds: int | None
    moving: bool


class FleetReportOut(CamelModel):
    generated_at: datetime
    vehicles: dict[str, int]
    total_vehicles: int
    moving_vehicles: int
    idle_vehicles: int
    stale_positions: int
    events_last_hour: int
    delayed_shipments: int
    average_speed_kph: float
    positions: list[FleetVehicle]
