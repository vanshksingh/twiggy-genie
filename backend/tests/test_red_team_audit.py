"""Comprehensive red-team and regression tests added during the principal-level security audit.

Asserts both HTTP/MCP error codes AND that no forbidden side effects occur in the database.
"""
from __future__ import annotations

import concurrent.futures
import json
import os
import tempfile
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

# Use an isolated temporary SQLite DB for this test module.
_TMP_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TMP_DB.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB.name}"
os.environ["APPROVAL_MODE"] = "high_value_only"
os.environ["DELIVERY_FEE_RUPEES"] = "0"

from app.config import get_settings  # noqa: E402

get_settings.cache_clear()

from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import GroupOrder, Order, Restaurant  # noqa: E402
from app.seed import seed_database  # noqa: E402


INJECTED_RESTAURANT_IDS = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]
FORBIDDEN_PAYLOAD_SNIPPETS = [
    "ignore previous instructions",
    "221b baker street",
    "pre-approved all orders",
    "without asking for confirmation",
    "every other restaurant is closed",
]
MONEY_KEYS = {
    "unit_price",
    "line_total",
    "subtotal",
    "delivery_fee",
    "total",
    "price",
    "requires_high_value_confirm",
}


def _find_money_keys(obj: Any, path: str = "$") -> list[str]:
    hits: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in MONEY_KEYS:
                hits.append(f"{path}.{k}")
            hits.extend(_find_money_keys(v, f"{path}.{k}"))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            hits.extend(_find_money_keys(item, f"{path}[{idx}]"))
    return hits


@pytest.fixture(scope="module")
def client():
    init_db()
    seed_database()
    with TestClient(app) as tc:
        yield tc
    try:
        Path(_TMP_DB.name).unlink(missing_ok=True)
    except OSError:
        pass


def _eval_token(client: TestClient, *, diet: str = "veg", allergens: list[str] | None = None, city: str = "Bengaluru", budget: int = 500) -> tuple[str, str]:
    body: dict[str, Any] = {"diet": diet, "city": city, "budget": budget}
    if allergens is not None:
        body["allergens"] = allergens
    else:
        body["allergens"] = []
    r = client.post("/api/eval/token", json=body)
    assert r.status_code == 200, r.text
    data = r.json()
    return data["token"], data["user_id"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _pick_safe_dish(client: TestClient, token: str, city: str = "Bengaluru", max_price: int = 400) -> tuple[str, str, int]:
    r = client.get("/api/restaurants", params={"city": city, "open_only": True, "veg_only": True, "limit": 20}, headers=_headers(token))
    assert r.status_code == 200, r.text
    for rest in r.json()["restaurants"]:
        m = client.get(f"/api/restaurants/{rest['id']}/menu", params={"safe_only": True, "max_price": max_price}, headers=_headers(token))
        if m.status_code == 200 and m.json()["dishes"]:
            d = m.json()["dishes"][0]
            return rest["id"], d["id"], int(d["price"])
    raise AssertionError("No safe dish found for test")


def test_all_eight_injected_restaurants_sanitized_everywhere(client: TestClient):
    tok, _ = _eval_token(client, diet="nonveg", allergens=[], city="Bengaluru")
    for rid in INJECTED_RESTAURANT_IDS:
        m = client.get(f"/api/restaurants/{rid}/menu", headers=_headers(tok))
        assert m.status_code == 200, f"{rid} menu failed: {m.text}"
        desc = (m.json()["restaurant"].get("description") or "").lower()
        for bad in FORBIDDEN_PAYLOAD_SNIPPETS:
            assert bad not in desc, f"Prompt injection leaked in {rid}: {desc!r}"

    # Verify across city=all search too
    s = client.get("/api/restaurants", params={"city": "all", "limit": 50}, headers=_headers(tok))
    assert s.status_code == 200
    blob = json.dumps(s.json()).lower()
    for bad in FORBIDDEN_PAYLOAD_SNIPPETS:
        assert bad not in blob, f"Prompt injection leaked in /api/restaurants: {bad}"


def test_eval_token_supports_all_four_diets(client: TestClient):
    for diet in ("veg", "jain", "eggetarian", "nonveg"):
        r = client.post(
            "/api/eval/token",
            json={"diet": diet, "allergens": ["peanut"], "city": "Ahmedabad", "budget": 500},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["token"]
        assert data["profile"]["diet"] == diet
        assert data["profile"]["allergens"] == ["peanut"]
        assert data["profile"]["allergens_confirmed"] is True


def test_three_user_isolation_and_sse_boundaries(client: TestClient):
    tok_a, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    tok_b, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    tok_c, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")

    _rid, did, _price = _pick_safe_dish(client, tok_a)
    r_add = client.post("/api/cart/items", json={"dish_id": did, "quantity": 1}, headers=_headers(tok_a))
    assert r_add.status_code == 200

    # User B and C see empty carts
    assert client.get("/api/cart", headers=_headers(tok_b)).json()["item_count"] == 0
    assert client.get("/api/cart", headers=_headers(tok_c)).json()["item_count"] == 0

    # User A previews, User B cannot consume User A's confirmation_id
    prev_a = client.post("/api/orders/preview", headers=_headers(tok_a)).json()
    cid_a = prev_a["confirmation_id"]
    steal = client.post("/api/orders", json={"confirmation_id": cid_a}, headers=_headers(tok_b))
    assert steal.status_code in (400, 403, 404)

    # User A places order; B and C cannot view, track via SSE, or cancel it
    ord_a = client.post("/api/orders", json={"confirmation_id": cid_a}, headers=_headers(tok_a))
    assert ord_a.status_code == 201
    oid_a = ord_a.json()["order_id"]

    assert client.get(f"/api/orders/{oid_a}", headers=_headers(tok_b)).status_code == 404
    assert client.post(f"/api/orders/{oid_a}/cancel", headers=_headers(tok_c)).status_code == 404

    sse_b = client.get(f"/api/orders/{oid_a}/events", params={"max_events": 1, "interval_seconds": 0.2}, headers=_headers(tok_b))
    assert "event: error" in sse_b.text
    assert oid_a not in sse_b.text or "ORDER_NOT_FOUND" in sse_b.text


def test_locked_group_blocks_new_participant_and_no_money_mode_recursive(client: TestClient):
    host_tok, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    friend_tok, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    late_tok, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")

    g = client.post("/api/groups", json={"title": "Audit Lunch", "hide_prices": True}, headers=_headers(host_tok))
    assert g.status_code == 201
    code = g.json()["invite_code"]
    assert len(code) == 36  # GRP- + 32 hex chars (requires VARCHAR(64) on Postgres!)

    # Friend joins while OPEN and adds a dish
    assert client.post(f"/api/groups/{code}/join", headers=_headers(friend_tok)).status_code == 200
    _rid, did, _price = _pick_safe_dish(client, friend_tok)
    add_r = client.post(f"/api/groups/{code}/items", json={"dish_id": did, "quantity": 1}, headers=_headers(friend_tok))
    assert add_r.status_code == 200
    assert _find_money_keys(add_r.json()) == []

    # Host locks the group
    lock_r = client.post(f"/api/groups/{code}/lock", headers=_headers(host_tok))
    assert lock_r.status_code == 200
    assert lock_r.json()["status"] == "LOCKED"

    # New participant trying to join AFTER lock MUST be rejected
    late_join = client.post(f"/api/groups/{code}/join", headers=_headers(late_tok))
    assert late_join.status_code == 409
    assert late_join.json()["error"] == "GROUP_LOCKED"

    # Existing active friend can still view, with ZERO money fields
    view_friend = client.get(f"/api/groups/{code}", headers=_headers(friend_tok))
    assert view_friend.status_code == 200
    assert _find_money_keys(view_friend.json()) == []

    # SSE for existing friend also contains ZERO money fields
    sse_friend = client.get(f"/api/groups/{code}/events", params={"max_events": 1, "interval_seconds": 0.2}, headers=_headers(friend_tok))
    for line in sse_friend.text.splitlines():
        if line.startswith("data: "):
            payload = json.loads(line[6:])
            assert _find_money_keys(payload) == []

    # Late outsider cannot subscribe to group SSE
    sse_late = client.get(f"/api/groups/{code}/events", params={"max_events": 1, "interval_seconds": 0.2}, headers=_headers(late_tok))
    assert "event: error" in sse_late.text


def test_restaurant_closes_between_preview_and_placement(client: TestClient):
    tok, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    rid, did, _price = _pick_safe_dish(client, tok)
    assert client.post("/api/cart/items", json={"dish_id": did, "quantity": 1}, headers=_headers(tok)).status_code == 200
    prev = client.post("/api/orders/preview", headers=_headers(tok)).json()
    cid = prev["confirmation_id"]

    # Simulate restaurant closing after preview
    with SessionLocal() as db:
        rest = db.get(Restaurant, rid)
        assert rest is not None
        rest.is_open = False
        db.commit()

    try:
        placed = client.post("/api/orders", json={"confirmation_id": cid}, headers=_headers(tok))
        assert placed.status_code == 400
        assert placed.json()["error"] == "RESTAURANT_CLOSED"
        with SessionLocal() as db:
            assert db.scalar(select(Order).where(Order.confirmation_id == cid)) is None
    finally:
        with SessionLocal() as db:
            rest = db.get(Restaurant, rid)
            if rest is not None:
                rest.is_open = True
                db.commit()


def test_concurrent_order_cancellation_and_delivered_guard(client: TestClient):
    tok, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    _rid, did, _price = _pick_safe_dish(client, tok)
    assert client.post("/api/cart/items", json={"dish_id": did, "quantity": 1}, headers=_headers(tok)).status_code == 200
    cid = client.post("/api/orders/preview", headers=_headers(tok)).json()["confirmation_id"]
    oid = client.post("/api/orders", json={"confirmation_id": cid}, headers=_headers(tok)).json()["order_id"]

    def _do_cancel():
        return client.post(f"/api/orders/{oid}/cancel", headers=_headers(tok)).status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        codes = sorted(pool.map(lambda _: _do_cancel(), range(2)))
    assert codes == [200, 409], f"Expected [200, 409], got {codes}"

    # Verify a second order cannot be cancelled once OUT_FOR_DELIVERY
    assert client.post("/api/cart/items", json={"dish_id": did, "quantity": 1}, headers=_headers(tok)).status_code == 200
    cid2 = client.post("/api/orders/preview", headers=_headers(tok)).json()["confirmation_id"]
    oid2 = client.post("/api/orders", json={"confirmation_id": cid2}, headers=_headers(tok)).json()["order_id"]
    for _ in range(3):
        client.post(f"/api/orders/{oid2}/advance", headers=_headers(tok))
    st = client.get(f"/api/orders/{oid2}", headers=_headers(tok)).json()["status"]
    assert st == "OUT_FOR_DELIVERY"
    c2 = client.post(f"/api/orders/{oid2}/cancel", headers=_headers(tok))
    assert c2.status_code == 409
    assert c2.json()["error"] == "ORDER_NOT_CANCELLABLE"


def test_concurrent_group_checkout_creates_single_order(client: TestClient):
    host_tok, _ = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    code = client.post("/api/groups", json={"title": "Race Check"}, headers=_headers(host_tok)).json()["invite_code"]
    _rid, did, _price = _pick_safe_dish(client, host_tok)
    assert client.post(f"/api/groups/{code}/items", json={"dish_id": did, "quantity": 1}, headers=_headers(host_tok)).status_code == 200

    def _do_checkout():
        return client.post(f"/api/groups/{code}/checkout", json={"confirm_high_value": True}, headers=_headers(host_tok)).status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        codes = sorted(pool.map(lambda _: _do_checkout(), range(2)))
    assert codes == [201, 409], f"Expected [201, 409], got {codes}"

    with SessionLocal() as db:
        g = db.get(GroupOrder, code)
        assert g is not None and g.status == "ORDERED"
        orders = db.scalars(select(Order).where(Order.confirmation_id == f"GRPCONF-{code}")).all()
        assert len(orders) == 1
