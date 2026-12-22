from __future__ import annotations

import base64
import hashlib
import hmac
import html
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Form, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import OAuthClient, OAuthCode, User
from app.security import issue_auth_token, verify_password

router = APIRouter()

_CODE_TTL_SECONDS = 300
_SCOPE = "mcp:tools"


def _base_url(request: Request) -> str:
    cfg = (get_settings().public_base_url or "").strip().rstrip("/")
    if cfg and "localhost" not in cfg and "127.0.0.1" not in cfg:
        return cfg
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "http"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}".rstrip("/")


def _hash_code(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def _pkce_s256(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def _oauth_error(error: str, description: str, status_code: int = 400) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": error, "error_description": description},
    )


def _render_authorize_html(
    *,
    client_name: str,
    client_id: str,
    redirect_uri: str,
    state: str,
    code_challenge: str,
    code_challenge_method: str,
    scope: str,
    error_msg: str = "",
) -> str:
    esc = html.escape
    err_block = (
        f'<div class="err">{esc(error_msg)}</div>'
        if error_msg
        else ""
    )
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize {esc(client_name)} - Twiggy Genie</title>
  <style>
    body {{
      margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      background: #fafaf9; color: #1c1917; min-height: 100vh;
      display: flex; align-items: center; justify-content: center; padding: 16px;
    }}
    .card {{
      width: 100%; max-width: 410px; background: #fff; border: 1px solid #e7e5e4;
      border-radius: 20px; padding: 28px; box-shadow: 0 18px 40px -20px rgba(28,25,23,.2);
    }}
    .brand {{ display: flex; align-items: center; gap: 10px; margin-bottom: 18px; font-weight: 800; font-size: 18px; }}
    .badge {{
      display: inline-flex; width: 36px; height: 36px; border-radius: 10px;
      background: #f97316; color: #fff; align-items: center; justify-content: center; font-size: 20px;
    }}
    h1 {{ font-size: 19px; margin: 0 0 6px; }}
    p {{ font-size: 13px; color: #57534e; margin: 0 0 18px; line-height: 1.45; }}
    .scope {{
      background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412;
      border-radius: 12px; padding: 10px 12px; font-size: 12px; font-weight: 600; margin-bottom: 16px;
    }}
    .err {{
      background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c;
      border-radius: 10px; padding: 9px 12px; font-size: 12px; font-weight: 600; margin-bottom: 14px;
    }}
    label {{ display: block; font-size: 12px; font-weight: 700; color: #44403c; margin-bottom: 5px; }}
    input[type="email"], input[type="password"] {{
      width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 12px;
      border: 1px solid #d6d3d1; font-size: 14px; margin-bottom: 12px;
    }}
    button {{
      width: 100%; padding: 11px 16px; border: 0; border-radius: 12px;
      background: #f97316; color: #fff; font-weight: 800; font-size: 14px; cursor: pointer;
    }}
    button:hover {{ background: #ea580c; }}
    .hint {{ margin-top: 14px; font-size: 11px; color: #78716c; text-align: center; line-height: 1.5; }}
    code {{ background: #f5f5f4; padding: 1px 5px; border-radius: 5px; font-size: 11px; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="badge">T</span><span>Twiggy Genie MCP</span></div>
    <h1>Connect {esc(client_name)}</h1>
    <p>Sign in with your Twiggy account to grant this MCP client access to your food-ordering tools.</p>
    <div class="scope">Scope: {esc(scope)} (search menus, manage basket, preview &amp; track orders)</div>
    {err_block}
    <form method="post" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="{esc(client_id)}" />
      <input type="hidden" name="redirect_uri" value="{esc(redirect_uri)}" />
      <input type="hidden" name="state" value="{esc(state)}" />
      <input type="hidden" name="code_challenge" value="{esc(code_challenge)}" />
      <input type="hidden" name="code_challenge_method" value="{esc(code_challenge_method)}" />
      <input type="hidden" name="scope" value="{esc(scope)}" />
      <label for="email">Email</label>
      <input id="email" name="email" type="email" required placeholder="demo.veg@twiggy.local" autocomplete="email" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" required placeholder="password123" autocomplete="current-password" />
      <button type="submit">Authorize &amp; Connect</button>
    </form>
    <div class="hint">
      Demo accounts: <code>demo.veg@twiggy.local</code>, <code>demo.jain@twiggy.local</code>,
      <code>demo.nonveg@twiggy.local</code> (password: <code>password123</code>)
    </div>
  </div>
</body>
</html>"""


@router.get("/.well-known/oauth-protected-resource")
@router.get("/.well-known/oauth-protected-resource/mcp")
def oauth_protected_resource(request: Request):
    base = _base_url(request)
    return {
        "resource": f"{base}/mcp",
        "authorization_servers": [base],
        "bearer_methods_supported": ["header"],
        "scopes_supported": [_SCOPE],
    }


@router.get("/.well-known/oauth-authorization-server")
def oauth_authorization_server(request: Request):
    base = _base_url(request)
    return {
        "issuer": base,
        "authorization_endpoint": f"{base}/oauth/authorize",
        "token_endpoint": f"{base}/oauth/token",
        "registration_endpoint": f"{base}/oauth/register",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": [_SCOPE],
    }


@router.post("/oauth/register", status_code=201)
async def oauth_register(request: Request, db: Session = Depends(get_db)):
    try:
        body = await request.json()
    except Exception:
        return _oauth_error("invalid_client_metadata", "Request body must be valid JSON.")

    redirect_uris = body.get("redirect_uris")
    if not isinstance(redirect_uris, list) or not redirect_uris:
        return _oauth_error("invalid_redirect_uri", "redirect_uris must be a non-empty list.")
    clean_uris: list[str] = []
    for uri in redirect_uris:
        if not isinstance(uri, str) or not (uri.startswith("https://") or uri.startswith("http://localhost") or uri.startswith("http://127.0.0.1")):
            return _oauth_error("invalid_redirect_uri", "Each redirect_uri must use https:// or localhost http://.")
        clean_uris.append(uri.strip())

    client_name = str(body.get("client_name") or "MCP Client").strip()[:120]
    client_id = f"twg_{secrets.token_urlsafe(18)}"
    client = OAuthClient(
        client_id=client_id,
        client_name=client_name,
        redirect_uris=clean_uris,
    )
    db.add(client)
    db.commit()

    return {
        "client_id": client_id,
        "client_name": client_name,
        "redirect_uris": clean_uris,
        "grant_types": ["authorization_code"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }


@router.get("/oauth/authorize", response_class=HTMLResponse)
def oauth_authorize_get(
    client_id: str = Query(...),
    redirect_uri: str = Query(...),
    response_type: str = Query("code"),
    code_challenge: str = Query(...),
    code_challenge_method: str = Query("S256"),
    state: str = Query(""),
    scope: str = Query(_SCOPE),
    db: Session = Depends(get_db),
):
    if response_type != "code":
        return HTMLResponse("Unsupported response_type (expected 'code').", status_code=400)
    if code_challenge_method != "S256" or len(code_challenge.strip()) < 20:
        return HTMLResponse("PKCE S256 code_challenge is required.", status_code=400)

    client = db.get(OAuthClient, client_id)
    if not client or redirect_uri not in (client.redirect_uris or []):
        return HTMLResponse("Unknown client_id or unregistered redirect_uri.", status_code=400)

    return HTMLResponse(
        _render_authorize_html(
            client_name=client.client_name,
            client_id=client_id,
            redirect_uri=redirect_uri,
            state=state,
            code_challenge=code_challenge,
            code_challenge_method=code_challenge_method,
            scope=scope or _SCOPE,
        )
    )


@router.post("/oauth/authorize")
def oauth_authorize_post(
    client_id: str = Form(...),
    redirect_uri: str = Form(...),
    state: str = Form(""),
    code_challenge: str = Form(...),
    code_challenge_method: str = Form("S256"),
    scope: str = Form(_SCOPE),
    email: str = Form(...),
    password: str = Form(...),
    db: Session = Depends(get_db),
):
    if code_challenge_method != "S256" or len(code_challenge.strip()) < 20:
        return HTMLResponse("PKCE S256 code_challenge is required.", status_code=400)

    client = db.get(OAuthClient, client_id)
    if not client or redirect_uri not in (client.redirect_uris or []):
        return HTMLResponse("Unknown client_id or unregistered redirect_uri.", status_code=400)

    user = db.scalar(select(User).where(User.email == email.strip().lower()))
    if not user or not verify_password(password, user.password_hash):
        return HTMLResponse(
            _render_authorize_html(
                client_name=client.client_name,
                client_id=client_id,
                redirect_uri=redirect_uri,
                state=state,
                code_challenge=code_challenge,
                code_challenge_method=code_challenge_method,
                scope=scope or _SCOPE,
                error_msg="Invalid email or password. Try again.",
            ),
            status_code=401,
        )

    raw_code = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    auth_code = OAuthCode(
        code_hash=_hash_code(raw_code),
        client_id=client_id,
        user_id=user.id,
        redirect_uri=redirect_uri,
        code_challenge=code_challenge.strip(),
        code_challenge_method="S256",
        scope=scope or _SCOPE,
        expires_at=now + timedelta(seconds=_CODE_TTL_SECONDS),
    )
    db.add(auth_code)
    db.commit()

    params: dict[str, str] = {"code": raw_code}
    if state:
        params["state"] = state
    sep = "&" if "?" in redirect_uri else "?"
    return RedirectResponse(url=f"{redirect_uri}{sep}{urlencode(params)}", status_code=302)


@router.post("/oauth/token")
async def oauth_token(request: Request, db: Session = Depends(get_db)):
    ctype = (request.headers.get("content-type") or "").lower()
    if "application/json" in ctype:
        data = await request.json()
    else:
        form = await request.form()
        data = dict(form)

    grant_type = str(data.get("grant_type") or "")
    if grant_type != "authorization_code":
        return _oauth_error("unsupported_grant_type", "Only authorization_code is supported.")

    code = str(data.get("code") or "").strip()
    client_id = str(data.get("client_id") or "").strip()
    redirect_uri = str(data.get("redirect_uri") or "").strip()
    code_verifier = str(data.get("code_verifier") or "").strip()

    if not code or not client_id or not redirect_uri or not code_verifier:
        return _oauth_error("invalid_request", "Missing code, client_id, redirect_uri, or code_verifier.")

    code_hash = _hash_code(code)
    now = datetime.now(timezone.utc)
    # Atomically consume single-use authorization code to prevent replay races.
    row = db.execute(
        select(OAuthCode).where(OAuthCode.code_hash == code_hash)
    ).scalar_one_or_none()
    if not row or row.client_id != client_id or row.redirect_uri != redirect_uri:
        return _oauth_error("invalid_grant", "Invalid authorization code or client mismatch.")
    if row.used_at is not None:
        return _oauth_error("invalid_grant", "Authorization code has already been used.")
    exp = row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < now:
        return _oauth_error("invalid_grant", "Authorization code has expired.")

    try:
        expected = _pkce_s256(code_verifier)
    except UnicodeEncodeError:
        return _oauth_error("invalid_grant", "Invalid code_verifier encoding.")
    if not hmac.compare_digest(expected, row.code_challenge):
        return _oauth_error("invalid_grant", "PKCE verification failed.")

    consumed = db.execute(
        update(OAuthCode)
        .where(OAuthCode.code_hash == code_hash, OAuthCode.used_at.is_(None))
        .values(used_at=now)
    )
    if consumed.rowcount != 1:
        db.rollback()
        return _oauth_error("invalid_grant", "Authorization code has already been used.")

    user = db.get(User, row.user_id)
    if not user:
        db.rollback()
        return _oauth_error("invalid_grant", "User no longer exists.")

    token = issue_auth_token(db, user)
    db.commit()

    return {
        "access_token": token,
        "token_type": "Bearer",
        "expires_in": get_settings().auth_token_ttl_hours * 3600,
        "scope": row.scope or _SCOPE,
    }
