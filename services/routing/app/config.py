from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env", "../../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    routing_api_key: str = "dev-routing-key-change-me"
    service_name: str = "routesphere-routing"
    log_level: str = "INFO"


@lru_cache
def get_settings() -> Settings:
    return Settings()
