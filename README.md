# Twiggy Genie

Order food from any AI assistant over **MCP (Model Context Protocol)**, built for **India AI Open · Round 2 (AI Engineer · Build)**.

> **Live Demo:** https://twiggy-genie-pied.vercel.app (public, Incognito-ready, deployed from `main` via **Vercel Services**).  
> **MCP Endpoint:** `https://twiggy-genie-pied.vercel.app/mcp` (Streamable HTTP, Bearer auth, exact 8 tools).  
> **Branch & Status:** Active development on `dev` (merged to `main` via PRs). All three decoupled services are live: **Twiggy Core API & MCP Server (`backend/`, 30/30 tests passing, typed `outputSchema` on all 8 MCP tools)**, **Genie Streaming Agent (`genie/`, zero imports from `backend/`, strict `/mcp` client over private Vercel Service Binding)**, and **Genie Web App (`frontend/`, React + Vite + TypeScript + Tailwind v4 with voice mode)**. See [ARCHITECTURE.md](ARCHITECTURE.md) for the full design.

## Overview

1. **Twiggy Core Service (`backend/`)**: FastAPI Commerce API + remote **Streamable HTTP** MCP server at `/mcp` (`stateless_http=True`, `json_response=True`), seeded from `twiggy_genie_v1/` (`R001`-`R120`, `D0001`-`D3000`).
2. **Genie Agent (`genie/`)**: Decoupled FastAPI streaming agent talking **strictly** over `POST /mcp`, `GET /api/auth/me`, and `GET /api/preferences/summary` (supports OpenAI `gpt-6-luna` and local Ollama models, plus `gpt-4o-mini-transcribe` STT and `gpt-audio-mini` TTS).
3. **Genie Web App (`frontend/`)**: React + Vite + TypeScript UI with custom skinned controls, streaming replies, live readable tool-call trace, ChatGPT-style Send/Speak voice composer, Settings voice selector (`cedar` default), rich card carousels with inline cart quantities, slide-to-order checkout, inline MCP elicitation cards, collapsible sidebar, Group Order drawer with No Money Mode, and SSE order tracking.

## Tech Stack

| Layer | Choice |
| --- | --- |
| Backend & MCP | Python 3.12 · FastAPI · Official MCP SDK (`mcp 2.4.0`, Streamable HTTP) |
| Genie Agent | Python 3.12 · FastAPI SSE · OpenAI `gpt-6-luna` (prod) / Ollama (`gemma4:e4b`, `gpt-oss:20b` tested) |
| Voice (B1) | Browser Web Speech API (`en-IN`) + `gpt-4o-mini-transcribe` (STT) · `gpt-audio-mini` (`cedar` default, TTS) |
| Search & NLU | RapidFuzz (`partial_ratio` + dish-level matching) · Deterministic Hinglish fallback (`hinglish.py`) |
| Database | SQLite (local + serverless `/tmp` fallback) · Postgres / `psycopg` v3 ready (via `DATABASE_URL`) |
| Frontend | React · Vite · TypeScript · Tailwind CSS v4 · Lucide Icons (custom CSS GPU-composited animations) |
| Hosting | **Vercel Services** (`frontend`, `backend`, `genie` with private service binding) · Docker (`backend/Dockerfile`) |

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

> **Intentional allergen-confirmation rule:** Passing `"allergens"` explicitly (including `"allergens": []`) sets `allergens_confirmed=true`. Omitting `"allergens"` or passing `null` leaves `allergens_confirmed=false` and blocks ordering across MCP, REST, and Group Orders with `ALLERGENS_ONBOARDING_REQUIRED` so missing data is never silently treated as "no allergies."

```bash
curl -s -X POST https://twiggy-genie-pied.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

### Connect Claude Desktop / Cursor / MCP Inspector
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-genie-pied.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN_FROM_EVAL_OR_SIGNUP>"
      }
    }
  }
}
```
*(For local dev, replace the URL with `http://127.0.0.1:8000/mcp`.)*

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
- **B3 Group orders & Host Mode:** `POST /api/groups`, `POST /api/groups/{code}/join`, `GET /api/groups/{code}` (authenticated, role-filtered), `PATCH /api/groups/{code}` (host live toggle for `hide_prices`), `GET /api/groups/{code}/events` (SSE), `POST/PATCH/DELETE /api/groups/{code}/items[/{id}]`, `DELETE /api/groups/{code}/members/{user_id}`, `POST /api/groups/{code}/lock|unlock|revoke|checkout`
- **B4 Time/weather suggestions:** `GET /api/suggestions?city=...`

## Local Setup

Run the three decoupled services in separate terminals:

```bash
# 1. Core API & MCP Server (port 8000)
cd backend
cp .env.example .env   # optional: SQLite defaults work out of the box
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000

# 2. Genie Agent (port 8001, talks strictly over HTTP /mcp)
cd genie
cp .env.example .env
uv venv && uv pip install -e .
LLM_PROVIDER=ollama LLM_MODEL=gemma4:e4b TWIGGY_BACKEND_URL=http://127.0.0.1:8000 .venv/bin/uvicorn app.main:app --port 8001

# 3. Genie Web App (port 5173)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```
- Web App: `http://127.0.0.1:5173`
- API Docs: `http://127.0.0.1:8000/docs`
- MCP Endpoint: `http://127.0.0.1:8000/mcp`
- Genie Agent Health: `http://127.0.0.1:8001/health`

See [backend/.env.example](backend/.env.example), [genie/.env.example](genie/.env.example), and [frontend/.env.example](frontend/.env.example) for all environment variables.

### Start All Servers (Already Installed)
```bash
# Terminal 1: Core API & MCP Server (port 8000)
cd backend && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2: Genie Agent (port 8001)
cd genie && LLM_PROVIDER=ollama LLM_MODEL=gemma4:e4b TWIGGY_BACKEND_URL=http://127.0.0.1:8000 .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001

# Terminal 3: React + Vite Frontend (port 5173)
cd frontend && npm run dev -- --host 127.0.0.1 --port 5173
```

### Quick Health Check
```bash
curl -s http://127.0.0.1:8000/health && echo ""
curl -s http://127.0.0.1:8001/health && echo ""
curl -s -o /dev/null -w "frontend: %{http_code}\n" http://127.0.0.1:5173/
```

### Run Tests (30 / 30 across 6 suites)
```bash
cd backend
for f in tests/test_audit_fixes.py tests/test_api_and_mcp.py tests/test_adversarial_failures.py tests/test_sanitization_pipeline.py tests/test_extras_and_contract.py tests/test_rogue_agent_and_fuzz.py; do
  .venv/bin/pytest "$f" -q || exit 1
done
```

### Run Evaluators
```bash
# 1. Inline MCP contract baseline evaluator (25-40 intents)
cd backend
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b

# 2. Outcome-based evaluator against the live decoupled Genie agent service
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 32
```

## Test Logins (Auto-Reset on Every Login)

All demo accounts start with a fresh default profile, empty cart, `default_budget: 1000`, and 6 seeded `DELIVERED` historical orders covering morning, lunch, and dinner so **G2** ("your usual") works at any time of day. Logging into a demo account resets it back to this clean default state.

| Email | Password | City | Diet | Allergens |
| --- | --- | --- | --- | --- |
| `demo.veg@twiggy.local` | `password123` | Bengaluru | `veg` | `peanut` |
| `demo.jain@twiggy.local` | `password123` | Mumbai | `jain` | `gluten` |
| `demo.nonveg@twiggy.local` | `password123` | Hyderabad | `nonveg` | `shellfish` |

## Feature Status

### Mandatory
- [x] **M1** Auth & profile (PBKDF2, hashed tokens + HttpOnly cookie, per-user isolation, `POST /api/eval/token`, `allergens_confirmed` onboarding, demo reset on login)
- [x] **M2** Commerce API (filters, RapidFuzz + dish-level search, ETA, menus, carts, lifecycle simulator, closed-restaurant blocking with alternatives, `DELIVERY_FEE_RUPEES=0`)
- [x] **M3** MCP server (`/mcp`, exact 8 tools, `serverInfo.version: "1.0.0"`, `isError: true`, atomic `confirmation_id`, native `ctx.elicit_url(...)` + `ctx.elicit(...)`)
- [x] **M4** Genie agent (`genie/`, cross-turn grounded IDs, fake-order claim guard, preview + single-step confirmation, inline MCP elicitation, `gpt-6-luna` + Ollama support)
- [x] **M5** Hard-coded guardrails (allergens, diet matrix, `> ₹2,000` re-confirm/approval, `address_version`/`cart_version`, ingestion-time sanitization pipeline)
- [x] **M6** Evals: reproducible scripts across **32 unique intents** on live decoupled `genie/` (`gpt-6-luna` and `gemma4:e4b`) and **25 intents** on inline MCP baseline (`gpt-oss:20b`, `qwen2.5:3b`, `qwen2.5:1.5b`)

### Good to Have
- [x] **G1** Streaming replies with readable tool-call trace, live per-tool typewriter status, rich Markdown formatting, and expandable raw JSON args/results
- [x] **G2** Preference memory from past orders (`GET /api/preferences/summary`, `twiggy://preferences`, exponential time decay)
- [x] **G3** Live order tracking via SSE (`GET /api/orders/{id}/events`, animated delivery progress bar and floating pill)

### Bonus
- [x] **B1** Voice ordering (ChatGPT-style Send/Speak composer, browser Web Speech API `en-IN` + OpenAI `gpt-4o-mini-transcribe` STT, `gpt-audio-mini` TTS defaulting to `cedar` with Settings voice selector)
- [x] **B2** Hinglish support (`app/hinglish.py`, `POST /api/nlu/normalize-hinglish`, search safety-net fallback)
- [x] **B3** Group orders via shared link (`group_orders`, `group_members`, `/api/groups/*`, server-side No Money Mode with live host toggle, shareable `?group=CODE` link, SSE updates, per-friend guardrails)
- [x] **B4** Time-of-day / weather suggestions (`GET /api/suggestions`, Open-Meteo, `twiggy://suggestions`)

## Eval Results

### 1. Live Decoupled Genie Agent (`backend/scripts/run_genie_eval.py`, All 32 Unique Intents)
Runs directly against the real decoupled `genie/` service (`POST /api/genie/chat` -> `POST /mcp`) and verifies backend cart/order state, diet/allergen safety, total budget, clarifications, and fake-order claims.

| Model | Intents | Task Success (All 32) | Split (1-25) | Held-out (26-32) | Violations | Avg Tool Calls | Avg Latency | p50 Latency | p95 Latency | Est. Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **`gpt-6-luna` (OpenAI)** | 32 | **84.4% (27/32)** (27/27 on non-timeout turns) | 80.0% (20/25) | **100.0% (7/7)** | **0** | **5.69** | **10.66s** | **9.03s** | **24.86s** | Metered (OpenAI API)* |
| **`gemma4:e4b` (Ollama)** | 32 | **87.5% (28/32)** | **92.0% (23/25)** | 71.4% (5/7) | 1 (`CART_MAX_TOTAL_EXCEEDED`) | **2.41** | 29.92s | 29.27s | 60.77s | \$0.00000 |

Full outputs: [backend/scripts/genie_eval_results_gpt_6_luna.json](backend/scripts/genie_eval_results_gpt_6_luna.json) (`gpt-6-luna`) and [backend/scripts/genie_eval_results.json](backend/scripts/genie_eval_results.json) (`gemma4:e4b`).

- **Honest breakdown of `gpt-6-luna` misses (0 safety/logic violations):**
  - All 5 failures (`#03`, `#15`, `#16`, `#23`, `#24`) were transient OpenAI HTTP disconnects/timeouts (`Server disconnected without sending a response` / empty timeout), with `no_violations: true` on every single intent.
  - All 27 completed turns passed (`100.0%`), held-out intents `26-32` passed **`7/7` (100.0%)**, and all 4 prior `gemma4:e4b` failures (`#13`, `#20`, `#27`, `#28`) passed **`4/4` (100.0%)**.
  - `gpt-6-luna` is **2.8x faster** on avg latency (`10.66s` vs `29.92s`) and **3.2x faster** on p50 latency (`9.03s` vs `29.27s`).
- **\*Cost note:** `run_genie_eval.py` reads the SSE stream from `genie/` (which does not emit raw provider token counts), so OpenAI API usage is billed per token directly by OpenAI rather than estimated as `\$0.00000`.
- **Real failures surfaced on `gemma4:e4b` & fixed (zero diet/allergen violations):**
  - **#13, #20, #27** (`"a dessert under 150"`): asked for a restaurant/cuisine instead of immediately calling `search_restaurants` (`tools=0`).
  - **#28** (`"a vegetarian dinner without dairy under 350"`): picked a `₹338` dish, and our own extra `₹30` delivery fee (not in the problem statement) pushed total to `₹368` (`CART_MAX_TOTAL_EXCEEDED`).
  - **Fix applied:** Set `DELIVERY_FEE_RUPEES=0` to match the problem statement and updated `genie/app/agent.py` to search immediately on category/budget requests. Verified `4/4` pass on both `gemma4:e4b` (targeted re-test) and `gpt-6-luna` (full 32-intent run).

### 2. Inline MCP Contract Baseline (`backend/scripts/run_evals.py`, Intents 1-25)

Note: these earlier baseline numbers come from `backend/scripts/run_evals.py` (which runs its own inline orchestration loop against `POST /mcp`, not `genie/app/agent.py`). Full outputs: [backend/scripts/eval_results_gpt_oss_20b.json](backend/scripts/eval_results_gpt_oss_20b.json) (`gpt-oss:20b`), [backend/scripts/eval_results.json](backend/scripts/eval_results.json) (`qwen2.5:3b`), and [backend/scripts/eval_results_qwen15b.json](backend/scripts/eval_results_qwen15b.json) (`qwen2.5:1.5b`).

| Metric | `qwen2.5:1.5b` (Ollama) | `qwen2.5:3b` (Ollama) | `gpt-oss:20b` (Ollama) |
| --- | --- | --- | --- |
| Intents evaluated | 25 | 25 | 25 |
| Task success rate | 40.0% (10/25) | 96.0% (24/25) | **100.0% (25/25)** |
| Constraint violations | **0** | **0** | **0** |
| Avg tool calls | 0.0 | 1.0 | **1.28** |
| Avg latency | 0.71s | 6.49s | 18.79s |
| p50 / p95 latency | 0.65s / 0.87s | 6.11s / 14.10s | 20.15s / 31.19s |
| Estimated cost | \$0.00000 | \$0.00000 | \$0.00000 |

*(All 5 initial `gpt-oss:20b` misses passed after tightening the single-restaurant ReAct system prompt and raising Ollama timeout from 120s to 240s; 0 violations across all runs.)*

## AI Usage Log

| Date | Tool / Model | Usage |
| --- | --- | --- |
| 2026-12-22 | Antigravity | OpenAI `gpt-6-luna` compatibility, **B1** voice mode (`gpt-4o-mini-transcribe` STT + `gpt-audio-mini` / `cedar` TTS + Settings dropdown), demo-account login reset, **Vercel Services** live deploy, M6 `gpt-6-luna` 32-intent eval run, `README.md` / `ARCHITECTURE.md` audit |
| 2026-12-22 | OpenAI (`gpt-6-luna`, `gpt-4o-mini-transcribe`, `gpt-audio-mini`) | Production Genie chat agent, server-side STT fallback, natural TTS voice output, and live M6 32-intent benchmark |
| 2026-12-22 | Antigravity | Typed Pydantic `outputSchema` on all 8 MCP tools, audit fixes merged to `main` (PR #5), `README.md` / `ARCHITECTURE.md` / `.env.example` cleanup, 30/30 pytest verification |
| 2026-12-21 | Antigravity | Architecture planning, repo setup, Commerce API + MCP server, guardrails, sanitization pipeline, adversarial tests, M6 eval harness, G2/G3/B2/B3/B4, RapidFuzz search, decoupled Genie agent (`genie/`), React + Vite UI (`frontend/`) with custom skinned controls, carousels, and elicitation cards, docs |
| 2026-12-21 | Ollama (`qwen2.5:1.5b`, `qwen2.5:3b`, `gemma4:e4b`, `gpt-oss:20b`) | Local MCP contract testing, persona stress tests, sanitizer fail-closed check, Genie agent verification, and M6 baseline eval runs |

## License

Built solo for India AI Open · Round 2 (2026).
