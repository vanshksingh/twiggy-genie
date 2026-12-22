from __future__ import annotations

import base64
import hashlib
import secrets
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def oauth_client():
    with TestClient(app) as client:
        yield client


def _make_pkce():
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
    return verifier, challenge


def test_oauth_discovery_and_www_authenticate(oauth_client: TestClient):
    client = oauth_client
    r_mcp = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert r_mcp.status_code == 401
    assert "resource_metadata=" in r_mcp.headers.get("www-authenticate", "")

    r_res = client.get("/.well-known/oauth-protected-resource")
    assert r_res.status_code == 200
    d_res = r_res.json()
    assert d_res["resource"].endswith("/mcp")
    assert d_res["bearer_methods_supported"] == ["header"]

    r_as = client.get("/.well-known/oauth-authorization-server")
    assert r_as.status_code == 200
    d_as = r_as.json()
    assert d_as["code_challenge_methods_supported"] == ["S256"]
    assert d_as["registration_endpoint"].endswith("/oauth/register")
    assert d_as["authorization_endpoint"].endswith("/oauth/authorize")
    assert d_as["token_endpoint"].endswith("/oauth/token")


def test_oauth_pkce_flow_replay_and_mcp_access(oauth_client: TestClient):
    client = oauth_client
    # 1. Dynamic client registration
    redirect_uri = "https://claude.ai/api/mcp/auth_callback"
    r_reg = client.post(
        "/oauth/register",
        json={"client_name": "Claude Test", "redirect_uris": [redirect_uri]},
    )
    assert r_reg.status_code == 201
    client_id = r_reg.json()["client_id"]
    assert client_id.startswith("twg_")

    # 2. Authorize screen requires S256 PKCE
    verifier, challenge = _make_pkce()
    r_bad = client.get(
        "/oauth/authorize",
        params={
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "plain",
        },
    )
    assert r_bad.status_code == 400

    r_get = client.get(
        "/oauth/authorize",
        params={
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": "xyz123",
        },
    )
    assert r_get.status_code == 200
    assert "Claude Test" in r_get.text

    # 3. Wrong password rejected
    r_wrong_pw = client.post(
        "/oauth/authorize",
        data={
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "state": "xyz123",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "scope": "mcp:tools",
            "email": "demo.veg@twiggy.local",
            "password": "wrong-password",
        },
        follow_redirects=False,
    )
    assert r_wrong_pw.status_code == 401

    # 4. Valid login returns 302 with code & state
    r_ok = client.post(
        "/oauth/authorize",
        data={
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "state": "xyz123",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "scope": "mcp:tools",
            "email": "demo.veg@twiggy.local",
            "password": "password123",
        },
        follow_redirects=False,
    )
    assert r_ok.status_code == 302
    loc = urlparse(r_ok.headers["location"])
    qs = parse_qs(loc.query)
    assert qs["state"] == ["xyz123"]
    code = qs["code"][0]

    # 5. Wrong PKCE verifier fails
    r_bad_tok = client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "code_verifier": "wrong-verifier-1234567890",
        },
    )
    assert r_bad_tok.status_code == 400
    assert r_bad_tok.json()["error"] == "invalid_grant"

    # 6. Correct PKCE verifier succeeds
    r_tok = client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "code_verifier": verifier,
        },
    )
    assert r_tok.status_code == 200
    tok_data = r_tok.json()
    assert tok_data["token_type"] == "Bearer"
    access_token = tok_data["access_token"]

    # 7. Replay of single-use auth code is rejected
    r_replay = client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "code_verifier": verifier,
        },
    )
    assert r_replay.status_code == 400
    assert r_replay.json()["error"] == "invalid_grant"

    # 8. Issued OAuth token works directly on /mcp
    r_tools = client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json, text/event-stream",
        },
    )
    assert r_tools.status_code == 200
    tool_names = {t["name"] for t in r_tools.json()["result"]["tools"]}
    assert len(tool_names) == 8
