from __future__ import annotations

import re
from typing import Any

# Multi-word phrase rules (checked FIRST because negations & idioms flip meaning!)
_NEGATED_SPICE_RE = re.compile(
    r"\b(?:(?:jyada|zyada|bahut|too|no|bina|kam|without)\s+(?:mirchi|teekha|tikha|spicy|masala)"
    r"|(?:mirchi|teekha|tikha|spicy|masala)\s+(?:mat|nahi|nhi|kam|na))\b",
    re.IGNORECASE,
)
_HIGH_SPICE_RE = re.compile(
    r"\b(?:bahut|jyada|zyada|ekdam|full|extra|very)\s+(?:teekha|tikha|spicy|mirchi|masaledar|hot)\b",
    re.IGNORECASE,
)
_MILD_RE = re.compile(
    r"\b(?:halka|halki|fika|feeka|mild|light|sada|sadha|soothing|gentle|bachhon?\s+ke\s+liye|kids?)\b",
    re.IGNORECASE,
)
_JAIN_RE = re.compile(
    r"\b(?:jain|bina\s+pya?z(?:\s+(?:aur|and|ke)\s+la?hsun)?|without\s+onion(?:\s+and\s+garlic)?|no\s+onion(?:\s+garlic)?|satvik|sattvik)\b",
    re.IGNORECASE,
)
_VEG_RE = re.compile(
    r"\b(?:shakahari|pure\s+veg|veg\s+only|sirf\s+veg|vegetarian|veg|ghasphoos)\b",
    re.IGNORECASE,
)
_NONVEG_RE = re.compile(
    r"\b(?:non\s*-?\s*veg|mansahari|chicken|murga|murgi|mutton|gosht|machli|machhli|fish|prawn|jhinga)\b",
    re.IGNORECASE,
)
_FAST_RE = re.compile(
    r"\b(?:jaldi|turant|fatafat|abhi|fast|quick|asap|bhukh\s+lagi|bhookh\s+lagi|starving)\b",
    re.IGNORECASE,
)
_CHEAP_RE = re.compile(
    r"\b(?:sasta|saste|sasti|budget|cheap|affordable|pocket\s+friendly|kam\s+daam|kam\s+price)\b",
    re.IGNORECASE,
)

# Price patterns: "300 ke andar", "under ₹300", "max 250", "200 tak", "350 se kam", "rs 400 ke niche"
_PRICE_PATTERNS = [
    re.compile(r"\b(?:under|below|max|within|upto|up\s+to|neeche|niche|kam)\s*(?:rs\.?|inr|₹)?\s*(\d{2,4})\b", re.IGNORECASE),
    re.compile(r"(?:rs\.?|inr|₹)?\s*(\d{2,4})\s*(?:rs\.?|rupaye|rupees|bucks)?\s*(?:ke\s+andar|se\s+kam|tak|ke\s+neeche|ke\s+niche|max)\b", re.IGNORECASE),
]

# ETA patterns: "25 min mein", "under 30 minutes", "30 mins tak", "aadhe ghante mein"
_ETA_RE = re.compile(
    r"\b(?:under|within|in|max)?\s*(\d{1,2})\s*(?:min|mins|minute|minutes)\s*(?:mein|me|tak|andar)?\b",
    re.IGNORECASE,
)
_HALF_HOUR_RE = re.compile(r"\b(?:aadhe?|adhe?)\s+ghante?\b", re.IGNORECASE)

# Quantity extraction (Hinglish & English numbers)
_QTY_WORDS: dict[str, int] = {
    "ek": 1, "one": 1, "single": 1, "a": 1,
    "do": 2, "two": 2, "double": 2, "pair": 2,
    "teen": 3, "three": 3,
    "chaar": 4, "char": 4, "four": 4,
    "paanch": 5, "panch": 5, "five": 5,
    "chhe": 6, "che": 6, "six": 6,
    "saat": 7, "seven": 7,
    "aath": 8, "eight": 8,
    "nau": 9, "nine": 9,
    "das": 10, "ten": 10,
}
_QTY_NUM_RE = re.compile(r"\b(\d{1,2})\s*(?:plates?|pieces?|pcs?|items?|orders?|biryanis?|dosas?|burgers?|pizzas?)?\b", re.IGNORECASE)
_QTY_FOR_TWO_RE = re.compile(r"\b(?:for\s+two|do\s+logon?\s+ke\s+liye|hum\s+do|2\s+logon?)\b", re.IGNORECASE)

# Allergen synonyms (English + Hindi/Hinglish)
_ALLERGEN_PATTERNS: dict[str, re.Pattern[str]] = {
    "peanut": re.compile(r"\b(?:peanuts?|moongfali|mungfali|singdana|groundnuts?)\b", re.IGNORECASE),
    "dairy": re.compile(r"\b(?:dairy|milk|doodh|dudh|lactose|butter|cheese|cream|ghee)\b", re.IGNORECASE),
    "gluten": re.compile(r"\b(?:gluten|wheat|gehun|gehu|maida|atta)\b", re.IGNORECASE),
    "soy": re.compile(r"\b(?:soy|soya|soybean|tofu)\b", re.IGNORECASE),
    "shellfish": re.compile(r"\b(?:shellfish|prawn|prawns|jhinga|shrimp|crab|kekda|lobster)\b", re.IGNORECASE),
    "tree_nut": re.compile(r"\b(?:tree\s*nuts?|kaju|cashew|badam|almond|pista|pistachio|akhrot|walnut|nuts?)\b", re.IGNORECASE),
    "egg": re.compile(r"\b(?:eggs?|anda|andaa|ande)\b", re.IGNORECASE),
}
_AVOID_WORDS_RE = re.compile(r"\b(?:no|without|bina|nahi|nhi|mat|allergic\s+to|allergy|avoid|free|hatake|hata\s+ke)\b", re.IGNORECASE)

# Action intent hints (helps genie/ know what the user wants to do!)
_INTENT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("cancel", re.compile(r"\b(?:cancel|band\s+kar|hata\s+de|radd)\b", re.IGNORECASE)),
    ("track", re.compile(r"\b(?:track|kaha[n]?\s+pahun?ch|status|kahan\s+hai|kitni\s+der|where\s+is)\b", re.IGNORECASE)),
    ("increment_cart", re.compile(r"\b(?:ek\s+aur|aur\s+ek|make\s+it\s+two|do\s+kar\s+do|double\s+kar|one\s+more|add\s+one\s+more)\b", re.IGNORECASE)),
    ("swap", re.compile(r"\b(?:swap|replace|badal\s+do|change\s+kar|iski\s+jagah|instead\s+of)\b", re.IGNORECASE)),
    ("confirm_order", re.compile(r"\b(?:order\s+kar\s+do|place\s+kar|pack\s+kar\s+do|confirm|bhej\s+do|haan|ha[an]?\s+kar\s+do)\b", re.IGNORECASE)),
    ("view_cart", re.compile(r"\b(?:cart\s+dikhao|view\s+cart|kya\s+add\s+kiya|mera\s+cart|total\s+kitna)\b", re.IGNORECASE)),
]

# Dish & cuisine dictionary (Hinglish + common spelling variants -> catalog terms)
_TERM_TO_ENGLISH: dict[str, str] = {
    "meetha": "Desserts",
    "mithai": "Desserts",
    "meethi": "Desserts",
    "sweet": "Desserts",
    "dessert": "Desserts",
    "icecream": "Desserts",
    "kheer": "Desserts",
    "halwa": "Desserts",
    "gulabjamun": "Desserts",
    "rasmalai": "Desserts",
    "chai": "Chai",
    "nashta": "South Indian",
    "nasta": "South Indian",
    "breakfast": "South Indian",
    "dosa": "Dosa",
    "idli": "Idli",
    "vada": "Vada",
    "upma": "Upma",
    "uttapam": "Uttapam",
    "southindian": "South Indian",
    "northindian": "North Indian",
    "punjabi": "North Indian",
    "murga": "Chicken",
    "murgi": "Chicken",
    "murgh": "Chicken",
    "kukkut": "Chicken",
    "chicken": "Chicken",
    "machli": "Seafood",
    "machhli": "Seafood",
    "fish": "Seafood",
    "seafood": "Seafood",
    "jhinga": "Prawn",
    "prawn": "Prawn",
    "prawns": "Prawn",
    "anda": "Egg",
    "andaa": "Egg",
    "ande": "Egg",
    "egg": "Egg",
    "paneer": "Paneer",
    "dal": "Dal",
    "daal": "Dal",
    "chole": "Chole",
    "rajma": "Rajma",
    "roti": "Roti",
    "naan": "Naan",
    "paratha": "Paratha",
    "chawal": "Rice",
    "rice": "Rice",
    "pulao": "Pulao",
    "biryani": "Biryani",
    "biriyani": "Biryani",
    "bryani": "Biryani",
    "chinese": "Chinese",
    "noodles": "Chinese",
    "chowmein": "Chinese",
    "manchurian": "Chinese",
    "momos": "Chinese",
    "momo": "Chinese",
    "friedrice": "Fried Rice",
    "chaat": "Street Food",
    "chat": "Street Food",
    "panipuri": "Pani Puri",
    "golgappa": "Pani Puri",
    "pavbhaji": "Pav Bhaji",
    "samosa": "Samosa",
    "streetfood": "Street Food",
    "healthy": "Healthy",
    "salad": "Healthy",
    "diet": "Healthy",
    "khana": "",
    "bhojan": "",
}

_HINGLISH_MARKERS = {
    "teekha", "tikha", "mirchi", "masaledar", "chatpata", "jhakaas",
    "halka", "halki", "fika", "feeka", "sada", "sadha", "shakahari", "mansahari",
    "jaldi", "turant", "fatafat", "sasta", "saste", "sasti", "andar", "neeche", "niche",
    "bina", "pyaz", "pyaaz", "lahsun", "lehsun", "meetha", "mithai", "meethi",
    "nashta", "nasta", "khana", "bhojan", "murga", "murgi", "machli", "machhli",
    "jhinga", "anda", "andaa", "ande", "chawal", "moongfali", "mungfali", "kaju",
    "badam", "doodh", "dudh", "mat", "nahi", "nhi", "chahiye", "kar", "karo", "dikhao",
    "aur", "ek", "yaar", "bhai", "bhookh", "bhukh", "logon", "satvik", "golgappa",
}


def _detect_avoided_allergens(lower: str) -> list[str]:
    """Detect allergens mentioned in a negated/allergy clause (e.g. 'bina moongfali', 'no kaju')."""
    if not _AVOID_WORDS_RE.search(lower):
        return []
    found: list[str] = []
    # Keep "aur"/"and" inside a negation phrase ("bina moongfali aur kaju"), split on punctuation/contrast words.
    clauses = re.split(r"[,.;!?\n]+|\b(?:but|par|lekin)\b", lower)
    for clause in clauses:
        if not _AVOID_WORDS_RE.search(clause):
            continue
        for allergen, pat in _ALLERGEN_PATTERNS.items():
            if pat.search(clause) and allergen not in found:
                found.append(allergen)
    return found


def _extract_quantity(lower: str, tokens: list[str]) -> int | None:
    if _QTY_FOR_TWO_RE.search(lower):
        return 2
    for t in tokens:
        if t in _QTY_WORDS and t != "a":
            return _QTY_WORDS[t]
    m = _QTY_NUM_RE.search(lower)
    if m:
        val = int(m.group(1))
        # Avoid mistaking prices (e.g. "300") or ETA minutes (e.g. "30 min") as quantity
        if 1 <= val <= 25 and not re.search(rf"\b{val}\s*(?:min|mins|minute|minutes|rs|rupaye|tak|ke\s+andar)\b", lower):
            return val
    return None


def _detect_action_intent(lower: str) -> str:
    for intent_name, pat in _INTENT_PATTERNS:
        if pat.search(lower):
            return intent_name
    return "search_or_order"


def normalize_hinglish_query(text: str) -> dict[str, Any]:
    """Extract rich structured filters, negated allergens, quantity & action intent from Hinglish/English."""
    raw = (text or "").strip()
    lower = raw.lower()
    tokens = re.findall(r"[a-z]+", lower)
    token_set = set(tokens)

    filters: dict[str, Any] = {}
    matched_terms: list[str] = []

    # 1. Spice (check NEGATION first so "mirchi mat" doesn't turn into min_spice=3!)
    if _NEGATED_SPICE_RE.search(lower):
        filters["max_spice"] = 2
        matched_terms.append("mild(negated_spice)")
    elif _HIGH_SPICE_RE.search(lower):
        filters["min_spice"] = 4
        matched_terms.append("extra_spicy")
    elif token_set.intersection({"teekha", "tikha", "mirchi", "masaledar", "chatpata", "jhakaas", "spicy"}):
        filters["min_spice"] = 3
        matched_terms.append("spicy")
    elif _MILD_RE.search(lower):
        filters["max_spice"] = 2
        matched_terms.append("mild")

    # 2. Diet
    if _JAIN_RE.search(lower):
        filters["jain_only"] = True
        filters["veg_only"] = True
        matched_terms.append("jain")
    elif _VEG_RE.search(lower) and not _NONVEG_RE.search(lower):
        filters["veg_only"] = True
        matched_terms.append("veg")

    # 3. Allergens (clause-aware negation so "no moongfali, egg biryani chahiye" stays exact!)
    excluded_allergens = _detect_avoided_allergens(lower)
    if excluded_allergens:
        filters["exclude_allergens"] = excluded_allergens
        matched_terms.extend(f"no_{a}" for a in excluded_allergens)

    # 4. Budget / price
    for pat in _PRICE_PATTERNS:
        pm = pat.search(lower)
        if pm:
            filters["max_price"] = int(pm.group(1))
            matched_terms.append(f"max_price:{filters['max_price']}")
            break
    if "max_price" not in filters and _CHEAP_RE.search(lower):
        filters["max_price"] = 250
        matched_terms.append("budget")

    # 5. ETA / delivery speed
    eta_m = _ETA_RE.search(lower)
    if eta_m:
        filters["max_eta_minutes"] = int(eta_m.group(1))
        matched_terms.append(f"max_eta:{filters['max_eta_minutes']}")
    elif _HALF_HOUR_RE.search(lower) or _FAST_RE.search(lower):
        filters["max_eta_minutes"] = 30
        matched_terms.append("fast_eta")

    # 6. Quantity & action intent
    quantity = _extract_quantity(lower, tokens)
    action_intent = _detect_action_intent(lower)

    # 7. Dish / cuisine keyword hints (skip terms that were negated as allergens)
    excluded_set = set(excluded_allergens)
    english_hints: list[str] = []
    for t in tokens:
        if t in _TERM_TO_ENGLISH:
            mapped = _TERM_TO_ENGLISH[t]
            if not mapped:
                continue
            if mapped.lower() in excluded_set or (t in {"jhinga", "prawn", "prawns"} and "shellfish" in excluded_set):
                continue
            if mapped not in english_hints:
                english_hints.append(mapped)
                matched_terms.append(f"{t}->{mapped}")

    is_hinglish = bool(token_set.intersection(_HINGLISH_MARKERS))

    return {
        "original": raw,
        "is_hinglish": is_hinglish,
        "action_intent": action_intent,
        "quantity": quantity,
        "normalized_query": english_hints[0] if english_hints else None,
        "hints": english_hints,
        "filters": filters,
        "matched_terms": matched_terms,
    }
