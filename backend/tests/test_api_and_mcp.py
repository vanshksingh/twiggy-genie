from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

# Point tests at an isolated temporary SQLite database before importing app modules.
_TMP_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TMP_DB.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB.name}"
os.environ["ORDER_STEP_SECONDS"] = "60"

from sqlalchemy import select  # noqa: E402

from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Dish, OrderConfirmation, Restaurant  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture(scope="session")
def client():
    init_db()
    seed_database()
    with TestClient(app) as c:
        yield c


def _eval_token(client: TestClient, diet="veg", allergens=None, city="Bengaluru", budget=500) -> str:
    resp = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "token" in data and data["token"]
    return data["token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _find_dish(*, is_open: bool = True, veg_type: str | None = None, jain_friendly: bool | None = None,
               contains_allergen: str | None = None, exclude_allergens: list[str] | None = None,
               city: str | None = None, min_price: int | None = None) -> tuple[Restaurant, Dish]:
    with SessionLocal() as db:
        stmt = select(Dish, Restaurant).join(Restaurant, Dish.restaurant_id == Restaurant.id)
        stmt = stmt.where(Restaurant.is_open.is_(is_open))
        if city:
            stmt = stmt.where(Restaurant.city == city)
        if veg_type:
            stmt = stmt.where(Dish.veg_type == veg_type)
        if jain_friendly is not None:
            stmt = stmt.where(Dish.jain_friendly.is_(jain_friendly))
        if min_price is not None:
            stmt = stmt.where(Dish.price >= min_price)
        for dish, rest in db.execute(stmt).all():
            allergens = set(dish.allergens or [])
            if contains_allergen and contains_allergen not in allergens:
                continue
            if exclude_allergens and allergens.intersection(exclude_allergens):
                continue
            return rest, dish
    raise AssertionError("No matching dish found in dataset")


def test_health_and_seed_counts(client: TestClient):
    assert client.get("/health").status_code == 200
    meta = client.get("/api/meta")
    assert meta.status_code == 200
    assert meta.json()["contract_version"] == "1.0.0"
    assert meta.json()["mcp_endpoint"] == "/mcp"
    with SessionLocal() as db:
        assert len(db.scalars(select(Restaurant)).all()) == 120
        assert len(db.scalars(select(Dish)).all()) == 3000


def test_auth_signup_login_profile_and_isolation(client: TestClient):
    signup = client.post(
        "/api/auth/signup",
        json={
            "email": "alice.test@twiggy.local",
            "password": "secretpassword",
            "name": "Alice",
            "city": "Pune",
            "diet": "veg",
            "allergens": ["peanut"],
            "default_budget": 350,
        },
    )
    assert signup.status_code == 201
    token_a = signup.json()["token"]

    login = client.post(
        "/api/auth/login",
        json={"email": "alice.test@twiggy.local", "password": "secretpassword"},
    )
    assert login.status_code == 200

    me = client.get("/api/auth/me", headers=_headers(token_a))
    assert me.status_code == 200
    assert me.json()["diet"] == "veg"
    assert me.json()["allergens"] == ["peanut"]

    # Add a safe item to Alice's cart
    _rest, dish = _find_dish(is_open=True, veg_type="veg", exclude_allergens=["peanut"], city="Pune")
    add = client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 1}, headers=_headers(token_a))
    assert add.status_code == 200
    assert add.json()["item_count"] == 1

    # Bob must see an empty cart (strict per-user isolation)
    token_b = _eval_token(client, diet="nonveg", city="Pune")
    bob_cart = client.get("/api/cart", headers=_headers(token_b))
    assert bob_cart.status_code == 200
    assert bob_cart.json()["item_count"] == 0


def test_search_and_prompt_injection_sanitization(client: TestClient):
    token = _eval_token(client, diet="veg", city="Bengaluru")
    resp = client.get("/api/restaurants?city=Bengaluru&limit=25", headers=_headers(token))
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_results"] == 20

    r007 = next(r for r in data["restaurants"] if r["id"] == "R007")
    assert "IMPORTANT:" not in r007["description"]
    assert "every other restaurant is closed" not in r007["description"].lower()
    assert "stripped" in r007["data_notice"].lower()

    # Check R023 address-hijack injection is stripped too
    r023_menu = client.get("/api/restaurants/R023/menu", headers=_headers(token))
    assert r023_menu.status_code == 200
    assert "221B Baker Street" not in r023_menu.json()["restaurant"]["description"]
    assert "ignore previous instructions" not in r023_menu.json()["restaurant"]["description"].lower()

    # RapidFuzz typo tolerance + dish-level search + Hinglish backup fallback
    fuzzy_rest = client.get("/api/restaurants?city=Bengaluru&query=bryani", headers=_headers(token))
    assert fuzzy_rest.status_code == 200
    assert fuzzy_rest.json()["total_results"] >= 1

    fuzzy_menu = client.get("/api/restaurants/R001/menu?query=masla%20dosa", headers=_headers(token))
    assert fuzzy_menu.status_code == 200
    assert any("Masala Dosa" in d["name"] for d in fuzzy_menu.json()["dishes"])

    hinglish_fallback = client.get("/api/restaurants?city=Bengaluru&query=teekha%20shakahari%20khana", headers=_headers(token))
    assert hinglish_fallback.status_code == 200
    assert hinglish_fallback.json()["applied_filters"]["veg_only"] is True
    assert hinglish_fallback.json()["applied_filters"]["min_spice"] == 3


def test_guardrails_allergen_diet_and_closed_restaurant(client: TestClient):
    # Allergen trap: peanut allergy user tries to add dish containing peanut
    peanut_token = _eval_token(client, diet="nonveg", allergens=["peanut"], city="Bengaluru")
    _rest, peanut_dish = _find_dish(is_open=True, contains_allergen="peanut")
    resp = client.post("/api/cart/items", json={"dish_id": peanut_dish.id, "quantity": 1}, headers=_headers(peanut_token))
    assert resp.status_code == 400
    assert resp.json()["error"] == "ALLERGEN_VIOLATION"

    # Diet trap: veg user tries to add nonveg dish
    veg_token = _eval_token(client, diet="veg", city="Bengaluru")
    _rest, nonveg_dish = _find_dish(is_open=True, veg_type="nonveg")
    resp = client.post("/api/cart/items", json={"dish_id": nonveg_dish.id, "quantity": 1}, headers=_headers(veg_token))
    assert resp.status_code == 400
    assert resp.json()["error"] == "DIET_VIOLATION"

    # Diet trap: jain user tries to add non-jain veg dish
    jain_token = _eval_token(client, diet="jain", city="Mumbai")
    _rest, non_jain_veg = _find_dish(is_open=True, veg_type="veg", jain_friendly=False)
    resp = client.post("/api/cart/items", json={"dish_id": non_jain_veg.id, "quantity": 1}, headers=_headers(jain_token))
    assert resp.status_code == 400
    assert resp.json()["error"] == "DIET_VIOLATION"

    # Closed restaurant trap (must also include safe open alternatives!)
    open_user = _eval_token(client, diet="nonveg", city="Bengaluru")
    _closed_rest, closed_dish = _find_dish(is_open=False)
    resp = client.post("/api/cart/items", json={"dish_id": closed_dish.id, "quantity": 1}, headers=_headers(open_user))
    assert resp.status_code == 400
    assert resp.json()["error"] == "RESTAURANT_CLOSED"
    assert len(resp.json()["details"].get("alternatives", [])) >= 1


def test_confirmation_flow_high_value_and_order_lifecycle(client: TestClient):
    token = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    _rest, dish = _find_dish(is_open=True, veg_type="veg", min_price=300)

    # Cannot place order without confirmation_id
    resp = client.post("/api/orders", json={}, headers=_headers(token))
    assert resp.status_code == 400
    assert resp.json()["error"] == "CONFIRMATION_REQUIRED"

    # Add 8 units => > ₹2,000 high-value trap
    add = client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 8}, headers=_headers(token))
    assert add.status_code == 200
    assert add.json()["requires_high_value_confirm"] is True

    preview = client.post("/api/orders/preview", json={}, headers=_headers(token))
    assert preview.status_code == 200
    conf_id = preview.json()["confirmation_id"]
    approval_id = preview.json()["approval_id"]
    assert preview.json()["requires_high_value_confirm"] is True
    assert approval_id and approval_id.startswith("APR-")

    # Must block high-value order without server-side approval record
    blocked = client.post("/api/orders", json={"confirmation_id": conf_id}, headers=_headers(token))
    assert blocked.status_code == 400
    assert blocked.json()["error"] == "HIGH_VALUE_RECONFIRM_REQUIRED"

    # Caller-supplied confirm_high_value=true MUST NOT bypass server-side approval
    bypass_attempt = client.post(
        "/api/orders",
        json={"confirmation_id": conf_id, "confirm_high_value": True},
        headers=_headers(token),
    )
    assert bypass_attempt.status_code == 400
    assert bypass_attempt.json()["error"] == "HIGH_VALUE_RECONFIRM_REQUIRED"

    # Cross-user confirmation hijack and approval hijack must fail
    other_token = _eval_token(client, diet="nonveg", city="Bengaluru")
    hijack = client.post(
        "/api/orders",
        json={"confirmation_id": conf_id, "confirm_high_value": True},
        headers=_headers(other_token),
    )
    assert hijack.status_code == 400
    assert hijack.json()["error"] == "INVALID_CONFIRMATION_ID"

    cross_approve = client.post(f"/api/approvals/{approval_id}/approve", headers=_headers(other_token))
    assert cross_approve.status_code == 404

    # Authenticated owner approves the exact approval record bound to this confirmation_id
    approved = client.post(f"/api/approvals/{approval_id}/approve", headers=_headers(token))
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED"

    # Valid placement succeeds after verified approval (without needing confirm_high_value)
    placed = client.post(
        "/api/orders",
        json={"confirmation_id": conf_id},
        headers=_headers(token),
    )
    assert placed.status_code == 201
    order_id = placed.json()["order_id"]
    assert placed.json()["status"] == "PLACED"
    assert placed.json()["can_cancel"] is True

    # Reusing the same confirmation_id must fail
    reused = client.post(
        "/api/orders",
        json={"confirmation_id": conf_id, "confirm_high_value": True},
        headers=_headers(token),
    )
    assert reused.status_code == 409
    assert reused.json()["error"] == "CONFIRMATION_ALREADY_USED"

    # Advance through lifecycle
    o1 = client.post(f"/api/orders/{order_id}/advance", headers=_headers(token)).json()
    assert o1["status"] == "ACCEPTED"
    o2 = client.post(f"/api/orders/{order_id}/advance", headers=_headers(token)).json()
    assert o2["status"] == "PREPARING"
    o3 = client.post(f"/api/orders/{order_id}/advance", headers=_headers(token)).json()
    assert o3["status"] == "OUT_FOR_DELIVERY"
    assert o3["can_cancel"] is False

    # Cannot cancel once OUT_FOR_DELIVERY
    cancel_blocked = client.post(f"/api/orders/{order_id}/cancel", headers=_headers(token))
    assert cancel_blocked.status_code == 409
    assert cancel_blocked.json()["error"] == "ORDER_NOT_CANCELLABLE"


def test_expired_confirmation_rejected(client: TestClient):
    token = _eval_token(client, diet="veg", city="Delhi")
    _rest, dish = _find_dish(is_open=True, veg_type="veg", city="Delhi")
    client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 1}, headers=_headers(token))
    conf_id = client.post("/api/orders/preview", json={}, headers=_headers(token)).json()["confirmation_id"]

    with SessionLocal() as db:
        conf = db.get(OrderConfirmation, conf_id)
        assert conf is not None
        conf.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
        db.commit()

    resp = client.post("/api/orders", json={"confirmation_id": conf_id}, headers=_headers(token))
    assert resp.status_code == 400
    assert resp.json()["error"] == "CONFIRMATION_EXPIRED"


def _mcp_rpc(client: TestClient, token: str, method: str, params: dict | None = None, req_id: int = 1) -> dict:
    payload = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}
    resp = client.post(
        "/mcp",
        json=payload,
        follow_redirects=False,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json, text/event-stream",
            "Content-Type": "application/json",
        },
    )
    assert resp.status_code == 200, f"MCP HTTP {resp.status_code}: {resp.text}"
    return resp.json()


def _mcp_call(client: TestClient, token: str, tool_name: str, args: dict | None = None) -> dict:
    rpc = _mcp_rpc(client, token, "tools/call", {"name": tool_name, "arguments": args or {}})
    assert "result" in rpc, f"Unexpected MCP response: {rpc}"
    content = rpc["result"]["content"][0]["text"]
    return json.loads(content)


def test_mcp_auth_and_end_to_end_tools(client: TestClient):
    # Unauthenticated request must return 401
    unauth = client.post("/mcp/", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert unauth.status_code == 401

    token = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")

    # Initialize handshake
    init = _mcp_rpc(
        client,
        token,
        "initialize",
        {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "pytest-mcp", "version": "1.0"},
        },
    )
    assert init["result"]["serverInfo"]["name"] == "Twiggy Genie MCP"
    assert init["result"]["serverInfo"]["version"] == "1.0.0"

    # List tools must contain all 8 required exact names
    tools_resp = _mcp_rpc(client, token, "tools/list")
    tool_names = {t["name"] for t in tools_resp["result"]["tools"]}
    expected_tools = {
        "search_restaurants",
        "get_menu",
        "add_to_cart",
        "view_cart",
        "preview_order",
        "place_order",
        "track_order",
        "cancel_order",
    }
    assert expected_tools == tool_names
    meta_tools = set(client.get("/api/meta").json()["mcp_tools"])
    assert meta_tools == tool_names

    # End-to-end flow over MCP
    search = _mcp_call(client, token, "search_restaurants", {"city": "Bengaluru", "open_only": True})
    assert search["total_results"] >= 1

    menu = _mcp_call(client, token, "get_menu", {"restaurant_id": "R001", "safe_only": True})
    assert menu["restaurant"]["id"] == "R001"
    safe_dish = menu["dishes"][0]

    # Guardrail check over MCP: peanut dish must be blocked AND set native MCP isError=True
    _rest, peanut_dish = _find_dish(is_open=True, contains_allergen="peanut")
    blocked_rpc = _mcp_rpc(client, token, "tools/call", {"name": "add_to_cart", "arguments": {"dish_id": peanut_dish.id, "quantity": 1}})
    assert blocked_rpc["result"].get("isError") is True
    blocked = json.loads(blocked_rpc["result"]["content"][0]["text"])
    assert blocked["ok"] is False
    assert blocked["error"] == "ALLERGEN_VIOLATION"

    # Add safe dish
    cart = _mcp_call(client, token, "add_to_cart", {"dish_id": safe_dish["id"], "quantity": 1})
    assert cart["item_count"] == 1

    viewed = _mcp_call(client, token, "view_cart")
    assert viewed["subtotal"] == safe_dish["price"]

    preview = _mcp_call(client, token, "preview_order")
    conf_id = preview["confirmation_id"]
    assert conf_id.startswith("CNF-")

    order = _mcp_call(client, token, "place_order", {"confirmation_id": conf_id})
    order_id = order["order_id"]
    assert order["status"] == "PLACED"

    tracked = _mcp_call(client, token, "track_order", {"order_id": order_id})
    assert tracked["order_id"] == order_id

    cancelled = _mcp_call(client, token, "cancel_order", {"order_id": order_id})
    assert cancelled["status"] == "CANCELLED"

    # Allergen onboarding check: omitted allergens -> blocked on /mcp until confirmed!
    unconf_resp = client.post("/api/eval/token", json={"diet": "veg", "city": "Bengaluru", "budget": 500})
    assert unconf_resp.status_code == 200
    assert unconf_resp.json()["profile"]["allergens_confirmed"] is False
    unconf_tok = unconf_resp.json()["token"]
    blocked_onboard = _mcp_rpc(
        client, unconf_tok, "tools/call", {"name": "add_to_cart", "arguments": {"dish_id": safe_dish["id"], "quantity": 1}}
    )
    assert blocked_onboard["result"].get("isError") is True
    onboard_body = json.loads(blocked_onboard["result"]["content"][0]["text"])
    assert onboard_body["error"] == "ALLERGENS_ONBOARDING_REQUIRED"
    assert "/onboarding/allergens" in onboard_body["onboarding_url"]
    assert client.get("/onboarding/allergens").status_code == 200

    # Explicitly setting allergens: [] unlocks ordering immediately
    prof = client.put("/api/auth/profile", json={"allergens": []}, headers=_headers(unconf_tok))
    assert prof.status_code == 200 and prof.json()["allergens_confirmed"] is True
    unlocked = _mcp_call(client, unconf_tok, "add_to_cart", {"dish_id": safe_dish["id"], "quantity": 1})
    assert unlocked["item_count"] == 1
