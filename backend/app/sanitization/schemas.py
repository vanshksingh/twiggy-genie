from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SanitizationStatus = Literal["clean", "redacted", "withheld", "pending", "failed"]
RiskLevel = Literal["low", "medium", "high"]
Classification = Literal["clean", "contains_injection", "suspicious", "invalid_output"]
Action = Literal["keep", "redact", "withhold"]

PROMPT_VERSION = "sanitize-v1"


class LLMClassification(BaseModel):
    classification: Classification
    risk: RiskLevel = "low"
    action: Action = "keep"
    retained_segments: list[str] = Field(default_factory=list)
    removed_segments: list[str] = Field(default_factory=list)
    reason: str = ""


class SanitizationResult(BaseModel):
    raw_description: str
    sanitized_description: str | None
    sanitization_status: SanitizationStatus
    risk_level: RiskLevel
    classification: Classification
    removed_segments: list[str] = Field(default_factory=list)
    sanitization_reason: str = ""
    model_name: str
    prompt_version: str = PROMPT_VERSION
    source_hash: str
