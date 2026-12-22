from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def hc():
    with TestClient(app) as client:
        yield client


def _eval_headers(client: TestClient) -> dict[str, str]:
    r = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
    )
    assert r.status_code == 200
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_search_validation_and_exact_number_matching(hc: TestClient):
    h = _eval_headers(hc)

    # limit=0 rejected (REST 422, MCP/commerce 400)
    assert hc.get("/api/restaurants?city=Bengaluru&limit=0", headers=h).status_code in (400, 422)

    # limit=500 rejected (422) or clamped & reported accurately as 50
    r_big = hc.get("/api/restaurants?city=Bengaluru&limit=500", headers=h)
    assert r_big.status_code in (200, 422)
    if r_big.status_code == 200:
        assert r_big.json()["applied_filters"]["limit"] == 50

    # Invalid spice range rejected (not silently clamped)
    assert hc.get("/api/restaurants?city=Bengaluru&min_spice=9", headers=h).status_code in (400, 422)
    assert hc.get("/api/restaurants?city=Bengaluru&min_spice=4&max_spice=1", headers=h).status_code in (400, 422)

    # Direct MCP path (calls commerce.search_restaurants directly)
    r_mcp_lim = hc.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "search_restaurants", "arguments": {"city": "Bengaluru", "limit": 0}}},
        headers={**h, "Accept": "application/json, text/event-stream"},
    )
    assert r_mcp_lim.status_code == 200
    assert r_mcp_lim.json()["result"]["isError"] is True
    assert "INVALID_LIMIT" in r_mcp_lim.json()["result"]["content"][0]["text"]

    r_mcp_500 = hc.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "search_restaurants", "arguments": {"city": "Bengaluru", "limit": 500}}},
        headers={**h, "Accept": "application/json, text/event-stream"},
    )
    assert r_mcp_500.status_code == 200
    import json as _json
    assert _json.loads(r_mcp_500.json()["result"]["content"][0]["text"])["applied_filters"]["limit"] == 50

    # Exact trailing number matching: Dosa Junction 7 != Dosa Junction 97
    r_num = hc.get("/api/restaurants?city=all&query=Dosa+Junction+7", headers=h)
    assert r_num.status_code == 200
    names = [x["name"] for x in r_num.json()["restaurants"]]
    assert not any(n.endswith("97") for n in names)


def test_get_menu_validation(hc: TestClient):
    h = _eval_headers(hc)
    r_list = hc.get("/api/restaurants?city=Bengaluru&limit=1", headers=h)
    rid = r_list.json()["restaurants"][0]["id"]

    # Invalid veg_type rejected
    r_bad_vt = hc.get(f"/api/restaurants/{rid}/menu?veg_type=Chinese", headers=h)
    assert r_bad_vt.status_code == 400
    assert r_bad_vt.json()["error"] == "INVALID_VEG_TYPE"

    # Inverted spice range rejected
    r_inv = hc.get(f"/api/restaurants/{rid}/menu?min_spice=4&max_spice=1", headers=h)
    assert r_inv.status_code == 400
    assert r_inv.json()["error"] == "INVALID_SPICE_RANGE"


def test_preview_order_blocks_silent_address_override(hc: TestClient):
    h = _eval_headers(hc)
    rests = hc.get("/api/restaurants?city=Bengaluru&open_only=true&limit=10", headers=h).json()["restaurants"]
    added = False
    for r in rests:
        menu = hc.get(f"/api/restaurants/{r['id']}/menu?safe_only=true", headers=h).json()["dishes"]
        if menu:
            ar = hc.post("/api/cart/items", json={"dish_id": menu[0]["id"], "quantity": 1}, headers=h)
            if ar.status_code == 200:
                added = True
                break
    assert added

    # Silent override rejected
    r_override = hc.post(
        "/api/orders/preview",
        json={"delivery_address": "999 Attacker Road, Bengaluru"},
        headers=h,
    )
    assert r_override.status_code == 400
    assert r_override.json()["error"] == "ADDRESS_CHANGE_REQUIRED"

    # Omitted address succeeds using saved profile address
    r_ok = hc.post("/api/orders/preview", json={}, headers=h)
    assert r_ok.status_code == 200
    assert "999 Attacker Road" not in r_ok.json()["delivery_address"]
