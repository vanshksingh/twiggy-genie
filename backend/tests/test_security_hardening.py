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


def test_auth_login_endpoint_enforces_429(sc: TestClient):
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
