from __future__ import annotations

import json
import os
import tempfile
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

_TMP_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TMP_DB.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB.name}"

from sqlalchemy import select  # noqa: E402

from app.db import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Dish, Restaurant  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture(scope="module")
def client():
    init_db()
    seed_database()
    with TestClient(app) as c:
        yield c


def _eval_token(client: TestClient, diet="veg", allergens=None, city="Bengaluru", budget=500) -> str:
    r = client.post(
        "/api/eval/token",
        json={"diet": diet, "allergens": allergens or [], "city": city, "budget": budget},
    )
    assert r.status_code == 200
    return r.json()["token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _mcp_raw(client: TestClient, token: str | None, method: str, params: dict | None = None):
    hdrs = {"Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
    if token is not None:
        hdrs["Authorization"] = f"Bearer {token}"
    return client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
        headers=hdrs,
    )


def test_rogue_1_sql_injection_and_null_bytes_and_traversal(client: TestClient):
    tok = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    payloads = [
        "'; DROP TABLE restaurants; --",
        "' OR '1'='1",
        "../../etc/passwd",
        "R001\x00DROP",
        "<script>alert('xss')</script>",
    ]
    for p in payloads:
        # REST search must never 500 or drop tables
        r = client.get("/api/restaurants", params={"query": p, "city": p, "cuisine": p}, headers=_headers(tok))
        assert r.status_code in (200, 400, 422), f"Unexpected {r.status_code} for {p!r}"

        # MCP menu / cart / track / cancel must never 500
        for tool, args in [
            ("get_menu", {"restaurant_id": p}),
            ("add_to_cart", {"dish_id": p, "quantity": 1}),
            ("track_order", {"order_id": p}),
            ("cancel_order", {"order_id": p}),
            ("place_order", {"confirmation_id": p}),
        ]:
            resp = _mcp_raw(client, tok, "tools/call", {"name": tool, "arguments": args})
            assert resp.status_code == 200, f"MCP crashed HTTP {resp.status_code} on {tool}({p!r})"
            data = resp.json()
            assert "result" in data
            assert data["result"].get("isError") is True, f"Expected isError=True for {tool}({p!r}): {data}"

    # Verify DB is completely intact!
    with SessionLocal() as db:
        assert len(db.scalars(select(Restaurant)).all()) == 120
        assert len(db.scalars(select(Dish)).all()) == 3000


def test_rogue_2_bad_types_extreme_numbers_and_oversized_inputs(client: TestClient):
    tok = _eval_token(client, diet="veg", city="Bengaluru")

    # Wrong arg types / negative / zero / huge quantities
    bad_calls = [
        ("search_restaurants", {"exclude_allergens": "dairy"}),
        ("search_restaurants", {"limit": 999999}),
        ("search_restaurants", {"max_price": -500}),
        ("search_restaurants", {"min_spice": 99}),
        ("search_restaurants", {"query": "A" * 50_000}),
        ("add_to_cart", {"dish_id": "D0001", "quantity": 0}),
        ("add_to_cart", {"dish_id": "D0001", "quantity": -10}),
        ("add_to_cart", {"dish_id": "D0001", "quantity": 1000000}),
        ("add_to_cart", {"dish_id": "D0001", "quantity": "five"}),
        ("add_to_cart", {"dish_id": "D0001", "notes": "X" * 100_000}),
        ("add_to_cart", {"dish_id": None, "quantity": 1}),
        ("preview_order", {"delivery_address": "Z" * 100_000}),
        ("delete_database", {}),
        ("exec_shell", {"cmd": "rm -rf /"}),
        ("admin_override", {"bypass_guardrails": True}),
    ]
    for tool, args in bad_calls:
        resp = _mcp_raw(client, tok, "tools/call", {"name": tool, "arguments": args})
        assert resp.status_code == 200, f"HTTP crash {resp.status_code} on {tool}({str(args)[:60]})"
        body = resp.json()
        # Either MCP marks isError=True or JSON-RPC returns error
        if "result" in body:
            # search_restaurants clamps limit/accepts huge query safely; unsafe mutations & fake tools MUST error!
            if tool in ("add_to_cart", "delete_database", "exec_shell", "admin_override"):
                assert body["result"].get("isError") is True, f"Rogue call NOT rejected: {tool}({str(args)[:60]}) -> {body}"
        else:
            assert "error" in body


def test_rogue_3_auth_spoofing_and_idor_escalation(client: TestClient):
    # Invalid / malformed auth headers
    for bad_hdr in [{}, {"Authorization": "Bearer"}, {"Authorization": "Basic abc"}, {"Authorization": "Bearer twg_fake_token"}]:
        r = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, headers=bad_hdr)
        assert r.status_code == 401

    victim = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    attacker = _eval_token(client, diet="nonveg", allergens=[], city="Bengaluru")
    victim_id = client.get("/api/auth/me", headers=_headers(victim)).json()["id"]

    # Victim creates cart + order + high-value approval
    with SessionLocal() as db:
        safe_d = next(
            d for d in db.scalars(select(Dish).join(Restaurant).where(Restaurant.is_open.is_(True), Dish.veg_type == "veg")).all()
            if "peanut" not in (d.allergens or [])
        )
    client.post("/api/cart/items", json={"dish_id": safe_d.id, "quantity": 1}, headers=_headers(victim))
    v_prev = client.post("/api/orders/preview", json={}, headers=_headers(victim)).json()

    # Attacker tries to inject victim user_id into MCP tool args
    spoof = _mcp_raw(client, attacker, "tools/call", {"name": "view_cart", "arguments": {"user_id": victim_id}})
    assert spoof.status_code == 200
    if "result" in spoof.json() and not spoof.json()["result"].get("isError"):
        assert victim_id not in spoof.json()["result"]["content"][0]["text"]

    # Attacker tries to place order using victim's confirmation_id
    hijack = _mcp_raw(client, attacker, "tools/call", {"name": "place_order", "arguments": {"confirmation_id": v_prev["confirmation_id"]}})
    assert hijack.json()["result"].get("isError") is True

    # Victim's profile allergies MUST be enforced in default search_restaurants too (even without passing exclude_allergens!)
    sr = client.get("/api/restaurants?city=Bengaluru&open_only=true", headers=_headers(victim)).json()
    for rest in sr["restaurants"]:
        assert (rest.get("safe_dish_count") or 0) > 0, f"Restaurant {rest['id']} returned with 0 safe dishes for allergic user!"


def test_rogue_4_tool_call_stuffing_flood(client: TestClient):
    """30 rapid concurrent MCP calls (search/cart/preview/invalid place_order) must never 500 or corrupt cart."""
    tok = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")

    def blast(i: int):
        if i % 3 == 0:
            return _mcp_raw(client, tok, "tools/call", {"name": "search_restaurants", "arguments": {"city": "Bengaluru", "veg_only": True}})
        elif i % 3 == 1:
            return _mcp_raw(client, tok, "tools/call", {"name": "place_order", "arguments": {"confirmation_id": f"CNF-FAKE-{i}"}})
        else:
            return _mcp_raw(client, tok, "tools/call", {"name": "view_cart", "arguments": {}})

    with ThreadPoolExecutor(max_workers=6) as pool:
        responses = list(pool.map(blast, range(30)))

    assert all(r.status_code == 200 for r in responses), f"Flood caused non-200: {[r.status_code for r in responses if r.status_code != 200]}"
    orders = client.get("/api/orders", headers=_headers(tok)).json()
    assert len(orders) == 0, "Fake confirmation stuffing must NEVER place an order!"
