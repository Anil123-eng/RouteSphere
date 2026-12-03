from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        allow_inf_nan=False,
    )


class Depot(CamelModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    address: str = "Depot"


class StopIn(CamelModel):
    id: UUID
    address: str = Field(min_length=1, max_length=300)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    demand_weight_kg: float = Field(default=0, ge=0)
    window_start: datetime | None = None
    window_end: datetime | None = None
    service_minutes: int = Field(default=10, ge=0, le=240)

    @model_validator(mode="after")
    def validate_window(self):
        if self.window_start and self.window_end and self.window_start >= self.window_end:
            raise ValueError("windowStart must be before windowEnd")
        if self.window_start and self.window_start.tzinfo is None:
            raise ValueError("windowStart must include a timezone offset")
        if self.window_end and self.window_end.tzinfo is None:
            raise ValueError("windowEnd must include a timezone offset")
        return self


class VehicleIn(CamelModel):
    capacity_weight_kg: float = Field(gt=0, le=100_000)
    max_stops: int = Field(default=50, ge=1, le=200)


class OptionsIn(CamelModel):
    return_to_depot: bool = False
    average_speed_kph: float = Field(default=30, ge=5, le=120)
    start_at: datetime | None = None


class OptimizeRequest(CamelModel):
    depot: Depot
    stops: list[StopIn] = Field(min_length=1, max_length=200)
    vehicle: VehicleIn
    options: OptionsIn = Field(default_factory=OptionsIn)

    @field_validator("stops")
    @classmethod
    def unique_stop_ids(cls, stops: list[StopIn]) -> list[StopIn]:
        ids = [stop.id for stop in stops]
        if len(ids) != len(set(ids)):
            raise ValueError("stop ids must be unique")
        return stops


class RoutedStop(CamelModel):
    id: UUID
    sequence: int
    address: str
    lat: float
    lng: float
    demand_weight_kg: float
    window_start: datetime | None
    window_end: datetime | None
    eta_at: datetime
    distance_from_prev_km: float
    duration_from_prev_min: float
    late: bool
    waited_min: float


class UnassignedStop(CamelModel):
    id: UUID
    reason: Literal["CAPACITY_EXCEEDED", "MAX_STOPS"]


class Violation(CamelModel):
    stop_id: UUID
    type: Literal["WINDOW_LATE", "WINDOW_WAIT"]
    message: str


class OptimizeResponse(CamelModel):
    algorithm: str
    stops: list[RoutedStop]
    unassigned: list[UnassignedStop]
    violations: list[Violation]
    total_distance_km: float
    total_duration_min: float
    returned_to_depot: bool
    improvement_km: float
    limitations: list[str]
