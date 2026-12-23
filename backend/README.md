# Twiggy Core API & MCP Server (`backend/`)

This is the main backend service for Twiggy Genie. It runs the food ordering API, user sign-in (including OAuth 2.1 with PKCE), human approval pages, and the remote MCP server at `/mcp`. It has no dependency on the React frontend or the Genie agent, so any MCP client can connect directly.

## What Lives Here

- **Accounts & sign-in:** Registration, login, logout, HttpOnly cookie sessions, isolated evaluation token creation (`POST /api/eval/token`), allergy confirmation, and automatic reset of the three demo accounts on normal login (with `preserve_session: true` for approval and onboarding links).
- **OAuth 2.1 + PKCE:** Standard discovery documents, dynamic client registration, consent screen, and single-use `S256` code exchange so ChatGPT and other OAuth MCP clients can connect without copying bearer tokens.
- **Commerce API:** Restaurant and dish search across 120 restaurants and 3,000 dishes, menu lookup, delivery time estimation (prep time plus distance-based travel), single-restaurant baskets with free delivery (`₹0`), order placement, cancellation, and automatic order stage progression.
- **Remote MCP server (`/mcp`):** Stateless Streamable HTTP endpoint exposing the exact 8 required tools, plus two read-only MCP resources (`twiggy://preferences` and `twiggy://suggestions`) for bonus features.
- **Safety rules in code:** Hard backend checks for diet, allergies, budget, closed restaurants, silent delivery-address overrides, and orders over ₹2,000 (which require explicit human approval through `/approve/{id}`, never a tool boolean).
- **Prompt-injection sanitizer:** Cleans malicious restaurant and dish descriptions at load time, stores original and sanitized copies separately, and fails closed if anything looks unsafe. Includes an optional contextless LLM classifier (`ollama` default or opt-in `openai` / `gpt-6-luna`) that skips unchanged `source_hash` rows and enforces a strict `SANITIZER_MAX_CALLS_PER_HOUR` cap (default `20`).
- **Rate limits & security headers:** Sliding-window per-IP and per-token (SHA-256 hashed) rate limiting with trusted-proxy IP handling (`x-vercel-forwarded-for` on Vercel, `TRUST_PROXY=1` elsewhere) and `Retry-After` responses, plus standard browser security headers (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` in production).
- **Database:** Neon Postgres in production (via `DATABASE_URL`) and SQLite for local development. Auto-seeds the dataset and 3 demo accounts (each with 6 delivered orders across 3 safe restaurants).

## Run Locally

```bash
cd backend
cp .env.example .env   # optional: SQLite works out of the box
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```

## Main Endpoints

| Area | Paths |
| --- | --- |
| Health & contract | `GET /health`, `GET /api/meta` |
| Auth & profile | `POST /api/eval/token`, `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PUT /api/auth/profile` |
| OAuth 2.1 | `GET /.well-known/oauth-protected-resource`, `GET /.well-known/oauth-authorization-server`, `POST /oauth/register`, `GET/POST /oauth/authorize`, `POST /oauth/token` |
| MCP server | `POST /mcp` (Streamable HTTP, Bearer token, exact 8 tools) |
| Approval & allergies | `GET /api/approvals`, `GET /approve/{id}`, `GET /onboarding/allergens`, `GET/POST /api/approvals/{id}/*` |
| Ordering | `GET /api/restaurants`, `GET /api/restaurants/{id}/menu`, `/api/cart/*`, `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel` |
| Bonus features | `GET /api/orders/{id}/events` (live tracking), `GET /api/preferences/summary` (usuals), `GET /api/suggestions` (time/weather), `/api/groups/*` (group orders) |

## Tests & Evaluations

```bash
# Run all 50 tests across 10 suites
cd backend
for f in tests/test_*.py; do
  .venv/bin/pytest "$f" -q || exit 1
done

# Run the decoupled Genie evaluation (writes to a separate file to preserve saved baselines)
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 40 --out scripts/genie_eval_rerun.json

# Run the inline MCP evaluation
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b
```
