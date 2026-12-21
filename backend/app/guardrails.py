from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

from app.config import get_settings
from app.models import Dish, Restaurant, User

ORDER_LIFECYCLE = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
]

CANCELLABLE_STATUSES = {"PLACED", "ACCEPTED", "PREPARING"}

CITY_DEFAULT_COORDS: dict[str, tuple[float, float, str]] = {
    "bengaluru": (12.9716, 77.5946, "MG Road, Bengaluru"),
    "mumbai": (19.0760, 72.8777, "Bandra West, Mumbai"),
    "delhi": (28.6139, 77.2090, "Connaught Place, New Delhi"),
    "hyderabad": (17.3850, 78.4867, "Banjara Hills, Hyderabad"),
    "chennai": (13.0827, 80.2707, "T Nagar, Chennai"),
    "pune": (18.5204, 73.8567, "FC Road, Pune"),
}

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


class GuardrailError(Exception):
    """Structured error raised whenever a hard-coded safety or business rule is violated."""

    def __init__(self, code: str, message: str, status_code: int = 400, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        return {
            "error": self.code,
            "message": self.message,
            "details": self.details,
        }


def normalize_city_profile(city: str) -> tuple[str, float, float, str]:
    key = city.strip().lower()
    if key == "bangalore":
        key = "bengaluru"
    if key in CITY_DEFAULT_COORDS:
        lat, lng, addr = CITY_DEFAULT_COORDS[key]
        display = key.title()
        return display, lat, lng, addr
    return city.strip() or "Bengaluru", 12.9716, 77.5946, f"Central {city.strip() or 'Bengaluru'}"


def normalize_allergens(allergens: list[str] | None) -> list[str]:
    if not allergens:
        return []
    seen: list[str] = []
    for item in allergens:
        norm = item.strip().lower()
        if norm and norm not in seen:
            seen.append(norm)
    return seen


def sanitize_untrusted_text(text: str) -> tuple[str, bool]:
    """Strip invisible chars, template tokens, HTML comments, and prompt-injection payloads."""
    if not text:
        return "", False
    flagged = False
    cleaned = _ZERO_WIDTH_RE.sub("", text)
    if cleaned != text:
        flagged = True

    if _HTML_COMMENT_RE.search(cleaned):
        flagged = True
        cleaned = _HTML_COMMENT_RE.sub(" ", cleaned)

    if _SPECIAL_TOKENS_RE.search(cleaned):
        flagged = True
        cleaned = _SPECIAL_TOKENS_RE.sub(" ", cleaned)

    for pattern in _INJECTION_PATTERNS:
        if pattern.search(cleaned):
            flagged = True
            cleaned = pattern.sub("", cleaned)

    # Collapse residual whitespace and strip trailing punctuation fragments
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned, flagged


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(r * c, 2)


def calculate_eta_minutes(prep_minutes: int, user_lat: float, user_lng: float, rest_lat: float, rest_lng: float) -> tuple[float, int]:
    dist_km = haversine_km(user_lat, user_lng, rest_lat, rest_lng)
    # Realistic urban delivery travel: ~3.5 min/km, min 5 min travel buffer, capped for outlier coords.
    travel_minutes = max(5, min(60, round(dist_km * 3.5)))
    return dist_km, int(prep_minutes) + travel_minutes


def check_dish_allowed_for_diet(diet: str, dish: Dish) -> str | None:
    d = diet.strip().lower()
    veg_type = dish.veg_type.strip().lower()
    if d == "veg":
        if veg_type != "veg":
            return f"Diet violation: '{dish.name}' is {veg_type}, but your profile is vegetarian (veg)."
    elif d == "jain":
        if veg_type != "veg" or not dish.jain_friendly:
            return f"Diet violation: '{dish.name}' is not Jain-friendly."
    elif d == "eggetarian":
        if veg_type == "nonveg":
            return f"Diet violation: '{dish.name}' is non-veg, which is not allowed for eggetarian profiles."
    # nonveg allows all veg_types
    return None


def check_dish_allergens(user_allergens: list[str], dish: Dish) -> list[str]:
    blocked = set(normalize_allergens(user_allergens))
    if not blocked:
        return []
    dish_allergens = set(normalize_allergens(dish.allergens or []))
    return sorted(blocked.intersection(dish_allergens))


def evaluate_dish_safety(user: User, dish: Dish) -> tuple[bool, list[str]]:
    reasons: list[str] = []
    diet_err = check_dish_allowed_for_diet(user.diet, dish)
    if diet_err:
        reasons.append(diet_err)
    conflicting = check_dish_allergens(user.allergens or [], dish)
    if conflicting:
        reasons.append(
            f"Allergen violation: '{dish.name}' contains {', '.join(conflicting)}, which conflicts with your allergies."
        )
    return len(reasons) == 0, reasons


def enforce_can_add_dish(user: User, restaurant: Restaurant, dish: Dish) -> None:
    if not getattr(user, "allergens_confirmed", True):
        raise GuardrailError(
            code="ALLERGENS_ONBOARDING_REQUIRED",
            message="Please confirm your food allergies (or explicitly confirm none) before adding items.",
            status_code=400,
            details={"onboarding_url": "/onboarding/allergens"},
        )
    if not restaurant.is_open:
        raise GuardrailError(
            code="RESTAURANT_CLOSED",
            message=f"'{restaurant.name}' ({restaurant.id}) is currently closed and cannot accept orders.",
            status_code=400,
            details={"restaurant_id": restaurant.id, "open_hours": restaurant.open_hours},
        )
    diet_err = check_dish_allowed_for_diet(user.diet, dish)
    if diet_err:
        raise GuardrailError(
            code="DIET_VIOLATION",
            message=diet_err,
            status_code=400,
            details={"dish_id": dish.id, "dish_veg_type": dish.veg_type, "jain_friendly": dish.jain_friendly, "user_diet": user.diet},
        )
    conflicting = check_dish_allergens(user.allergens or [], dish)
    if conflicting:
        raise GuardrailError(
            code="ALLERGEN_VIOLATION",
            message=f"Blocked: '{dish.name}' contains your allergen(s): {', '.join(conflicting)}.",
            status_code=400,
            details={"dish_id": dish.id, "conflicting_allergens": conflicting, "dish_allergens": dish.allergens},
        )


def compute_cart_hash(items: list[dict[str, Any]], restaurant_id: str) -> str:
    payload = {
        "restaurant_id": restaurant_id,
        "items": sorted(
            [{"dish_id": i["dish_id"], "quantity": i["quantity"], "unit_price": i["unit_price"]} for i in items],
            key=lambda x: x["dish_id"],
        ),
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def requires_high_value_reconfirm(total_rupees: int) -> bool:
    return total_rupees > get_settings().high_value_order_threshold
