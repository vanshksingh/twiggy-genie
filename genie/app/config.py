from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class GenieSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    twiggy_backend_url: str = "http://127.0.0.1:8000"
    llm_provider: str = "ollama"  # "ollama" | "openai"
    llm_base_url: str = "http://127.0.0.1:11434"
    llm_model: str = "qwen2.5:3b"
    llm_api_key: str = ""
    cors_origins: str = "*"
    max_tool_turns: int = 10


@lru_cache
def get_settings() -> GenieSettings:
    return GenieSettings()
