from __future__ import annotations

import asyncio
import json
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


@app.post("/api/auth/signup", response_model=AuthResponse, status_code=201)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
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
    return AuthResponse(token=token, user=commerce.user_to_profile(user))


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, response: Response, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise GuardrailError("INVALID_CREDENTIALS", "Invalid email or password.", status_code=401)
    # Demo accounts always start fresh from their default state on each login.
    reset_demo_user(db, user)
    token = issue_auth_token(db, user)
    # Also set HttpOnly session cookie so browser approval pages don't require pasting raw bearer tokens.
    response.set_cookie(
        key="twiggy_session",
        value=token,
        httponly=True,
        samesite="lax",
        max_age=get_settings().auth_token_ttl_hours * 3600,
    )
    return AuthResponse(token=token, user=commerce.user_to_profile(user))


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
    """Authenticated human-only allergen confirmation page. Never accepts bearer tokens in URL."""
    html = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Twiggy Genie · Confirm Allergies</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:1rem; }
    .card { background:#1e293b; border:1px solid #334155; border-radius:16px; max-width:460px; width:100%; padding:1.5rem; box-shadow:0 20px 50px rgba(0,0,0,.4); }
    h1 { font-size:1.25rem; margin:0 0 .5rem; }
    p { color:#cbd5e1; font-size:.9rem; line-height:1.45; }
    input[type=email], input[type=password] { width:100%; box-sizing:border-box; padding:.65rem .75rem; border-radius:10px; border:1px solid #475569; background:#0f172a; color:#fff; margin:.35rem 0 .75rem; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:.5rem; margin:.75rem 0 1rem; }
    label { display:flex; align-items:center; gap:.5rem; background:#0f172a; padding:.5rem .65rem; border-radius:8px; font-size:.9rem; cursor:pointer; }
    button { padding:.65rem 1rem; border:0; border-radius:10px; font-weight:600; cursor:pointer; margin-right:.4rem; }
    .primary { background:#f97316; color:#fff; }
    .save { background:#22c55e; color:#fff; }
    pre { background:#0f172a; padding:.75rem; border-radius:10px; overflow:auto; font-size:.8rem; color:#e2e8f0; margin-top:1rem; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Confirm Food Allergies</h1>
    <p>For your safety, only you can confirm or change your allergy profile. Select any allergies below, or leave unchecked and confirm none.</p>
    <div id="loginBox">
      <input id="email" type="email" placeholder="Email (e.g. demo.veg@twiggy.local)" />
      <input id="password" type="password" placeholder="Password" />
      <button class="primary" onclick="signIn()">Sign In</button>
    </div>
    <div id="formBox" style="margin-top:.75rem;">
      <div class="grid">
        <label><input type="checkbox" value="peanut" /> Peanut</label>
        <label><input type="checkbox" value="dairy" /> Dairy</label>
        <label><input type="checkbox" value="gluten" /> Gluten</label>
        <label><input type="checkbox" value="soy" /> Soy</label>
        <label><input type="checkbox" value="shellfish" /> Shellfish</label>
        <label><input type="checkbox" value="tree_nut" /> Tree Nut</label>
        <label><input type="checkbox" value="egg" /> Egg</label>
      </div>
      <button class="save" onclick="saveAllergens()">Save &amp; Confirm Allergies</button>
    </div>
    <pre id="out" style="display:none;"></pre>
  </div>
  <script>
    async function signIn() {
      const r = await fetch('/api/auth/login', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: document.getElementById('email').value.trim(), password: document.getElementById('password').value })
      });
      const out = document.getElementById('out'); out.style.display = 'block';
      out.textContent = JSON.stringify(await r.json(), null, 2);
      if (r.ok) document.getElementById('loginBox').style.display = 'none';
    }
    async function saveAllergens() {
      const checked = Array.from(document.querySelectorAll('input[type=checkbox]:checked')).map(c => c.value);
      const r = await fetch('/api/auth/profile', {
        method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allergens: checked })
      });
      const out = document.getElementById('out'); out.style.display = 'block';
      out.textContent = JSON.stringify(await r.json(), null, 2);
    }
  </script>
</body>
</html>"""
    return HTMLResponse(content=html)


@app.get("/approve/{approval_id}", response_class=HTMLResponse)
def approval_page(approval_id: str):
    """Authenticated Twiggy approval page. Uses HttpOnly session login, NEVER auto-approves on load."""
    safe_id = "".join(c for c in approval_id if c.isalnum() or c in "-_")
    html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Twiggy Genie · Approve Order {safe_id}</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:1rem; }}
    .card {{ background:#1e293b; border:1px solid #334155; border-radius:16px; max-width:460px; width:100%; padding:1.5rem; box-shadow:0 20px 50px rgba(0,0,0,.4); }}
    h1 {{ font-size:1.25rem; margin:0 0 .5rem; }}
    p {{ color:#cbd5e1; font-size:.9rem; line-height:1.45; }}
    input {{ width:100%; box-sizing:border-box; padding:.65rem .75rem; border-radius:10px; border:1px solid #475569; background:#0f172a; color:#fff; margin:.35rem 0 .75rem; }}
    button {{ padding:.65rem 1rem; border:0; border-radius:10px; font-weight:600; cursor:pointer; margin-right:.4rem; }}
    .primary {{ background:#f97316; color:#fff; }}
    .approve {{ background:#22c55e; color:#fff; }}
    .danger {{ background:#ef4444; color:#fff; }}
    pre {{ background:#0f172a; padding:.75rem; border-radius:10px; overflow:auto; font-size:.8rem; color:#e2e8f0; margin-top:1rem; }}
  </style>
</head>
<body>
  <div class="card">
    <h1>Twiggy Human Approval</h1>
    <p>Approval ID: <strong>{safe_id}</strong><br/>Loading this page does <em>not</em> approve the order. Sign in with your Twiggy account to review and explicitly approve or reject.</p>
    <div id="loginBox">
      <input id="email" type="email" placeholder="Email (e.g. demo.veg@twiggy.local)" />
      <input id="password" type="password" placeholder="Password" />
      <button class="primary" onclick="signInAndLoad()">Sign In &amp; Review</button>
    </div>
    <div id="actions" style="margin-top:.75rem;">
      <button class="primary" onclick="loadApproval()">Review With Current Session</button>
      <button class="approve" onclick="decide('approve')" id="btnApprove" style="display:none;">Approve Order</button>
      <button class="danger" onclick="decide('reject')" id="btnReject" style="display:none;">Reject</button>
    </div>
    <pre id="out" style="display:none;"></pre>
  </div>
  <script>
    const ID = "{safe_id}";
    async function signInAndLoad() {{
      const r = await fetch('/api/auth/login', {{
        method: 'POST',
        credentials: 'include',
        headers: {{ 'Content-Type': 'application/json' }},
        body: JSON.stringify({{
          email: document.getElementById('email').value.trim(),
          password: document.getElementById('password').value
        }})
      }});
      if (!r.ok) {{
        const out = document.getElementById('out'); out.style.display = 'block';
        out.textContent = JSON.stringify(await r.json(), null, 2);
        return;
      }}
      document.getElementById('loginBox').style.display = 'none';
      await loadApproval();
    }}
    async function loadApproval() {{
      const r = await fetch(`/api/approvals/${{ID}}`, {{ credentials: 'include' }});
      const data = await r.json();
      const out = document.getElementById('out'); out.style.display = 'block';
      out.textContent = JSON.stringify(data, null, 2);
      if (r.ok && data.status === 'PENDING') {{
        document.getElementById('btnApprove').style.display = 'inline-block';
        document.getElementById('btnReject').style.display = 'inline-block';
      }}
    }}
    async function decide(action) {{
      const r = await fetch(`/api/approvals/${{ID}}/${{action}}`, {{ method: 'POST', credentials: 'include' }});
      document.getElementById('out').textContent = JSON.stringify(await r.json(), null, 2);
    }}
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
