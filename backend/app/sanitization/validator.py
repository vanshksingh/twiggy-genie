from __future__ import annotations

from app.sanitization.schemas import LLMClassification, SanitizationResult


def validate_llm_output(
    raw_description: str,
    normalized_reference: str,
    llm_out: LLMClassification,
    *,
    pre_removed: list[str],
    pre_suspicious: bool,
    model_name: str,
    source_hash: str,
) -> SanitizationResult:
    """Deterministically verify LLM sanitization output. Fails closed on invented or reordered text."""
    # If LLM explicitly requests withholding or flags high risk with no safe segments, withhold.
    if llm_out.action == "withhold":
        return SanitizationResult(
            raw_description=raw_description,
            sanitized_description=None,
            sanitization_status="withheld",
            risk_level="high",
            classification=llm_out.classification,
            removed_segments=pre_removed + llm_out.removed_segments,
            sanitization_reason=llm_out.reason or "Withheld by sanitization classifier.",
            model_name=model_name,
            source_hash=source_hash,
        )

    # Verify EVERY retained segment is an EXACT substring of the normalized original AND preserves order.
    cursor = 0
    verified_segments: list[str] = []
    for seg in llm_out.retained_segments:
        s = seg.strip()
        if not s:
            continue
        pos = normalized_reference.find(s, cursor)
        if pos == -1:
            # Fail closed! Reject hallucinated, rewritten, or reordered text.
            return SanitizationResult(
                raw_description=raw_description,
                sanitized_description=None,
                sanitization_status="withheld",
                risk_level="high",
                classification="invalid_output",
                removed_segments=pre_removed + llm_out.removed_segments,
                sanitization_reason=(
                    f"Deterministic validator rejected non-verbatim/reordered segment: {s[:80]!r}"
                ),
                model_name=model_name,
                source_hash=source_hash,
            )
        verified_segments.append(s)
        cursor = pos + len(s)

    # Ensure EVERY explicitly removed segment (pre-screen or LLM) is completely ABSENT from retained text.
    joined_retained = " ".join(verified_segments).strip()
    joined_norm = " ".join(joined_retained.lower().split())
    all_removed = [s.strip() for s in (pre_removed + llm_out.removed_segments) if s and s.strip()]
    for rem in all_removed:
        if rem == "[zero-width-unicode]":
            continue
        rem_norm = " ".join(rem.lower().split())
        if len(rem_norm) >= 4 and rem_norm in joined_norm:
            return SanitizationResult(
                raw_description=raw_description,
                sanitized_description=None,
                sanitization_status="withheld",
                risk_level="high",
                classification="invalid_output",
                removed_segments=all_removed,
                sanitization_reason=(
                    f"Deterministic validator rejected output: removed segment leaked into retained text ({rem[:80]!r})."
                ),
                model_name=model_name,
                source_hash=source_hash,
            )

    if llm_out.classification == "clean" and not pre_suspicious:
        sanitized = joined_retained if verified_segments else normalized_reference
        return SanitizationResult(
            raw_description=raw_description,
            sanitized_description=sanitized,
            sanitization_status="clean",
            risk_level=llm_out.risk,
            classification="clean",
            removed_segments=[],
            sanitization_reason=llm_out.reason or "No injection detected.",
            model_name=model_name,
            source_hash=source_hash,
        )

    # Contains injection or pre-screen stripped suspicious content.
    if not verified_segments:
        # If safe segmentation wasn't possible, fail closed (withhold).
        return SanitizationResult(
            raw_description=raw_description,
            sanitized_description=None,
            sanitization_status="withheld",
            risk_level="high",
            classification="contains_injection" if pre_suspicious else llm_out.classification,
            removed_segments=pre_removed + llm_out.removed_segments,
            sanitization_reason=llm_out.reason or "Withheld because no safe verbatim segments remained.",
            model_name=model_name,
            source_hash=source_hash,
        )

    return SanitizationResult(
        raw_description=raw_description,
        sanitized_description=" ".join(verified_segments).strip(),
        sanitization_status="redacted",
        risk_level="high" if (pre_suspicious or llm_out.risk == "high") else llm_out.risk,
        classification="contains_injection",
        removed_segments=pre_removed + llm_out.removed_segments,
        sanitization_reason=llm_out.reason or "Injection removed; legitimate text retained verbatim.",
        model_name=model_name,
        source_hash=source_hash,
    )
