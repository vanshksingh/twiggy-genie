# Twiggy Core API & MCP Server (`backend/`)

Standalone service hosting the **Twiggy Commerce REST API**, **OAuth 2.1 + PKCE** authorization server, and **remote Streamable HTTP MCP server (`/mcp`)**. Zero dependencies on the Genie web frontend or any specific AI client.

## Run Locally

```bash
cd backend
cp .env.example .env   # optional: SQLite defaults work out of the box
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```

## Key Endpoints

### Health & Contract
- `GET /health`: liveness check
- `GET /api/meta`: contract version (`1.0.0`), MCP endpoint, supported diets, approval mode, `delivery_fee_rupees` (`0`), and exact 8-tool list

### Auth, Sessions & OAuth 2.1
- `POST /api/eval/token`: creates an isolated user profile and returns `{"token": "...", "user_id": "...", "profile": {...}}`
- `POST /api/auth/signup`: creates user and sets HttpOnly `twiggy_session` cookie (`Secure` in production)
- `POST /api/auth/login`: verifies credentials and sets HttpOnly `twiggy_session` cookie. Normal logins reset demo accounts via `reset_demo_user()`; passing `preserve_session: true` keeps pending approvals and carts intact
- `POST /api/auth/logout`: clears `twiggy_session` cookie
- `GET /api/auth/me` / `PUT /api/auth/profile`: profile management (accepts Bearer token or session cookie)
- `GET /.well-known/oauth-protected-resource` (RFC 9728) and `GET /.well-known/oauth-authorization-server` (RFC 8414)
- `POST /oauth/register` (RFC 7591), `GET/POST /oauth/authorize`, `POST /oauth/token` (single-use code + `S256` PKCE)

### MCP & Human Approval Pages
- `POST /mcp`: Streamable HTTP MCP endpoint (`Authorization: Bearer <token>`, `stateless_http=True`, `json_response=True`, typed `outputSchema` on all 8 tools, `401` with `WWW-Authenticate: Bearer resource_metadata=...`)
- `GET /approve/{approval_id}`: authenticated human approval page with cookie auto sign-in, itemized dish summary (`dish_name`), clear status cards (`Order Approved!`, `Approval Expired`, `Order Rejected`, `Order Already Placed`), and explicit approve/reject controls (never auto-approves on `GET`)
- `GET /onboarding/allergens`: authenticated allergy confirmation page with cookie auto sign-in and pre-checked saved allergens
- `GET /api/approvals/{approval_id}`, `POST /api/approvals/{approval_id}/approve`, `POST /api/approvals/{approval_id}/reject`

### Commerce & Extras
- `GET /api/restaurants`, `GET /api/restaurants/{id}/menu` (strict validation for `limit`, spice range, and `veg_type`; exact trailing-number restaurant matching)
- `GET/POST/PATCH/DELETE /api/cart/*`, `POST /api/orders/preview` (blocks silent address overrides with `400 ADDRESS_CHANGE_REQUIRED`), `POST /api/orders`, `GET /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel`, `POST /api/orders/{id}/advance`
- `GET /api/orders/{order_id}/events`: bounded SSE live order tracking stream (**G3**)
- `GET /api/preferences/summary`: exponential time-decay preference memory (**G2**)
- `GET /api/suggestions?city=...`: time-of-day and weather suggestions (**B4**)
- `/api/groups/*`: shared invite-code group orders with server-side No Money Mode (**B3**)

## Security Controls

- **High-value approval (`> ₹2,000`):** `place_order` strictly requires a verified `PendingApproval` row bound via `hmac.compare_digest` (SHA-256) to `approval_id`, `confirmation_id`, `user_id`, `total_paise`, `cart_hash`, and `delivery_address`, consumed atomically alongside `OrderConfirmation`. Caller-supplied `confirm_high_value=true` is ignored as proof of approval.
- **Rate limiting & security headers (`app/rate_limit.py`):** Bounded-memory sliding-window per-IP limiter (`429 RATE_LIMIT_EXCEEDED` with `Retry-After`) plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` in production.

## Database

- **Local dev:** SQLite (`sqlite:///./twiggy.db`) auto-seeded from `twiggy_genie_v1/` (`R001`-`R120`, `D0001`-`D3000`) plus 3 demo accounts and 6 `DELIVERED` historical orders each.
- **Production (Vercel):** Neon Postgres via `DATABASE_URL` (`postgresql+psycopg://` normalized automatically, `psycopg[binary]` in `requirements.txt`). Falls back to `/tmp/twiggy.db` if `DATABASE_URL` is unset.

## Tests (47 / 47 across 10 suites)

```bash
cd backend
for f in tests/test_*.py; do
  .venv/bin/pytest "$f" -q || exit 1
done
```

## Evaluators

```bash
# Live decoupled Genie agent evaluator (35 intents)
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 35

# Inline MCP contract baseline evaluator (25 intents)
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b
```
