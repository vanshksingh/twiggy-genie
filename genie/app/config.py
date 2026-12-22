from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class GenieSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    twiggy_backend_url: str = "http://127.0.0.1:8000"
    llm_provider: str = "ollama"  # "ollama" | "openai"
    llm_base_url: str = "http://127.0.0.1:11434"
    llm_model: str = "qwen2.5:3b"
    llm_api_key: str = ""
    llm_reasoning_effort: str = ""  # e.g. "none" for gpt-6-luna / gpt-5.6-luna tool calling
    stt_model: str = "gpt-4o-mini-transcribe"
    tts_model: str = "gpt-4o-mini-tts"
    tts_voice: str = "cedar"
    realtime_model: str = "gpt-realtime-mini"
    tts_instructions: str = (
        "Warm, upbeat, playful food-ordering genie. "
        "Speak clearly at a brisk pace and pronounce Indian dish names naturally."
    )
    cors_origins: str = "*"
    max_tool_turns: int = 10


@lru_cache
def get_settings() -> GenieSettings:
    return GenieSettings()
