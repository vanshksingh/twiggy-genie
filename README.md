# Twiggy Genie

Order food from any AI assistant over **MCP (Model Context Protocol)**, built for **India AI Open · Round 2 (AI Engineer · Build)**.

> **Branch & Status:** Active development on `dev`. The standalone **Twiggy Core API & MCP Server (`backend/`)** (including guardrails, ingestion-time sanitization, native URL-mode elicitation, M6 eval harness, G2/G3, B2/B3/B4, and RapidFuzz search) is built and passing **21 / 21** tests locally. Next up: `genie/` (chat agent) and `frontend/` (React + Vite UI). See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design.

## Overview

1. **Twiggy Core Service (`backend/`)**: FastAPI Commerce API + remote **Streamable HTTP** MCP server at `/mcp` (`stateless_http=True`, `json_response=True`), seeded from `twiggy_genie_v1/` (`R001`–`R120`, `D0001`–`D3000`).
2. **Genie Agent (`genie/`, next)**: Multi-turn ordering agent talking **strictly** over `POST /mcp`.
3. **Genie Web App (`frontend/`, next)**: React + Vite + TypeScript UI with streaming replies, visible tool-call trace, live cart, SSE order tracking, and voice ordering (**B1**).

## Tech Stack

| Layer | Choice |
| --- | --- |
| Backend & MCP | Python 3.12 · FastAPI · Official MCP SDK (`mcp 2.4.0`, Streamable HTTP) |
| Search & NLU | RapidFuzz (`partial_ratio` + dish-level matching) · Deterministic Hinglish fallback (`hinglish.py`) |
| Database | SQLite (local development) · Neon Postgres (production via `DATABASE_URL`) |
| Frontend (planned) | React · Vite · TypeScript · Tailwind CSS · Lucide Icons · Framer Motion |
| Hosting (planned) | Vercel (frontend + backend) / Docker (`backend/Dockerfile`) |

## Required Contract

### 1. Eval Token Endpoint
```http
POST /api/eval/token
Content-Type: application/json

{
  "diet": "veg" | "jain" | "eggetarian" | "nonveg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```
Creates a fresh isolated user with that profile and returns `{"token": "...", "user_id": "...", "profile": {...}}` usable as `Authorization: Bearer <token>` on `/mcp` and REST endpoints.

### 2. Contract Discovery
- `GET /health`: liveness check
- `GET /api/meta`: contract version (`1.0.0`), `mcp_endpoint`, `approval_mode`, `supported_diets`, and exact `mcp_tools`

### 3. MCP Endpoint (`/mcp`)
Streamable HTTP, per-user bearer auth (no `307` redirects on exact `/mcp`), `serverInfo.version: "1.0.0"`, native `isError: true` on errors.

| Exact Tool Name | Purpose |
| --- | --- |
| `search_restaurants` | Filter by city, cuisine, veg/jain, price, rating, spice, allergens, ETA, and RapidFuzz dish/name query |
| `get_menu` | Fetch dishes for a restaurant (`R001`–`R120`, `D0001`–`D3000`) with per-dish safety flags |
| `add_to_cart` | Add dish with hard-coded allergen, diet, single-restaurant, and closed-restaurant checks |
| `view_cart` | Return current user's cart items, subtotal, delivery fee, total, and ETA |
| `preview_order` | Create versioned snapshot (`cart_version`, `address_version`, `total_paise`) and return `confirmation_id` |
| `place_order` | Requires valid, unexpired, unused, same-user `confirmation_id`; triggers native `ctx.elicit_url(...)` when approval is required |
| `track_order` | Order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |
| `cancel_order` | Cancel an order while `PLACED`, `ACCEPTED`, or `PREPARING` |

**Read-only MCP Resources (does not alter `tools/list`):** `twiggy://preferences` (**G2**), `twiggy://suggestions` (**B4**).

### 4. Additional REST Endpoints (G2, G3, B2, B3, B4 & Approvals)
- **Human Approval:** `GET /approve/{approval_id}` (cookie-auth login page, never auto-approves on `GET`), `GET/POST /api/approvals/{approval_id}[/approve|/reject]`
- **G2 Preference memory:** `GET /api/preferences/summary`
- **G3 Live SSE tracking:** `GET /api/orders/{order_id}/events` (`text/event-stream`)
- **B2 Hinglish normalizer:** `POST /api/nlu/normalize-hinglish`
- **B3 Group orders:** `POST /api/groups`, `GET /api/groups/{code}`, `POST /api/groups/{code}/items`, `DELETE /api/groups/{code}/items/{id}`
- **B4 Time/weather suggestions:** `GET /api/suggestions?city=...`

## Local Setup

```bash
cd backend
cp .env.example .env   # optional: SQLite defaults work out of the box
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```
- API Docs: `http://localhost:8000/docs`
- MCP Endpoint: `http://localhost:8000/mcp`

See [backend/.env.example](backend/.env.example) for all environment variables (`DATABASE_URL`, `SECRET_KEY`, `APPROVAL_MODE`, `PUBLIC_BASE_URL`, `CORS_ORIGINS`, `CONFIRMATION_TTL_SECONDS`, `HIGH_VALUE_ORDER_THRESHOLD`, `ORDER_STEP_SECONDS`).

### Run Tests
```bash
cd backend
.venv/bin/pytest tests/test_api_and_mcp.py -v
.venv/bin/pytest tests/test_adversarial_failures.py -v
.venv/bin/pytest tests/test_sanitization_pipeline.py -v
.venv/bin/pytest tests/test_extras_and_contract.py -v
```

### Run M6 Evaluator (25–40 Intents)
```bash
cd backend
.venv/bin/python scripts/run_evals.py --limit 25 --model qwen2.5:1.5b
# or with OpenAI-compatible API:
.venv/bin/python scripts/run_evals.py --limit 40 --provider openai --model gpt-4o-mini --base-url https://api.openai.com/v1
```

## Test Logins (Local Seed)

| Email | Password | City | Diet | Allergens |
| --- | --- | --- | --- | --- |
| `demo.veg@twiggy.local` | `password123` | Bengaluru | `veg` | `peanut` |
| `demo.jain@twiggy.local` | `password123` | Mumbai | `jain` | `gluten` |

## Feature Status

### Mandatory
- [x] **M1** Auth & profile (PBKDF2, hashed tokens + HttpOnly cookie, per-user isolation, `POST /api/eval/token`)
- [x] **M2** Commerce API (filters, RapidFuzz + dish-level search, ETA, menus, carts, lifecycle simulator, closed-restaurant blocking)
- [x] **M3** MCP server (`/mcp`, exact 8 tools, `serverInfo.version: "1.0.0"`, `isError: true`, atomic `confirmation_id`, native `ctx.elicit_url(...)`)
- [ ] **M4** Genie agent (multi-turn edits, clarifying questions, preview + confirmation before ordering)
- [x] **M5** Hard-coded guardrails (allergens, diet matrix, `> ₹2,000` re-confirm/approval, `address_version`/`cart_version`, ingestion-time sanitization pipeline)
- [ ] **M6** Evals: harness complete (`backend/scripts/run_evals.py`); awaiting final run with production/stronger model

### Good to Have
- [ ] **G1** Streaming replies with readable tool-call trace
- [x] **G2** Preference memory from past orders (`GET /api/preferences/summary`, `twiggy://preferences`)
- [x] **G3** Live order tracking via SSE (`GET /api/orders/{id}/events`)

### Bonus
- [ ] **B1** Voice ordering (speech in and out, planned in `frontend/`)
- [x] **B2** Hinglish support (`app/hinglish.py`, `POST /api/nlu/normalize-hinglish`, search safety-net fallback)
- [x] **B3** Group orders via shared link (`group_orders`, `/api/groups/*`, per-friend guardrails)
- [x] **B4** Time-of-day / weather suggestions (`GET /api/suggestions`, Open-Meteo, `twiggy://suggestions`)

## Eval Results (M6 Baseline)

Strict grader: concrete ordering/search intents require ≥1 real MCP tool call (zero-tool replies fail). Full output in [backend/scripts/eval_results.json](backend/scripts/eval_results.json) (`qwen2.5:3b`) and [backend/scripts/eval_results_qwen15b.json](backend/scripts/eval_results_qwen15b.json) (`qwen2.5:1.5b`).

| Metric | `qwen2.5:1.5b` (Ollama) | `qwen2.5:3b` (Ollama) |
| --- | --- | --- |
| Intents evaluated | 25 | 25 |
| Task success rate | 40.0% (10/25) | **96.0% (24/25)** |
| Constraint violations | **0** | **0** |
| Avg tool calls | 0.0 | **1.0** |
| Avg latency | 0.71s | 6.49s |
| Estimated cost | $0.00000 | $0.00000 |

*(Only failure on `qwen2.5:3b`: intent #25 `"make it two"` called `view_cart` without asking a clarifying question.)*

## AI Usage Log

| Date | Tool / Model | Usage |
| --- | --- | --- |
| 2026-12-21 | Antigravity | Architecture planning, repo setup, Commerce API + MCP server, guardrails, sanitization pipeline, adversarial tests, M6 eval harness, G2/G3/B2/B3/B4, RapidFuzz search, docs |
| 2026-12-21 | Ollama (`qwen2.5:1.5b`, `gpt-oss:20b`) | Local MCP contract testing, sanitizer fail-closed check, and M6 baseline eval run |

## License

Built solo for India AI Open · Round 2 (2026).
