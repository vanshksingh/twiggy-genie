from __future__ import annotations

import json
import os
import tempfile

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


def _find_dish(*, veg_type="veg", contains_allergen=None, exclude_allergens=None, city="Bengaluru"):
    with SessionLocal() as db:
        stmt = (
            select(Dish, Restaurant)
            .join(Restaurant, Dish.restaurant_id == Restaurant.id)
            .where(Restaurant.is_open.is_(True), Restaurant.city == city, Dish.veg_type == veg_type)
        )
        for dish, rest in db.execute(stmt).all():
            al = set(dish.allergens or [])
            if contains_allergen and contains_allergen not in al:
                continue
            if exclude_allergens and al.intersection(exclude_allergens):
                continue
            return rest, dish
    raise AssertionError("No matching dish")


def test_g2_preferences_and_g3_sse_stream(client: TestClient):
    tok = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    empty = client.get("/api/preferences/summary", headers=_headers(tok)).json()
    assert empty["order_count"] == 0

    _rest, dish = _find_dish(veg_type="veg", exclude_allergens=["peanut"])
    client.post("/api/cart/items", json={"dish_id": dish.id, "quantity": 2}, headers=_headers(tok))
    cid = client.post("/api/orders/preview", json={}, headers=_headers(tok)).json()["confirmation_id"]
    oid = client.post("/api/orders", json={"confirmation_id": cid}, headers=_headers(tok)).json()["order_id"]

    prefs = client.get("/api/preferences/summary", headers=_headers(tok)).json()
    assert prefs["order_count"] == 1
    assert "exp_decay" in prefs["scoring_model"]
    assert prefs["favorite_dishes"][0]["dish_id"] == dish.id
    assert prefs["favorite_dishes"][0]["recency_score"] > 0
    assert prefs["favorite_dishes"][0]["weekday_match"] is True
    assert prefs["usual_prompt"] is not None

    # Cancel order so SSE stream emits status + done immediately and closes cleanly
    client.post(f"/api/orders/{oid}/cancel", headers=_headers(tok))
    with client.stream("GET", f"/api/orders/{oid}/events?interval_seconds=0.2&max_events=5", headers=_headers(tok)) as resp:
        assert resp.status_code == 200
        assert "text/event-stream" in resp.headers.get("content-type", "")
        body = "".join(resp.iter_text())
        assert "event: status" in body
        assert "CANCELLED" in body
        assert "event: done" in body


def test_b2_hinglish_normalization(client: TestClient):
    res = client.post(
        "/api/nlu/normalize-hinglish",
        json={"text": "teekha shakahari khana 300 ke andar jaldi"},
    ).json()
    assert res["is_hinglish"] is True
    assert res["filters"]["min_spice"] == 3
    assert res["filters"]["veg_only"] is True
    assert res["filters"]["max_price"] == 300
    assert res["filters"]["max_eta_minutes"] == 30

    # Clause-aware allergen negation + negated spice + Jain + typo + quantity!
    neg = client.post(
        "/api/nlu/normalize-hinglish",
        json={"text": "yaar bina moongfali aur bina kaju, zyada mirchi mat, do biriyani 25 min mein"},
    ).json()
    assert neg["is_hinglish"] is True
    assert neg["filters"]["max_spice"] == 2
    assert "min_spice" not in neg["filters"]
    assert set(neg["filters"]["exclude_allergens"]) == {"peanut", "tree_nut"}
    assert neg["filters"]["max_eta_minutes"] == 25
    assert neg["quantity"] == 2
    assert neg["normalized_query"] == "Biryani"

    # Negation must NOT leak into the next positive clause!
    mixed = client.post(
        "/api/nlu/normalize-hinglish",
        json={"text": "no moongfali, aur egg fried rice chahiye"},
    ).json()
    assert mixed["filters"]["exclude_allergens"] == ["peanut"]
    assert "egg" not in mixed["filters"]["exclude_allergens"]

    # Action intents
    assert client.post("/api/nlu/normalize-hinglish", json={"text": "ek aur daal do"}).json()["action_intent"] == "increment_cart"
    assert client.post("/api/nlu/normalize-hinglish", json={"text": "mera order kahan hai"}).json()["action_intent"] == "track"
    assert client.post("/api/nlu/normalize-hinglish", json={"text": "cancel kar do"}).json()["action_intent"] == "cancel"

    dessert = client.post("/api/nlu/normalize-hinglish", json={"text": "kuch meetha chahiye"}).json()
    assert dessert["normalized_query"] == "Desserts"


def test_b3_group_orders_friend_add_and_no_money_mode(client: TestClient):
    host = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    friend = _eval_token(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    stranger = _eval_token(client, diet="veg", allergens=[], city="Bengaluru")
    friend_id = client.get("/api/auth/me", headers=_headers(friend)).json()["id"]

    # Host creates group with No Money Mode enabled (hide_prices=True)
    grp = client.post(
        "/api/groups",
        json={"title": "Office Lunch", "hide_prices": True, "ttl_minutes": 60},
        headers=_headers(host),
    ).json()
    code = grp["invite_code"]
    assert code.startswith("GRP-")
    assert grp["hide_prices"] is True
    assert grp["view_mode"] == "host_full"

    # Security: anonymous read MUST be 401; non-member read MUST be 403
    assert client.get(f"/api/groups/{code}").status_code == 401
    assert client.get(f"/api/groups/{code}", headers=_headers(stranger)).status_code == 403

    # Friend joins explicitly
    joined = client.post(f"/api/groups/{code}/join", headers=_headers(friend))
    assert joined.status_code == 200
    assert joined.json()["view_mode"] == "participant_no_money"

    rest, peanut_dish = _find_dish(veg_type="veg", contains_allergen="peanut")
    # Host adds peanut dish
    host_add = client.post(f"/api/groups/{code}/items", json={"dish_id": peanut_dish.id, "quantity": 1}, headers=_headers(host))
    assert host_add.status_code == 200
    host_item_id = host_add.json()["items"][0]["id"]

    # Allergic friend tries to add peanut dish -> BLOCKED by guardrail!
    blocked = client.post(f"/api/groups/{code}/items", json={"dish_id": peanut_dish.id, "quantity": 1}, headers=_headers(friend))
    assert blocked.status_code == 400
    assert blocked.json()["error"] == "ALLERGEN_VIOLATION"

    # Safe veg dish for friend
    with SessionLocal() as db:
        safe_d = next(
            d for d in db.scalars(select(Dish).where(Dish.restaurant_id == rest.id, Dish.veg_type == "veg")).all()
            if "peanut" not in (d.allergens or [])
        )
    f_add = client.post(f"/api/groups/{code}/items", json={"dish_id": safe_d.id, "quantity": 1}, headers=_headers(friend))
    assert f_add.status_code == 200
    friend_view = f_add.json()
    friend_item_id = next(i["id"] for i in friend_view["items"] if i["user_id"] == friend_id)

    # STRICT NO MONEY MODE BOUNDARY: recursive check (ZERO financial keys at ANY nesting depth!)
    forbidden_money_keys = {"unit_price", "line_total", "subtotal", "delivery_fee", "total", "requires_high_value_confirm", "total_paise"}

    def _assert_no_money_keys(obj, path="root"):
        if isinstance(obj, dict):
            for k, v in obj.items():
                assert k not in forbidden_money_keys, f"LEAKED money key '{k}' at {path}.{k}"
                _assert_no_money_keys(v, f"{path}.{k}")
        elif isinstance(obj, list):
            for idx, item in enumerate(obj):
                _assert_no_money_keys(item, f"{path}[{idx}]")

    assert friend_view["view_mode"] == "participant_no_money"
    _assert_no_money_keys(friend_view, "friend_rest")
    for it in friend_view["items"]:
        assert "availability" in it

    # Participant SSE stream must ALSO contain ZERO money keys!
    with client.stream("GET", f"/api/groups/{code}/events?interval_seconds=0.2&max_events=1", headers=_headers(friend)) as r:
        assert r.status_code == 200
        for line in r.iter_lines():
            if line.startswith("data: "):
                payload = json.loads(line[6:])
                if "view_mode" in payload:
                    assert payload["view_mode"] == "participant_no_money"
                    _assert_no_money_keys(payload, "friend_sse")

    # Friend edits own quantity -> OK; tries to edit host's item -> 403
    f_edit = client.patch(f"/api/groups/{code}/items/{friend_item_id}", json={"quantity": 2}, headers=_headers(friend))
    assert f_edit.status_code == 200
    assert next(i for i in f_edit.json()["items"] if i["id"] == friend_item_id)["quantity"] == 2
    assert client.patch(f"/api/groups/{code}/items/{host_item_id}", json={"quantity": 5}, headers=_headers(friend)).status_code == 403

    # Host ALWAYS sees full financial view and can edit friend's item
    h_edit = client.patch(f"/api/groups/{code}/items/{friend_item_id}", json={"quantity": 3}, headers=_headers(host))
    assert h_edit.status_code == 200
    host_view = h_edit.json()
    assert host_view["view_mode"] == "host_full"
    assert host_view["subtotal"] == peanut_dish.price + safe_d.price * 3
    assert host_view["total"] == host_view["subtotal"] + host_view["delivery_fee"]

    # Lock basket -> friend cannot add/edit; host unlocks
    assert client.post(f"/api/groups/{code}/lock", headers=_headers(friend)).status_code == 403
    assert client.post(f"/api/groups/{code}/lock", headers=_headers(host)).json()["status"] == "LOCKED"
    assert client.patch(f"/api/groups/{code}/items/{friend_item_id}", json={"quantity": 1}, headers=_headers(friend)).status_code == 409
    assert client.post(f"/api/groups/{code}/unlock", headers=_headers(host)).json()["status"] == "OPEN"

    # Host removes participant -> removes their items & blocks re-join / reads
    removed = client.delete(f"/api/groups/{code}/members/{friend_id}", headers=_headers(host))
    assert removed.status_code == 200
    assert len(removed.json()["items"]) == 1
    assert client.get(f"/api/groups/{code}", headers=_headers(friend)).status_code == 403
    assert client.post(f"/api/groups/{code}/join", headers=_headers(friend)).status_code == 403

    # SSE stream for host emits basket event + checkout transitions group to ORDERED
    checkout = client.post(f"/api/groups/{code}/checkout", json={"confirm_high_value": True}, headers=_headers(host))
    assert checkout.status_code == 201
    assert checkout.json()["order_id"].startswith("ORD-")
    with client.stream("GET", f"/api/groups/{code}/events?interval_seconds=0.2&max_events=3", headers=_headers(host)) as r:
        assert r.status_code == 200
        body = "".join(r.iter_text())
        assert "event: basket" in body
        assert "ORDERED" in body
        assert "event: done" in body

    # Revoke test on a fresh group
    g2 = client.post("/api/groups", json={"title": "Temp"}, headers=_headers(host)).json()["invite_code"]
    assert client.post(f"/api/groups/{g2}/revoke", headers=_headers(host)).json()["status"] == "REVOKED"
    assert client.post(f"/api/groups/{g2}/join", headers=_headers(stranger)).status_code == 409

    # Expiry test on a fresh group
    from datetime import datetime, timedelta, timezone
    from app.models import GroupOrder

    g3 = client.post("/api/groups", json={"title": "Expiring"}, headers=_headers(host)).json()["invite_code"]
    with SessionLocal() as db:
        rec = db.get(GroupOrder, g3)
        rec.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
        db.commit()
    assert client.post(f"/api/groups/{g3}/join", headers=_headers(stranger)).status_code == 409
    assert client.get(f"/api/groups/{g3}", headers=_headers(host)).json()["status"] == "EXPIRED"


def test_b4_suggestions_and_mcp_resources_preserve_exact_8_tools(client: TestClient):
    tok = _eval_token(client, diet="jain", allergens=["gluten"], city="Mumbai", budget=450)
    sug = client.get("/api/suggestions?live_weather=false", headers=_headers(tok)).json()
    assert sug["city"] == "Mumbai"
    assert sug["time_slot"] in {"breakfast", "lunch", "evening_snack", "dinner", "late_night"}
    for item in sug["suggestions"]:
        with SessionLocal() as db:
            d = db.get(Dish, item["dish_id"])
            assert d.veg_type == "veg" and d.jain_friendly is True
            assert "gluten" not in (d.allergens or [])

    # Verify MCP tools/list STILL has EXACTLY the 8 required tools (zero contract breakage!)
    hdrs = {
        "Authorization": f"Bearer {tok}",
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    }
    tools_rpc = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}, headers=hdrs).json()
    tool_names = {t["name"] for t in tools_rpc["result"]["tools"]}
    assert tool_names == {
        "search_restaurants",
        "get_menu",
        "add_to_cart",
        "view_cart",
        "preview_order",
        "place_order",
        "track_order",
        "cancel_order",
    }

    # Verify bonus read-only MCP resources exist
    res_rpc = client.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "resources/list", "params": {}}, headers=hdrs).json()
    uris = {r["uri"] for r in res_rpc["result"]["resources"]}
    assert "twiggy://preferences" in uris
    assert "twiggy://suggestions" in uris
