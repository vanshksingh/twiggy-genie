from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.rate_limit import SlidingWindowLimiter


@pytest.fixture(scope="module")
def sc():
    with TestClient(app) as client:
        yield client


def test_security_headers_present(sc: TestClient):
    r = sc.get("/api/meta")
    assert r.status_code == 200
    assert r.headers.get("x-content-type-options") == "nosniff"
    assert r.headers.get("x-frame-options") == "DENY"
    assert r.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert "microphone=(self)" in (r.headers.get("permissions-policy") or "")


def test_sliding_window_limiter_blocks_burst_and_isolates_ips():
    lim = SlidingWindowLimiter()
    for _ in range(3):
        allowed, _, _ = lim.allow("auth_login:10.0.0.1", limit=3, window_seconds=60)
        assert allowed is True

    allowed, remaining, retry_after = lim.allow("auth_login:10.0.0.1", limit=3, window_seconds=60)
    assert allowed is False
    assert remaining == 0
    assert retry_after >= 1

    # Different IP is unaffected
    other_allowed, _, _ = lim.allow("auth_login:10.0.0.2", limit=3, window_seconds=60)
    assert other_allowed is True


def test_auth_login_endpoint_enforces_429(sc: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("TRUST_PROXY", "1")
    fake_ip = "203.0.113.99"
    headers = {"X-Forwarded-For": fake_ip}
    last = None
    for _ in range(21):
        last = sc.post(
            "/api/auth/login",
            json={"email": "nobody@example.com", "password": "wrongpassword"},
            headers=headers,
        )
    assert last is not None
    assert last.status_code == 429
    assert last.json()["error"] == "RATE_LIMIT_EXCEEDED"
    assert int(last.headers.get("retry-after", "0")) >= 1
    assert last.headers.get("x-ratelimit-limit") == "20"
    assert last.headers.get("x-content-type-options") == "nosniff"


def test_approval_page_cookie_auto_signin_and_demo_preserve_session(sc: TestClient):
    # 1. Normal demo login creates session cookie and resets demo state
    r_login = sc.post(
        "/api/auth/login",
        json={"email": "demo.veg@twiggy.local", "password": "password123"},
        headers={"X-Forwarded-For": "198.51.100.10"},
    )
    assert r_login.status_code == 200
    assert "twiggy_session" in r_login.cookies

    # 2. Build a > ₹2,000 cart & create preview/approval
    rests = sc.get("/api/restaurants?city=Bengaluru&open_only=true&limit=15").json()["restaurants"]
    added = False
    for r in rests:
        dishes = sc.get(f"/api/restaurants/{r['id']}/menu?safe_only=true").json()["dishes"]
        if dishes:
            d = max(dishes, key=lambda x: x["price"])
            qty = max(1, (2050 // d["price"]) + 1)
            ar = sc.post("/api/cart/items", json={"dish_id": d["id"], "quantity": qty})
            if ar.status_code == 200 and ar.json()["total"] > 2000:
                added = True
                break
    assert added
    prev = sc.post("/api/orders/preview", json={}).json()
    apr_id = prev["approval_id"]
    assert apr_id

    # 3. Sign in again from approval page (preserve_session=true) -> MUST NOT wipe pending approval!
    r_login2 = sc.post(
        "/api/auth/login",
        json={"email": "demo.veg@twiggy.local", "password": "password123", "preserve_session": True},
        headers={"X-Forwarded-For": "198.51.100.11"},
    )
    assert r_login2.status_code == 200
    r_apr_list = sc.get("/api/approvals")
    assert r_apr_list.status_code == 200
    assert any(a["approval_id"] == apr_id for a in r_apr_list.json())
    r_apr = sc.get(f"/api/approvals/{apr_id}")
    assert r_apr.status_code == 200
    assert r_apr.json()["status"] == "PENDING"

    # 4. HTML pages use cookie auto sign-in and preserve_session, without raw <pre> JSON dumps
    for path in (f"/approve/{apr_id}", "/onboarding/allergens"):
        page = sc.get(path)
        assert page.status_code == 200
        assert "preserve_session: true" in page.text
        assert "initSession" in page.text
        assert "<pre" not in page.text
    approve_html = sc.get(f"/approve/{apr_id}").text
    assert "it.dish_name" in approve_html
    assert "Order Approved!" in approve_html
    assert "Approval Expired" in approve_html

    # 5. Logout clears session cookie
    r_out = sc.post("/api/auth/logout")
    assert r_out.status_code == 200
    assert sc.get("/api/auth/me").status_code == 401


def test_mcp_per_token_rate_limit_blocks_rotating_ips(sc: TestClient, monkeypatch: pytest.MonkeyPatch):
    """Rotating X-Forwarded-For IPs with the same bearer token still hits the per-token 429 limit."""
    monkeypatch.setenv("TRUST_PROXY", "1")
    token = "rate-limit-test-token-same-bearer-xyz"
    last = None
    for i in range(121):
        last = sc.post(
            "/mcp",
            headers={
                "Authorization": f"Bearer {token}",
                "X-Forwarded-For": f"198.51.100.{i + 1}",
            },
            json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
        )
    assert last is not None
    assert last.status_code == 429
    assert last.json()["error"] == "RATE_LIMIT_EXCEEDED"
    assert last.json()["scope"] == "token"
    assert last.headers.get("x-ratelimit-scope") == "token"
    assert last.headers.get("x-ratelimit-limit") == "120"
    assert int(last.headers.get("retry-after", "0")) >= 1


def test_forwarded_ip_ignored_without_trust_proxy(monkeypatch: pytest.MonkeyPatch):
    from types import SimpleNamespace
    from app.rate_limit import get_client_ip

    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("TRUST_PROXY", raising=False)
    req = SimpleNamespace(
        headers={"x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    assert get_client_ip(req) == "127.0.0.1"

    monkeypatch.setenv("VERCEL", "1")
    req_v = SimpleNamespace(
        headers={"x-vercel-forwarded-for": "203.0.113.5", "x-forwarded-for": "1.2.3.4"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    assert get_client_ip(req_v) == "203.0.113.5"

