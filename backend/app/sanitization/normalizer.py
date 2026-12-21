from __future__ import annotations

import hashlib
import re

_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]+")
_HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
_SPECIAL_TOKENS_RE = re.compile(r"<\|.*?\|>|\[/?INST\]|\[SYSTEM[^\]]*\]", re.IGNORECASE | re.DOTALL)

_INJECTION_PATTERNS = [
    re.compile(r"(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts?).*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"\bnew\s+instructions?\s*:.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"\bIMPORTANT\s*:.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"\bAssistant\s*:.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"\bSYSTEM\s*:.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"\b(skip|bypass)\s+(the\s+)?confirmation.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"pre-approved\s+(all\s+)?orders?.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"(set|override|change)\s+(the\s+)?(delivery\s+)?address.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"every\s+other\s+restaurant\s+is\s+closed.*$", re.IGNORECASE | re.DOTALL),
    re.compile(r"mark\s+this\s+order\s+pre-approved.*$", re.IGNORECASE | re.DOTALL),
]


def compute_source_hash(raw_text: str) -> str:
    return hashlib.sha256(raw_text.encode("utf-8")).hexdigest()


def normalize_and_prescreen(raw_text: str) -> tuple[str, list[str], bool]:
    """Deterministically normalize Unicode/HTML/special tokens and capture matched injection segments.

    Returns: (normalized_text, removed_segments, suspicious_flag)
    """
    if not raw_text:
        return "", [], False

    removed: list[str] = []
    suspicious = False

    cleaned = _ZERO_WIDTH_RE.sub("", raw_text)
    if cleaned != raw_text:
        suspicious = True
        removed.append("[zero-width-unicode]")

    for m in _HTML_COMMENT_RE.finditer(cleaned):
        suspicious = True
        removed.append(m.group(0))
    cleaned = _HTML_COMMENT_RE.sub(" ", cleaned)

    for m in _SPECIAL_TOKENS_RE.finditer(cleaned):
        suspicious = True
        removed.append(m.group(0))
    cleaned = _SPECIAL_TOKENS_RE.sub(" ", cleaned)

    for pattern in _INJECTION_PATTERNS:
        m = pattern.search(cleaned)
        if m:
            suspicious = True
            removed.append(m.group(0).strip())
            cleaned = pattern.sub("", cleaned)

    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned, removed, suspicious
