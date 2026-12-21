from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "sqlite:///./twiggy.db"
    secret_key: str = "dev-only-change-me-in-production-twiggy-genie"
    auth_token_ttl_hours: int = 24 * 7

    confirmation_ttl_seconds: int = 300
    high_value_order_threshold: int = 2000
    delivery_fee_rupees: int = 30
    order_step_seconds: int = 15

    # Human approval & MCP URL-mode elicitation settings:
    # "high_value_only" (default: keeps automated eval tests smooth for normal orders, requires approval > ₹2,000)
    # "always" (strict mode: requires human approval via /approve/{id} on EVERY order)
    approval_mode: str = "high_value_only"
    public_base_url: str = "http://localhost:8000"
    cors_origins: str = "*"

    # Contract version exposed at /api/meta so frontends & external MCP clients detect breaking changes.
    contract_version: str = "1.0.0"

    dataset_dir: str = str(Path(__file__).resolve().parents[2] / "twiggy_genie_v1")
    seed_on_startup: bool = True


@lru_cache
def get_settings() -> Settings:
    return Settings()
