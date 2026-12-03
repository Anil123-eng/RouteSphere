from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env", "../../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = (
        "postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere"
    )
    tracking_api_key: str = "dev-tracking-key-change-me"
    service_name: str = "routesphere-tracking"
    log_level: str = "INFO"
    max_event_age_days: int = 30
    max_future_skew_minutes: int = 5
    max_plausible_speed_kph: float = 200.0
    max_implied_speed_kph: float = 250.0
    max_accuracy_m: float = 2000.0


@lru_cache
def get_settings() -> Settings:
    return Settings()
