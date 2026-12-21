from __future__ import annotations

import os
import tempfile

import pytest
from fastapi.testclient import TestClient

_TMP_DB = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_TMP_DB.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB.name}"

from app.db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.seed import seed_database  # noqa: E402


@pytest.fixture(scope="session")
def client():
    init_db()
    seed_database()
    with TestClient(app) as c:
        yield c


def _safe_dish_for(client: TestClient, token: str) -> tuple[str, str]:
    headers = {"Authorization": f"Bearer {token}"}
    r = client.get("/api/restaurants", params={"open_only": True, "veg_only": True, "limit": 5}, headers=headers)
    assert r.status_code == 200
    for rest in r.json()["restaurants"]:
        m = client.get(f"/api/restaurants/{rest['id']}/menu", params={"safe_only": True}, headers=headers)
        assert m.status_code == 200
        dishes = [d for d in m.json()["dishes"] if d.get("safe_for_user")]
        if dishes:
            return rest["id"], dishes[0]["id"]
    raise AssertionError("No safe dish found")


def test_allergen_onboarding_enforced_on_rest_and_group(client: TestClient):
    # Omitted allergens -> allergens_confirmed=False
    unconf = client.post("/api/eval/token", json={"diet": "veg", "city": "Bengaluru", "budget": 500})
    assert unconf.status_code == 200
    tok_unconf = unconf.json()["token"]
    assert unconf.json()["profile"]["allergens_confirmed"] is False

    # Confirmed helper user to discover a valid dish ID
    conf = client.post("/api/eval/token", json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500})
    assert conf.status_code == 200
    tok_conf = conf.json()["token"]
    _, dish_id = _safe_dish_for(client, tok_conf)

    # REST add_to_cart MUST reject unconfirmed allergen profile
    r_rest = client.post(
        "/api/cart/items",
        json={"dish_id": dish_id, "quantity": 1},
        headers={"Authorization": f"Bearer {tok_unconf}"},
    )
    assert r_rest.status_code == 400
    assert r_rest.json()["error"] == "ALLERGENS_ONBOARDING_REQUIRED"

    # Group add_item MUST reject unconfirmed allergen profile too
    grp = client.post(
        "/api/groups",
        json={"title": "Test Group", "hide_prices": True},
        headers={"Authorization": f"Bearer {tok_conf}"},
    )
    assert grp.status_code == 201
    code = grp.json()["invite_code"]
    assert len(code) == 36  # GRP- + 32 hex chars = 128 bits of entropy

    client.post(f"/api/groups/{code}/join", headers={"Authorization": f"Bearer {tok_unconf}"})
    r_grp = client.post(
        f"/api/groups/{code}/items",
        json={"dish_id": dish_id, "quantity": 1},
        headers={"Authorization": f"Bearer {tok_unconf}"},
    )
    assert r_grp.status_code == 400
    assert r_grp.json()["error"] == "ALLERGENS_ONBOARDING_REQUIRED"


def test_search_unions_profile_and_requested_allergens(client: TestClient):
    tok = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 800},
    ).json()["token"]
    headers = {"Authorization": f"Bearer {tok}"}

    # Request exclude_allergens=["soy"]; peanut MUST remain excluded!
    r = client.get(
        "/api/restaurants",
        params={"city": "Bengaluru", "open_only": True, "exclude_allergens": ["soy"], "limit": 50},
        headers=headers,
    )
    assert r.status_code == 200
    for rest in r.json()["restaurants"]:
        m = client.get(f"/api/restaurants/{rest['id']}/menu", headers=headers)
        assert m.status_code == 200
        safe_both = [
            d
            for d in m.json()["dishes"]
            if "peanut" not in [a.lower() for a in (d.get("allergens") or [])]
            and "soy" not in [a.lower() for a in (d.get("allergens") or [])]
        ]
        assert len(safe_both) > 0, f"Restaurant {rest['id']} returned despite containing peanut/soy on all dishes"


def test_group_checkout_revalidates_member_profile_changes(client: TestClient):
    host_tok = client.post(
        "/api/eval/token",
        json={"diet": "nonveg", "allergens": [], "city": "Bengaluru", "budget": 1000},
    ).json()["token"]
    guest_tok = client.post(
        "/api/eval/token",
        json={"diet": "nonveg", "allergens": [], "city": "Bengaluru", "budget": 1000},
    ).json()["token"]

    r = client.get(
        "/api/restaurants",
        params={"city": "Bengaluru", "open_only": True, "limit": 20},
        headers={"Authorization": f"Bearer {guest_tok}"},
    )
    nonveg_dish = None
    for rest in r.json()["restaurants"]:
        m = client.get(
            f"/api/restaurants/{rest['id']}/menu",
            headers={"Authorization": f"Bearer {guest_tok}"},
        )
        for d in m.json()["dishes"]:
            if d.get("veg_type") == "nonveg":
                nonveg_dish = d
                break
        if nonveg_dish:
            break
    assert nonveg_dish is not None

    grp = client.post(
        "/api/groups",
        json={"title": "Revalidate Test", "hide_prices": False},
        headers={"Authorization": f"Bearer {host_tok}"},
    )
    code = grp.json()["invite_code"]
    client.post(f"/api/groups/{code}/join", headers={"Authorization": f"Bearer {guest_tok}"})
    add = client.post(
        f"/api/groups/{code}/items",
        json={"dish_id": nonveg_dish["id"], "quantity": 1},
        headers={"Authorization": f"Bearer {guest_tok}"},
    )
    assert add.status_code == 200

    # Guest switches profile to veg AFTER adding non-veg item
    upd = client.put(
        "/api/auth/profile",
        json={"diet": "veg"},
        headers={"Authorization": f"Bearer {guest_tok}"},
    )
    assert upd.status_code == 200

    # Checkout MUST fail with DIET_VIOLATION because guest's CURRENT profile forbids it!
    co = client.post(
        f"/api/groups/{code}/checkout",
        json={"confirm_high_value": False},
        headers={"Authorization": f"Bearer {host_tok}"},
    )
    assert co.status_code == 400
    assert co.json()["error"] == "DIET_VIOLATION"


def test_suggestions_respect_low_default_budget(client: TestClient):
    tok = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 120},
    ).json()["token"]
    r = client.get(
        "/api/suggestions",
        params={"city": "Bengaluru"},
        headers={"Authorization": f"Bearer {tok}"},
    )
    assert r.status_code == 200
    for s in r.json().get("suggestions", []):
        assert s["price"] <= 120, f"Suggested dish priced at {s['price']} exceeds user budget 120"


def _contains_money_key(obj) -> list[str]:
    money_keys = {"unit_price", "line_total", "subtotal", "delivery_fee", "total", "price"}
    found: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in money_keys and v is not None:
                found.append(k)
            found.extend(_contains_money_key(v))
    elif isinstance(obj, list):
        for item in obj:
            found.extend(_contains_money_key(item))
    return found


def test_b3_full_group_host_mode_and_high_value_gate(client: TestClient):
    host_tok = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 5000},
    ).json()["token"]
    guest_tok = client.post(
        "/api/eval/token",
        json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 1000},
    ).json()["token"]

    _, dish_id = _safe_dish_for(client, host_tok)

    # Create with Host Mode OFF (hide_prices=False)
    grp = client.post(
        "/api/groups",
        json={"title": "Team Lunch", "hide_prices": False},
        headers={"Authorization": f"Bearer {host_tok}"},
    )
    assert grp.status_code == 201
    code = grp.json()["invite_code"]
    assert len(code) == 36  # 128-bit entropy

    client.post(f"/api/groups/{code}/join", headers={"Authorization": f"Bearer {guest_tok}"})
    add = client.post(
        f"/api/groups/{code}/items",
        json={"dish_id": dish_id, "quantity": 15},
        headers={"Authorization": f"Bearer {guest_tok}"},
    )
    assert add.status_code == 200

    # Flip Host Mode ON live via PATCH (host-only)
    guest_patch = client.patch(
        f"/api/groups/{code}",
        json={"hide_prices": True},
        headers={"Authorization": f"Bearer {guest_tok}"},
    )
    assert guest_patch.status_code == 403

    host_patch = client.patch(
        f"/api/groups/{code}",
        json={"hide_prices": True},
        headers={"Authorization": f"Bearer {host_tok}"},
    )
    assert host_patch.status_code == 200
    assert host_patch.json()["total"] is not None

    # Guest read MUST contain ZERO financial keys recursively
    guest_view = client.get(f"/api/groups/{code}", headers={"Authorization": f"Bearer {guest_tok}"})
    assert guest_view.status_code == 200
    assert guest_view.json()["view_mode"] == "participant_no_money"
    leaked = _contains_money_key(guest_view.json())
    assert leaked == [], f"Financial fields leaked to guest in Host Mode: {leaked}"

    # High-value (> Rs.2,000) group checkout MUST fail without confirm_high_value=true
    if host_patch.json()["total"] > 2000:
        co_bad = client.post(
            f"/api/groups/{code}/checkout",
            json={"confirm_high_value": False},
            headers={"Authorization": f"Bearer {host_tok}"},
        )
        assert co_bad.status_code == 400
        assert co_bad.json()["error"] == "HIGH_VALUE_RECONFIRM_REQUIRED"

        co_ok = client.post(
            f"/api/groups/{code}/checkout",
            json={"confirm_high_value": True},
            headers={"Authorization": f"Bearer {host_tok}"},
        )
        assert co_ok.status_code == 201
        assert co_ok.json()["order_id"].startswith("ORD-")
