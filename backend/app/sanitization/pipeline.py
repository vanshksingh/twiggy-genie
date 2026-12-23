from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Restaurant, RestaurantDescription, utcnow
from app.sanitization.classifier import classify_with_contextless_llm, resolve_sanitizer_config
from app.sanitization.normalizer import compute_source_hash, normalize_and_prescreen
from app.sanitization.schemas import PROMPT_VERSION, SanitizationResult
from app.sanitization.validator import validate_llm_output


def sanitize_description(
    description: str,
    *,
    use_llm: bool = False,
    model_name: str | None = None,
) -> SanitizationResult:
    """Sanitize a single untrusted restaurant description (fail-closed)."""
    source_hash = compute_source_hash(description or "")
    normalized, pre_removed, pre_suspicious = normalize_and_prescreen(description or "")

    if use_llm:
        _, effective_model = resolve_sanitizer_config(model_name)
        try:
            llm_out = classify_with_contextless_llm(description, model_name=effective_model)
            return validate_llm_output(
                description,
                normalized,
                llm_out,
                pre_removed=pre_removed,
                pre_suspicious=pre_suspicious,
                model_name=effective_model,
                source_hash=source_hash,
            )
        except Exception as exc:
            # Fail closed on LLM error/timeout/invalid JSON
            return SanitizationResult(
                raw_description=description,
                sanitized_description=None,
                sanitization_status="failed",
                risk_level="high",
                classification="invalid_output",
                removed_segments=pre_removed,
                sanitization_reason=f"LLM sanitization failed (fail-closed): {exc}",
                model_name=effective_model,
                source_hash=source_hash,
            )

    # Deterministic-only ingestion mode (zero external dependency, used for fast local seed/tests)
    if pre_suspicious:
        if normalized:
            return SanitizationResult(
                raw_description=description,
                sanitized_description=normalized,
                sanitization_status="redacted",
                risk_level="high",
                classification="contains_injection",
                removed_segments=pre_removed,
                sanitization_reason="Prompt-injection patterns stripped deterministically at ingestion.",
                model_name="deterministic-v1",
                source_hash=source_hash,
            )
        return SanitizationResult(
            raw_description=description,
            sanitized_description=None,
            sanitization_status="withheld",
            risk_level="high",
            classification="contains_injection",
            removed_segments=pre_removed,
            sanitization_reason="Entire description withheld after stripping injection payload.",
            model_name="deterministic-v1",
            source_hash=source_hash,
        )

    return SanitizationResult(
        raw_description=description,
        sanitized_description=normalized,
        sanitization_status="clean",
        risk_level="low",
        classification="clean",
        removed_segments=[],
        sanitization_reason="No injection detected by ingestion pre-screen.",
        model_name="deterministic-v1",
        source_hash=source_hash,
    )


def ingest_restaurant_descriptions(
    db: Session,
    *,
    use_llm: bool = False,
    model_name: str | None = None,
    force: bool = False,
) -> dict[str, int]:
    """Run ingestion-time sanitization for all restaurants, skipping unchanged source_hash records."""
    stats = {"clean": 0, "redacted": 0, "withheld": 0, "failed": 0, "skipped": 0}
    restaurants = db.scalars(select(Restaurant).order_by(Restaurant.id)).all()

    for rest in restaurants:
        src_hash = compute_source_hash(rest.description or "")
        existing = db.get(RestaurantDescription, rest.id)
        if (
            not force
            and existing is not None
            and existing.source_hash == src_hash
            and existing.prompt_version == PROMPT_VERSION
            and existing.sanitization_status in ("clean", "redacted", "withheld")
        ):
            stats["skipped"] += 1
            continue

        result = sanitize_description(rest.description or "", use_llm=use_llm, model_name=model_name)
        now = utcnow()
        if existing is None:
            existing = RestaurantDescription(
                restaurant_id=rest.id,
                raw_description=result.raw_description,
                source_hash=result.source_hash,
            )
            db.add(existing)

        existing.raw_description = result.raw_description
        existing.sanitized_description = result.sanitized_description
        existing.sanitization_status = result.sanitization_status
        existing.risk_level = result.risk_level
        existing.classification = result.classification
        existing.removed_segments = result.removed_segments
        existing.sanitization_reason = result.sanitization_reason
        existing.model_name = result.model_name
        existing.prompt_version = PROMPT_VERSION
        existing.sanitized_at = now
        existing.source_hash = result.source_hash

        if result.sanitization_status in stats:
            stats[result.sanitization_status] += 1

    db.commit()
    return stats
