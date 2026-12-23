from __future__ import annotations

import asyncio
import json
import os
import secrets
from contextlib import asynccontextmanager

from fastapi import Body, Depends, FastAPI, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import commerce, extras
from app.oauth import router as oauth_router
from app.rate_limit import SecurityAndRateLimitMiddleware
from app.config import get_settings
from app.db import SessionLocal, get_db, init_db
from app.guardrails import GuardrailError, normalize_allergens, normalize_city_profile
from app.hinglish import normalize_hinglish_query
from app.mcp_server import mcp_authenticated_app, mcp_http_app
from app.models import User
from app.schemas import (
    AddToCartRequest,
    ApprovalOut,
    AuthResponse,
    CartOut,
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    MenuOut,
    OrderOut,
    OrderPreviewOut,
    PlaceOrderRequest,
    PreviewOrderRequest,
    ProfileUpdateRequest,
    SearchRestaurantsOut,
    SignupRequest,
    UpdateCartItemRequest,
    UserProfileOut,
)
from app.security import get_current_user, hash_password, issue_auth_token, verify_password
from app.seed import reset_demo_user, seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if get_settings().seed_on_startup:
        seed_database()
    async with mcp_http_app.router.lifespan_context(mcp_http_app):
        yield


app = FastAPI(
    title="Twiggy Genie Commerce API & MCP Server",
    version="0.1.0",
    description="Commerce API and remote Streamable HTTP MCP server for Twiggy Genie.",
    lifespan=lifespan,
)

_settings = get_settings()
_origins = [o.strip() for o in _settings.cors_origins.split(",") if o.strip()] or ["*"]

app.add_middleware(SecurityAndRateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=("*" not in _origins),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(oauth_router)


@app.exception_handler(GuardrailError)
async def guardrail_error_handler(_request: Request, exc: GuardrailError):
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


@app.get("/health")
def health():
    return {"status": "ok", "service": "twiggy-genie-backend"}


@app.get("/api/meta")
def api_meta():
    """Public contract metadata so frontends & external MCP clients stay decoupled from internals."""
    s = get_settings()
    return {
        "service": "twiggy-genie-core",
        "contract_version": s.contract_version,
        "mcp_endpoint": "/mcp",
        "mcp_transport": "streamable_http",
        "eval_token_endpoint": "/api/eval/token",
        "approval_mode": s.approval_mode,
        "high_value_threshold_rupees": s.high_value_order_threshold,
        "delivery_fee_rupees": s.delivery_fee_rupees,
        "supported_diets": ["veg", "jain", "eggetarian", "nonveg"],
        "mcp_tools": [
            "search_restaurants",
            "get_menu",
            "add_to_cart",
            "view_cart",
            "preview_order",
            "place_order",
            "track_order",
            "cancel_order",
        ],
    }


# ---------- Required eval contract ----------


@app.post("/api/eval/token", response_model=EvalTokenResponse)
def eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)):
    token, user = commerce.create_eval_user_and_token(db, payload)
    return EvalTokenResponse(token=token, user_id=user.id, profile=commerce.user_to_profile(user))


# ---------- Auth & Profile (M1) ----------


def _set_session_cookie(response: Response, token: str) -> None:
    is_prod = bool(os.getenv("VERCEL") or os.getenv("ENVIRONMENT") == "production")
    response.set_cookie(
        key="twiggy_session",
        value=token,
        httponly=True,
        samesite="lax",
        secure=is_prod,
        path="/",
        max_age=get_settings().auth_token_ttl_hours * 3600,
    )


@app.post("/api/auth/signup", response_model=AuthResponse, status_code=201)
def signup(payload: SignupRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)):
        raise GuardrailError("EMAIL_EXISTS", "An account with this email already exists.", status_code=409)

    city, lat, lng, default_addr = normalize_city_profile(payload.city)
    allergens_provided = ("allergens" in payload.model_fields_set) and (payload.allergens is not None)
    user = User(
        id=f"usr_{secrets.token_hex(6)}",
        email=email,
        password_hash=hash_password(payload.password),
        name=payload.name.strip() or "Twiggy User",
        address=(payload.address or default_addr).strip(),
        city=city,
        lat=lat,
        lng=lng,
        diet=payload.diet,
        allergens=normalize_allergens(payload.allergens or []),
        allergens_confirmed=allergens_provided,
        default_budget=payload.default_budget,
        is_eval_user=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = issue_auth_token(db, user)
    _set_session_cookie(response, token)
    return AuthResponse(token=token, user=commerce.user_to_profile(user))


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise GuardrailError("INVALID_CREDENTIALS", "Invalid email or password.", status_code=401)
    # Demo accounts reset on normal app login, but preserve pending approvals/carts when signing in from approval/onboarding links.
    if not payload.preserve_session:
        reset_demo_user(db, user)
    token = issue_auth_token(db, user)
    # Also set HttpOnly session cookie so browser approval & onboarding pages auto-detect the signed-in session.
    _set_session_cookie(response, token)
    return AuthResponse(token=token, user=commerce.user_to_profile(user))


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(key="twiggy_session", path="/")
    return {"ok": True}


@app.get("/api/auth/me", response_model=UserProfileOut)
def get_me(user: User = Depends(get_current_user)):
    return commerce.user_to_profile(user)


@app.put("/api/auth/profile", response_model=UserProfileOut)
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.name is not None:
        user.name = payload.name.strip() or user.name
    address_changed = False
    if payload.city is not None:
        city, lat, lng, default_addr = normalize_city_profile(payload.city)
        if city != user.city:
            address_changed = True
        user.city = city
        user.lat = lat
        user.lng = lng
        if payload.address is None and user.address.startswith("Central "):
            user.address = default_addr
    if payload.address is not None:
        new_addr = payload.address.strip() or user.address
        if new_addr != user.address:
            address_changed = True
        user.address = new_addr
    if address_changed:
        user.address_version = (user.address_version or 1) + 1
    if payload.diet is not None:
        user.diet = payload.diet
    if payload.allergens is not None:
        user.allergens = normalize_allergens(payload.allergens)
        user.allergens_confirmed = True
    if payload.default_budget is not None:
        user.default_budget = payload.default_budget
    db.commit()
    db.refresh(user)
    return commerce.user_to_profile(user)


# ---------- Commerce API (M2) ----------


@app.get("/api/restaurants", response_model=SearchRestaurantsOut)
def list_restaurants(
    city: str | None = None,
    cuisine: str | None = None,
    veg_only: bool = False,
    jain_only: bool = False,
    max_price: int | None = Query(default=None, ge=0),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    max_eta_minutes: int | None = Query(default=None, ge=1),
    query: str | None = None,
    open_only: bool = False,
    exclude_allergens: str | None = None,
    min_spice: int | None = Query(default=None, ge=0, le=5),
    max_spice: int | None = Query(default=None, ge=0, le=5),
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    excl = [a.strip() for a in exclude_allergens.split(",")] if exclude_allergens else None
    return commerce.search_restaurants(
        db,
        user,
        city=city,
        cuisine=cuisine,
        veg_only=veg_only,
        jain_only=jain_only,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        query=query,
        open_only=open_only,
        exclude_allergens=excl,
        min_spice=min_spice,
        max_spice=max_spice,
        limit=limit,
    )


@app.get("/api/restaurants/{restaurant_id}/menu", response_model=MenuOut)
def restaurant_menu(
    restaurant_id: str,
    query: str | None = None,
    veg_type: str | None = None,
    jain_only: bool = False,
    max_price: int | None = Query(default=None, ge=0),
    max_spice: int | None = Query(default=None, ge=0, le=5),
    min_spice: int | None = Query(default=None, ge=0, le=5),
    exclude_allergens: str | None = None,
    safe_only: bool = False,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    excl = [a.strip() for a in exclude_allergens.split(",")] if exclude_allergens else None
    return commerce.get_menu(
        db,
        user,
        restaurant_id,
        query=query,
        veg_type=veg_type,
        jain_only=jain_only,
        max_price=max_price,
        max_spice=max_spice,
        min_spice=min_spice,
        exclude_allergens=excl,
        safe_only=safe_only,
    )


@app.get("/api/cart", response_model=CartOut)
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.view_cart(db, user)


@app.post("/api/cart/items", response_model=CartOut)
def post_cart_item(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return commerce.add_to_cart(db, user, dish_id=payload.dish_id, quantity=payload.quantity, notes=payload.notes)


@app.patch("/api/cart/items/{dish_id}", response_model=CartOut)
def patch_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return commerce.update_cart_item(db, user, dish_id=dish_id, quantity=payload.quantity)


@app.delete("/api/cart/items/{dish_id}", response_model=CartOut)
def delete_cart_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return commerce.remove_from_cart(db, user, dish_id=dish_id)


@app.delete("/api/cart", response_model=CartOut)
def delete_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.clear_cart(db, user)


@app.post("/api/orders/preview", response_model=OrderPreviewOut)
def post_preview_order(
    payload: PreviewOrderRequest | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addr = payload.delivery_address if payload else None
    return commerce.preview_order(db, user, delivery_address=addr)


@app.post("/api/orders", response_model=OrderOut, status_code=201)
def post_place_order(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return commerce.place_order(
        db,
        user,
        confirmation_id=payload.confirmation_id,
        confirm_high_value=payload.confirm_high_value,
    )


@app.get("/api/orders", response_model=list[OrderOut])
def get_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.list_orders(db, user)


@app.get("/api/orders/{order_id}", response_model=OrderOut)
def get_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.track_order(db, user, order_id=order_id)


@app.post("/api/orders/{order_id}/cancel", response_model=OrderOut)
def post_cancel_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.cancel_order(db, user, order_id=order_id)


@app.post("/api/orders/{order_id}/advance", response_model=OrderOut)
def post_advance_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.advance_order(db, user, order_id=order_id)


# ---------- G3: Live Order Tracking via SSE ----------


@app.get("/api/orders/{order_id}/events")
async def stream_order_events(
    order_id: str,
    max_events: int = Query(default=20, ge=1, le=60),
    interval_seconds: float = Query(default=2.0, ge=0.2, le=10.0),
    user: User = Depends(get_current_user),
):
    """Server-Sent Events stream pushing order lifecycle transitions (serverless-friendly bounded stream)."""
    user_id = user.id

    async def event_gen():
        last_status = None
        for i in range(max_events):
            with SessionLocal() as db:
                u = db.get(User, user_id)
                if not u:
                    break
                try:
                    out = commerce.track_order(db, u, order_id=order_id)
                except GuardrailError as exc:
                    yield f"event: error\ndata: {json.dumps(exc.to_dict())}\n\n"
                    return
                if out.status != last_status or i == 0:
                    last_status = out.status
                    yield f"event: status\ndata: {json.dumps(out.model_dump())}\n\n"
                if out.status in ("DELIVERED", "CANCELLED"):
                    yield f"event: done\ndata: {json.dumps({'order_id': out.order_id, 'status': out.status})}\n\n"
                    return
            await asyncio.sleep(interval_seconds)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


# ---------- G2: Preference Memory from Past Orders ----------


@app.get("/api/preferences/summary")
def get_preferences(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return extras.get_preference_summary(db, user)


# ---------- B2: Hinglish Query Normalization ----------


@app.post("/api/nlu/normalize-hinglish")
def post_normalize_hinglish(payload: dict = Body(...)):
    return normalize_hinglish_query(str(payload.get("text", "")))


# ---------- B3: Group Orders (Friend Add Mode + No Money Mode) ----------


@app.post("/api/groups", status_code=201)
def post_create_group(
    payload: dict = Body(default_factory=dict),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.create_group_order(
        db,
        user,
        title=str(payload.get("title", "Group Order")),
        hide_prices=bool(payload.get("hide_prices", False)),
        ttl_minutes=int(payload.get("ttl_minutes", 120)),
    )


@app.post("/api/groups/{invite_code}/join")
def post_join_group(
    invite_code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.join_group_order(db, user, invite_code=invite_code)


@app.get("/api/groups/{invite_code}")
def get_group(
    invite_code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Authenticated group read. Strictly strips all money fields for participants when hide_prices=True."""
    return extras.get_group_order(db, user, invite_code=invite_code)


@app.get("/api/groups/{invite_code}/events")
async def stream_group_events(
    invite_code: str,
    max_events: int = Query(default=20, ge=1, le=60),
    interval_seconds: float = Query(default=1.5, ge=0.2, le=10.0),
    user: User = Depends(get_current_user),
):
    """Authenticated SSE live group basket updates, filtered server-side per subscriber role and hide_prices."""
    user_id = user.id

    async def event_gen():
        last_ver = -1
        for i in range(max_events):
            with SessionLocal() as db:
                u = db.get(User, user_id)
                if not u:
                    break
                try:
                    data = extras.get_group_order(db, u, invite_code=invite_code)
                except GuardrailError as exc:
                    yield f"event: error\ndata: {json.dumps(exc.to_dict())}\n\n"
                    return
                ver = int(data.get("basket_version", 1))
                if ver != last_ver or i == 0:
                    last_ver = ver
                    yield f"event: basket\ndata: {json.dumps(data)}\n\n"
                if data.get("status") in ("ORDERED", "REVOKED", "EXPIRED"):
                    yield f"event: done\ndata: {json.dumps({'invite_code': data['invite_code'], 'status': data['status']})}\n\n"
                    return
            await asyncio.sleep(interval_seconds)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@app.post("/api/groups/{invite_code}/items")
def post_group_item(
    invite_code: str,
    payload: dict = Body(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.add_group_order_item(
        db,
        user,
        invite_code=invite_code,
        dish_id=str(payload.get("dish_id", "")),
        quantity=int(payload.get("quantity", 1)),
    )


@app.patch("/api/groups/{invite_code}/items/{item_id}")
def patch_group_item(
    invite_code: str,
    item_id: int,
    payload: dict = Body(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.update_group_order_item(
        db,
        user,
        invite_code=invite_code,
        item_id=item_id,
        quantity=int(payload.get("quantity", 1)),
    )


@app.delete("/api/groups/{invite_code}/items/{item_id}")
def delete_group_item(
    invite_code: str,
    item_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.remove_group_order_item(db, user, invite_code=invite_code, item_id=item_id)


@app.delete("/api/groups/{invite_code}/members/{member_user_id}")
def delete_group_member(
    invite_code: str,
    member_user_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.remove_group_member(db, user, invite_code=invite_code, member_user_id=member_user_id)


@app.patch("/api/groups/{invite_code}")
def patch_group_settings(
    invite_code: str,
    payload: dict = Body(default_factory=dict),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    hide_prices = bool(payload["hide_prices"]) if "hide_prices" in payload and payload["hide_prices"] is not None else None
    title = str(payload["title"]) if "title" in payload and payload["title"] is not None else None
    return extras.update_group_settings(db, user, invite_code=invite_code, hide_prices=hide_prices, title=title)


@app.post("/api/groups/{invite_code}/lock")
def post_lock_group(invite_code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return extras.set_group_lock(db, user, invite_code=invite_code, locked=True)


@app.post("/api/groups/{invite_code}/unlock")
def post_unlock_group(invite_code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return extras.set_group_lock(db, user, invite_code=invite_code, locked=False)


@app.post("/api/groups/{invite_code}/revoke")
def post_revoke_group(invite_code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return extras.revoke_group_order(db, user, invite_code=invite_code)


@app.post("/api/groups/{invite_code}/checkout", status_code=201)
def post_checkout_group(
    invite_code: str,
    payload: dict = Body(default_factory=dict),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.checkout_group_order(
        db,
        user,
        invite_code=invite_code,
        confirm_high_value=bool(payload.get("confirm_high_value", False)),
    )


# ---------- B4: Time-of-Day & Weather Suggestions ----------


@app.get("/api/suggestions")
def get_suggestions(
    city: str | None = None,
    live_weather: bool = True,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return extras.get_contextual_suggestions(db, user, city=city, use_live_weather=live_weather)


# ---------- Human Approval / MCP URL-Mode Elicitation ----------


@app.get("/api/approvals", response_model=list[ApprovalOut])
def list_approvals(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.list_pending_approvals(db, user)


@app.get("/api/approvals/{approval_id}", response_model=ApprovalOut)
def get_approval(approval_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.get_approval(db, user, approval_id=approval_id)


@app.post("/api/approvals/{approval_id}/approve", response_model=ApprovalOut)
def post_approve_order(approval_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.approve_pending_approval(db, user, approval_id=approval_id)


@app.post("/api/approvals/{approval_id}/reject", response_model=ApprovalOut)
def post_reject_order(approval_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.reject_pending_approval(db, user, approval_id=approval_id)


@app.get("/onboarding/allergens", response_class=HTMLResponse)
def allergen_onboarding_page():
    """Authenticated human-only allergen confirmation page with cookie auto sign-in."""
    html = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Twiggy Genie · Confirm Allergies</title>
  <link rel="icon" type="image/png" href="/favicon.png?v=2" />
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:1rem; }
    .card { background:#1e293b; border:1px solid #334155; border-radius:18px; max-width:460px; width:100%; padding:1.5rem; box-shadow:0 20px 50px rgba(0,0,0,.45); }
    .brand { display:flex; align-items:center; gap:.5rem; color:#fb923c; font-weight:700; font-size:.85rem; margin-bottom:.5rem; letter-spacing:.02em; }
    h1 { font-size:1.3rem; margin:0 0 .4rem; }
    p { color:#cbd5e1; font-size:.9rem; line-height:1.45; margin:.25rem 0 .9rem; }
    .session { display:none; align-items:center; justify-content:space-between; gap:.5rem; background:#0f172a; border:1px solid #334155; border-radius:10px; padding:.55rem .75rem; font-size:.82rem; color:#e2e8f0; margin-bottom:.9rem; }
    .session button { background:transparent; color:#94a3b8; border:1px solid #475569; padding:.3rem .6rem; font-size:.75rem; margin:0; }
    input[type=email], input[type=password] { width:100%; padding:.7rem .8rem; border-radius:10px; border:1px solid #475569; background:#0f172a; color:#fff; margin:.3rem 0 .7rem; font-size:.92rem; }
    input:focus { outline:2px solid #f97316; border-color:transparent; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:.5rem; margin:.65rem 0 1rem; }
    label.opt { display:flex; align-items:center; gap:.5rem; background:#0f172a; border:1px solid #334155; padding:.55rem .7rem; border-radius:10px; font-size:.9rem; cursor:pointer; }
    label.opt:hover { border-color:#f97316; }
    button { padding:.7rem 1rem; border:0; border-radius:10px; font-weight:600; cursor:pointer; font-size:.9rem; transition:opacity .15s; }
    button:disabled { opacity:.55; cursor:not-allowed; }
    .full { width:100%; }
    .primary { background:#f97316; color:#fff; }
    .save { background:#22c55e; color:#052e16; }
    .banner { display:none; border-radius:10px; padding:.7rem .85rem; font-size:.86rem; line-height:1.4; margin-top:.9rem; }
    .banner.ok { display:block; background:#052e16; border:1px solid #16a34a; color:#bbf7d0; }
    .banner.err { display:block; background:#450a0a; border:1px solid #dc2626; color:#fecaca; }
    .banner.warn { display:block; background:#451a03; border:1px solid #d97706; color:#fde68a; }
    .banner.info { display:block; background:#0f172a; border:1px solid #475569; color:#cbd5e1; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">TWIGGY GENIE · SAFETY CHECK</div>
    <h1>Confirm Food Allergies</h1>
    <p>Only you can confirm or change your allergy profile. Select any allergies below, or leave all unchecked to confirm none.</p>

    <div id="sessionBar" class="session">
      <span id="sessionText">Signed in</span>
      <button type="button" onclick="signOut()">Switch account</button>
    </div>

    <form id="loginBox" onsubmit="event.preventDefault(); signIn();" style="display:none;">
      <input id="email" type="email" autocomplete="email" placeholder="Email (e.g. demo.veg@twiggy.local)" required />
      <input id="password" type="password" autocomplete="current-password" placeholder="Password" required />
      <button id="btnSignIn" class="primary full" type="submit">Sign In</button>
    </form>

    <div id="formBox" style="display:none;">
      <div class="grid">
        <label class="opt"><input type="checkbox" value="peanut" /> Peanut</label>
        <label class="opt"><input type="checkbox" value="dairy" /> Dairy</label>
        <label class="opt"><input type="checkbox" value="gluten" /> Gluten</label>
        <label class="opt"><input type="checkbox" value="soy" /> Soy</label>
        <label class="opt"><input type="checkbox" value="shellfish" /> Shellfish</label>
        <label class="opt"><input type="checkbox" value="tree_nut" /> Tree Nut</label>
        <label class="opt"><input type="checkbox" value="egg" /> Egg</label>
      </div>
      <button id="btnSave" class="save full" type="button" onclick="saveAllergens()">Save &amp; Confirm Allergies</button>
    </div>

    <div id="banner" class="banner info">Checking your Twiggy session...</div>
  </div>
  <script>
    function showBanner(kind, text) {
      const b = document.getElementById('banner');
      b.style.display = 'block';
      b.className = 'banner ' + kind;
      b.textContent = text;
    }
    function hideBanner() {
      const b = document.getElementById('banner');
      b.style.display = 'none';
      b.className = 'banner';
      b.textContent = '';
    }
    function applyUser(u) {
      document.getElementById('loginBox').style.display = 'none';
      document.getElementById('formBox').style.display = 'block';
      document.getElementById('sessionBar').style.display = 'flex';
      document.getElementById('sessionText').textContent = 'Signed in as ' + (u.name || u.email) + ' (' + u.email + ')';
      const saved = new Set((u.allergens || []).map(a => String(a).toLowerCase()));
      document.querySelectorAll('input[type=checkbox]').forEach(cb => { cb.checked = saved.has(cb.value); });
      if (u.allergens_confirmed) {
        showBanner('info', 'Allergies currently confirmed: ' + (saved.size ? Array.from(saved).join(', ') : 'None') + '. Update anytime below.');
      } else {
        showBanner('warn', 'Please confirm your allergies to continue ordering.');
      }
    }
    async function initSession() {
      try {
        const r = await fetch('/api/auth/me', { credentials: 'include' });
        if (r.ok) {
          applyUser(await r.json());
          return;
        }
      } catch (_) {}
      document.getElementById('loginBox').style.display = 'block';
      document.getElementById('formBox').style.display = 'none';
      document.getElementById('sessionBar').style.display = 'none';
      hideBanner();
    }
    async function signIn() {
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      if (!email || !password) { showBanner('err', 'Please enter both email and password.'); return; }
      const btn = document.getElementById('btnSignIn');
      btn.disabled = true; btn.textContent = 'Signing in...';
      try {
        const r = await fetch('/api/auth/login', {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, preserve_session: true })
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          const msg = r.status === 429 ? 'Too many attempts. Please wait a minute and try again.'
            : (data.message || data.detail || 'Invalid email or password.');
          showBanner('err', msg);
          return;
        }
        applyUser(data.user || data);
      } catch (_) {
        showBanner('err', 'Network error while signing in. Please try again.');
      } finally {
        btn.disabled = false; btn.textContent = 'Sign In';
      }
    }
    async function signOut() {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
      await initSession();
    }
    async function saveAllergens() {
      const btn = document.getElementById('btnSave');
      btn.disabled = true; btn.textContent = 'Saving...';
      try {
        const checked = Array.from(document.querySelectorAll('input[type=checkbox]:checked')).map(c => c.value);
        const r = await fetch('/api/auth/profile', {
          method: 'PUT', credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ allergens: checked })
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          showBanner('err', data.message || data.detail || 'Could not save allergies. Please sign in again.');
          return;
        }
        const list = (data.allergens || []).length ? data.allergens.join(', ') : 'None';
        showBanner('ok', 'Saved and confirmed! Allergies: ' + list + '. You can return to your chat now.');
      } catch (_) {
        showBanner('err', 'Network error while saving allergies. Please try again.');
      } finally {
        btn.disabled = false; btn.textContent = 'Save & Confirm Allergies';
      }
    }
    document.addEventListener('DOMContentLoaded', initSession);
  </script>
</body>
</html>"""
    return HTMLResponse(content=html)


@app.get("/approve/{approval_id}", response_class=HTMLResponse)
def approval_page(approval_id: str):
    """Authenticated Twiggy approval page with cookie auto sign-in. NEVER auto-approves on load."""
    safe_id = "".join(c for c in approval_id if c.isalnum() or c in "-_")
    html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Twiggy Genie · Approve Order {safe_id}</title>
  <link rel="icon" type="image/png" href="/favicon.png?v=2" />
  <style>
    * {{ box-sizing: border-box; }}
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:1rem; }}
    .card {{ background:#1e293b; border:1px solid #334155; border-radius:18px; max-width:480px; width:100%; padding:1.5rem; box-shadow:0 20px 50px rgba(0,0,0,.45); }}
    .brand {{ display:flex; align-items:center; gap:.5rem; color:#fb923c; font-weight:700; font-size:.85rem; margin-bottom:.5rem; letter-spacing:.02em; }}
    h1 {{ font-size:1.3rem; margin:0 0 .35rem; }}
    p {{ color:#cbd5e1; font-size:.88rem; line-height:1.45; margin:.2rem 0 .85rem; }}
    .meta {{ color:#94a3b8; font-size:.78rem; margin-bottom:.75rem; }}
    .session {{ display:none; align-items:center; justify-content:space-between; gap:.5rem; background:#0f172a; border:1px solid #334155; border-radius:10px; padding:.55rem .75rem; font-size:.82rem; color:#e2e8f0; margin-bottom:.9rem; }}
    .session button {{ background:transparent; color:#94a3b8; border:1px solid #475569; padding:.3rem .6rem; font-size:.75rem; margin:0; }}
    input {{ width:100%; padding:.7rem .8rem; border-radius:10px; border:1px solid #475569; background:#0f172a; color:#fff; margin:.3rem 0 .7rem; font-size:.92rem; }}
    input:focus {{ outline:2px solid #f97316; border-color:transparent; }}
    .summary {{ display:none; background:#0f172a; border:1px solid #334155; border-radius:12px; padding:.9rem; margin:.75rem 0 1rem; }}
    .summary .row {{ display:flex; justify-content:space-between; gap:.75rem; font-size:.88rem; padding:.3rem 0; border-bottom:1px solid #1e293b; }}
    .summary .row:last-child {{ border-bottom:0; }}
    .summary .total {{ font-weight:700; font-size:1rem; color:#fb923c; padding-top:.55rem; margin-top:.25rem; border-top:1px solid #334155; border-bottom:0; }}
    .summary .addr {{ font-size:.8rem; color:#94a3b8; margin-top:.35rem; }}
    .btnRow {{ display:flex; gap:.6rem; }}
    button {{ padding:.72rem 1rem; border:0; border-radius:10px; font-weight:600; cursor:pointer; font-size:.9rem; transition:opacity .15s; }}
    button:disabled {{ opacity:.55; cursor:not-allowed; }}
    .full {{ width:100%; }}
    .grow {{ flex:1; }}
    .primary {{ background:#f97316; color:#fff; }}
    .approve {{ background:#22c55e; color:#052e16; }}
    .danger {{ background:#ef4444; color:#fff; }}
    .banner {{ display:none; border-radius:10px; padding:.7rem .85rem; font-size:.86rem; line-height:1.4; margin-top:.85rem; }}
    .banner.ok {{ display:block; background:#052e16; border:1px solid #16a34a; color:#bbf7d0; }}
    .banner.err {{ display:block; background:#450a0a; border:1px solid #dc2626; color:#fecaca; }}
    .banner.warn {{ display:block; background:#451a03; border:1px solid #d97706; color:#fde68a; }}
    .banner.info {{ display:block; background:#0f172a; border:1px solid #475569; color:#cbd5e1; }}
    .stateBox {{ display:none; border-radius:12px; padding:.9rem 1rem; text-align:center; margin-top:.75rem; font-weight:600; font-size:.95rem; line-height:1.4; }}
    .stateBox small {{ display:block; font-weight:400; font-size:.82rem; margin-top:.25rem; opacity:.9; }}
    .stateBox.ok {{ display:block; background:#052e16; border:1px solid #16a34a; color:#bbf7d0; }}
    .stateBox.err {{ display:block; background:#450a0a; border:1px solid #dc2626; color:#fecaca; }}
    .stateBox.warn {{ display:block; background:#451a03; border:1px solid #d97706; color:#fde68a; }}
    .stateBox.info {{ display:block; background:#0f172a; border:1px solid #475569; color:#cbd5e1; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">TWIGGY GENIE · ORDER APPROVAL</div>
    <h1>Review &amp; Approve Order</h1>
    <p>Loading this page never approves an order. Review the exact total and delivery address below, then approve or reject.</p>
    <div class="meta">Approval ID: <strong style="color:#e2e8f0;">{safe_id}</strong></div>

    <div id="sessionBar" class="session">
      <span id="sessionText">Signed in</span>
      <button type="button" onclick="signOut()">Switch account</button>
    </div>

    <form id="loginBox" onsubmit="event.preventDefault(); signInAndLoad();" style="display:none;">
      <input id="email" type="email" autocomplete="email" placeholder="Email (e.g. demo.veg@twiggy.local)" required />
      <input id="password" type="password" autocomplete="current-password" placeholder="Password" required />
      <button id="btnSignIn" class="primary full" type="submit">Sign In &amp; Review</button>
    </form>

    <div id="summary" class="summary"></div>

    <div id="actions" class="btnRow" style="display:none;">
      <button class="approve grow" id="btnApprove" type="button" onclick="decide('approve')">Approve Order</button>
      <button class="danger" id="btnReject" type="button" onclick="decide('reject')">Reject</button>
    </div>

    <div id="stateBox" class="stateBox"></div>
    <div id="banner" class="banner info">Checking your Twiggy session...</div>
  </div>
  <script>
    const ID = "{safe_id}";
    function showBanner(kind, text) {{
      const b = document.getElementById('banner');
      b.style.display = 'block';
      b.className = 'banner ' + kind;
      b.textContent = text;
    }}
    function hideBanner() {{
      const b = document.getElementById('banner');
      b.style.display = 'none';
      b.className = 'banner';
      b.textContent = '';
    }}
    function showStateBox(kind, title, subtitle) {{
      const s = document.getElementById('stateBox');
      s.style.display = 'block';
      s.className = 'stateBox ' + kind;
      s.textContent = '';
      const t = document.createElement('div');
      t.textContent = title;
      s.appendChild(t);
      if (subtitle) {{
        const sm = document.createElement('small');
        sm.textContent = subtitle;
        s.appendChild(sm);
      }}
    }}
    function hideStateBox() {{
      const s = document.getElementById('stateBox');
      s.style.display = 'none';
      s.className = 'stateBox';
      s.textContent = '';
    }}
    function renderSummary(data) {{
      const box = document.getElementById('summary');
      box.textContent = '';
      const head = document.createElement('div');
      head.style.fontWeight = '700';
      head.style.marginBottom = '.35rem';
      head.textContent = data.restaurant_name || 'Twiggy Order';
      box.appendChild(head);
      (data.items || []).forEach(it => {{
        const row = document.createElement('div');
        row.className = 'row';
        const left = document.createElement('span');
        left.textContent = (it.quantity || 1) + 'x ' + (it.dish_name || it.name || it.dish_id);
        const right = document.createElement('span');
        const line = it.line_total != null ? it.line_total : ((it.unit_price != null ? it.unit_price : it.price || 0) * (it.quantity || 1));
        right.textContent = '₹' + line;
        row.appendChild(left); row.appendChild(right);
        box.appendChild(row);
      }});
      const tot = document.createElement('div');
      tot.className = 'row total';
      const tl = document.createElement('span'); tl.textContent = 'Total to pay';
      const tr = document.createElement('span'); tr.textContent = '₹' + (data.total || 0);
      tot.appendChild(tl); tot.appendChild(tr);
      box.appendChild(tot);
      if (data.delivery_address) {{
        const addr = document.createElement('div');
        addr.className = 'addr';
        addr.textContent = 'Deliver to: ' + data.delivery_address;
        box.appendChild(addr);
      }}
      box.style.display = 'block';
    }}
    function applyStatusUI(status) {{
      if (status === 'APPROVED') {{
        document.getElementById('actions').style.display = 'none';
        hideBanner();
        showStateBox('ok', 'Order Approved!', 'Return to your chat or MCP client to complete placing this order.');
      }} else if (status === 'CONSUMED') {{
        document.getElementById('actions').style.display = 'none';
        hideBanner();
        showStateBox('info', 'Order Already Placed', 'This approval has already been used.');
      }} else if (status === 'REJECTED') {{
        document.getElementById('actions').style.display = 'none';
        hideBanner();
        showStateBox('err', 'Order Rejected', 'No order was placed. You can close this tab or start again in chat.');
      }} else if (status === 'EXPIRED') {{
        document.getElementById('actions').style.display = 'none';
        hideBanner();
        showStateBox('warn', 'Approval Expired', 'This approval link has expired. Please preview your order again to retry.');
      }} else {{
        hideStateBox();
        document.getElementById('actions').style.display = 'flex';
        showBanner('warn', 'Waiting for your explicit approval.');
      }}
    }}
    async function initSession() {{
      document.getElementById('summary').style.display = 'none';
      document.getElementById('actions').style.display = 'none';
      hideStateBox();
      try {{
        const r = await fetch('/api/auth/me', {{ credentials: 'include' }});
        if (r.ok) {{
          const u = await r.json();
          document.getElementById('loginBox').style.display = 'none';
          document.getElementById('sessionBar').style.display = 'flex';
          document.getElementById('sessionText').textContent = 'Signed in as ' + (u.name || u.email) + ' (' + u.email + ')';
          await loadApproval();
          return;
        }}
      }} catch (_) {{}}
      document.getElementById('loginBox').style.display = 'block';
      document.getElementById('sessionBar').style.display = 'none';
      hideBanner();
    }}
    async function signInAndLoad() {{
      const email = document.getElementById('email').value.trim();
      const password = document.getElementById('password').value;
      if (!email || !password) {{ showBanner('err', 'Please enter both email and password.'); return; }}
      const btn = document.getElementById('btnSignIn');
      btn.disabled = true; btn.textContent = 'Signing in...';
      try {{
        const r = await fetch('/api/auth/login', {{
          method: 'POST', credentials: 'include',
          headers: {{ 'Content-Type': 'application/json' }},
          body: JSON.stringify({{ email, password, preserve_session: true }})
        }});
        const data = await r.json().catch(() => ({{}}));
        if (!r.ok) {{
          const msg = r.status === 429 ? 'Too many attempts. Please wait a minute and try again.'
            : (data.message || data.detail || 'Invalid email or password.');
          showBanner('err', msg);
          return;
        }}
        const u = data.user || data;
        document.getElementById('loginBox').style.display = 'none';
        document.getElementById('sessionBar').style.display = 'flex';
        document.getElementById('sessionText').textContent = 'Signed in as ' + (u.name || u.email) + ' (' + u.email + ')';
        await loadApproval();
      }} catch (_) {{
        showBanner('err', 'Network error while signing in. Please try again.');
      }} finally {{
        btn.disabled = false; btn.textContent = 'Sign In & Review';
      }}
    }}
    async function signOut() {{
      await fetch('/api/auth/logout', {{ method: 'POST', credentials: 'include' }}).catch(() => {{}});
      await initSession();
    }}
    async function loadApproval() {{
      try {{
        const r = await fetch('/api/approvals/' + encodeURIComponent(ID), {{ credentials: 'include' }});
        const data = await r.json().catch(() => ({{}}));
        if (!r.ok) {{
          document.getElementById('summary').style.display = 'none';
          document.getElementById('actions').style.display = 'none';
          if (r.status === 404) {{
            showBanner('err', 'Approval link not found for this account. Make sure you are signed in to the same Twiggy account that created the preview.');
          }} else if (r.status === 401) {{
            showBanner('err', 'Your session expired. Please sign in again.');
            document.getElementById('loginBox').style.display = 'block';
            document.getElementById('sessionBar').style.display = 'none';
          }} else {{
            showBanner('err', data.message || data.detail || 'Could not load approval details.');
          }}
          return;
        }}
        renderSummary(data);
        applyStatusUI(data.status);
      }} catch (_) {{
        showBanner('err', 'Network error while loading approval details.');
      }}
    }}
    async function decide(action) {{
      const ba = document.getElementById('btnApprove');
      const br = document.getElementById('btnReject');
      ba.disabled = true; br.disabled = true;
      if (action === 'approve') ba.textContent = 'Approving...';
      else br.textContent = 'Rejecting...';
      try {{
        const r = await fetch('/api/approvals/' + encodeURIComponent(ID) + '/' + action, {{
          method: 'POST', credentials: 'include'
        }});
        const data = await r.json().catch(() => ({{}}));
        if (!r.ok) {{
          hideStateBox();
          if (r.status === 400 && data.error === 'APPROVAL_EXPIRED') {{
            applyStatusUI('EXPIRED');
          }} else if (r.status === 409 && data.error === 'APPROVAL_ALREADY_USED') {{
            applyStatusUI('CONSUMED');
          }} else if (r.status === 409 && data.error === 'APPROVAL_REJECTED') {{
            applyStatusUI('REJECTED');
          }} else {{
            showBanner('err', data.message || data.detail || 'Action failed. Please refresh and try again.');
          }}
          return;
        }}
        renderSummary(data);
        applyStatusUI(data.status);
      }} catch (_) {{
        showBanner('err', 'Network error while submitting your decision.');
      }} finally {{
        ba.disabled = false; br.disabled = false;
        ba.textContent = 'Approve Order'; br.textContent = 'Reject';
      }}
    }}
    document.addEventListener('DOMContentLoaded', initSession);
  </script>
</body>
</html>"""
    return HTMLResponse(content=html)


# ---------- Mount MCP Server (Streamable HTTP, per-user bearer auth) ----------
# Handle both exact /mcp (no trailing slash) and /mcp/ without 307 redirects.
app.mount("/mcp", mcp_authenticated_app)


class _ExactMCPPathMiddleware:
    """Rewrites exact '/mcp' requests to '/mcp/' before Starlette route matching."""

    def __init__(self, asgi_app):
        self.asgi_app = asgi_app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path") == "/mcp":
            scope = dict(scope, path="/mcp/")
        await self.asgi_app(scope, receive, send)


app.add_middleware(_ExactMCPPathMiddleware)
