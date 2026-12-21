from __future__ import annotations

import secrets
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import commerce
from app.config import get_settings
from app.db import get_db, init_db
from app.guardrails import GuardrailError, normalize_allergens, normalize_city_profile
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
from app.seed import seed_database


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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(GuardrailError)
async def guardrail_error_handler(_request: Request, exc: GuardrailError):
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


@app.get("/health")
def health():
    return {"status": "ok", "service": "twiggy-genie-backend"}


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
        allergens=normalize_allergens(payload.allergens),
        default_budget=payload.default_budget,
        is_eval_user=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = issue_auth_token(db, user)
    return AuthResponse(token=token, user=commerce.user_to_profile(user))


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(payload.password, user.password_hash):
        raise GuardrailError("INVALID_CREDENTIALS", "Invalid email or password.", status_code=401)
    token = issue_auth_token(db, user)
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


@app.get("/approve/{approval_id}", response_class=HTMLResponse)
def approval_page(approval_id: str):
    """Self-contained Twiggy approval page. NEVER auto-approves on load and never takes bearer tokens in URL."""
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
    input {{ width:100%; box-sizing:border-box; padding:.65rem .75rem; border-radius:10px; border:1px solid #475569; background:#0f172a; color:#fff; margin:.5rem 0 1rem; }}
    button {{ padding:.65rem 1rem; border:0; border-radius:10px; font-weight:600; cursor:pointer; }}
    .primary {{ background:#f97316; color:#fff; }}
    .secondary {{ background:#334155; color:#fff; margin-left:.5rem; }}
    .danger {{ background:#ef4444; color:#fff; margin-left:.5rem; }}
    pre {{ background:#0f172a; padding:.75rem; border-radius:10px; overflow:auto; font-size:.8rem; color:#e2e8f0; }}
  </style>
</head>
<body>
  <div class="card">
    <h1>Twiggy Human Approval</h1>
    <p>Approval ID: <strong>{safe_id}</strong><br/>Loading this page does <em>not</em> approve the order. Sign in with your Twiggy bearer token to review and explicitly approve or reject.</p>
    <input id="tok" type="password" placeholder="Paste your Twiggy bearer token" />
    <div>
      <button class="primary" onclick="loadApproval()">Review Order</button>
      <button class="primary" onclick="decide('approve')" id="btnApprove" style="display:none;background:#22c55e;">Approve Order</button>
      <button class="danger" onclick="decide('reject')" id="btnReject" style="display:none;">Reject</button>
    </div>
    <pre id="out" style="display:none;"></pre>
  </div>
  <script>
    const ID = "{safe_id}";
    function hdrs() {{ return {{ "Authorization": "Bearer " + document.getElementById("tok").value.trim() }}; }}
    async function loadApproval() {{
      const r = await fetch(`/api/approvals/${{ID}}`, {{ headers: hdrs() }});
      const data = await r.json();
      const out = document.getElementById("out"); out.style.display = "block";
      out.textContent = JSON.stringify(data, null, 2);
      if (r.ok && data.status === "PENDING") {{
        document.getElementById("btnApprove").style.display = "inline-block";
        document.getElementById("btnReject").style.display = "inline-block";
      }}
    }}
    async function decide(action) {{
      const r = await fetch(`/api/approvals/${{ID}}/${{action}}`, {{ method: "POST", headers: hdrs() }});
      document.getElementById("out").textContent = JSON.stringify(await r.json(), null, 2);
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
