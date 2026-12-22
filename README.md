<div align="center">


# Twiggy Genie

**Order food from any AI assistant over MCP (Model Context Protocol).**

Built solo for **India AI Open · Round 2 (AI Engineer · Build)**

<img src="docs/images/hero-banner.jpg" alt="Twiggy Genie Hero Banner" width="100%" />

[![Live Demo](https://img.shields.io/badge/Live_Demo-twiggy--genie--pied.vercel.app-FF6B2C?style=flat-square&logo=vercel&logoColor=white)](https://twiggy-genie-pied.vercel.app)
[![MCP Server](https://img.shields.io/badge/MCP-Streamable_HTTP_·_8_Tools-10B981?style=flat-square)](https://twiggy-genie-pied.vercel.app/mcp)
[![Tests](https://img.shields.io/badge/Tests-30%2F30_Passing-10B981?style=flat-square)](#run-tests-30--30)
[![Guardrails](https://img.shields.io/badge/M6_Violations-0-10B981?style=flat-square)](#eval-results)
[![Python](https://img.shields.io/badge/Python-3.12_·_FastAPI-3776AB?style=flat-square&logo=python&logoColor=white)](backend/README.md)
[![React](https://img.shields.io/badge/React-Vite_·_Tailwind_v4-61DAFB?style=flat-square&logo=react&logoColor=black)](frontend)

[Live App](https://twiggy-genie-pied.vercel.app) · [Screenshots](#screenshots) · [Connect MCP](#connect-claude-desktop--cursor--mcp-inspector) · [Eval Results](#eval-results) · [Architecture](ARCHITECTURE.md)

</div>

---

Twiggy Genie lets any user say *"order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"* in **Claude Desktop, Cursor, MCP Inspector**, or **Twiggy's own web agent**, and enforces diet, allergen, budget, and confirmation rules **in code, not just the prompt**.

Three decoupled services deploy atomically under **Vercel Services**:

1. **Twiggy Core (`backend/`)**: FastAPI Commerce API + remote **Streamable HTTP** MCP server (`/mcp`, stateless, exact 8 tools, typed `outputSchema`), seeded from `twiggy_genie_v1/` (`R001`-`R120`, `D0001`-`D3000`).
2. **Genie Agent (`genie/`)**: Standalone FastAPI SSE agent with **zero imports from `backend/`**. Communicates strictly over HTTP (`/mcp`, `/api/auth/me`, `/api/preferences/summary`) using a private Vercel Service Binding.
3. **Genie Web App (`frontend/`)**: React + Vite + TypeScript + Tailwind v4 SPA with streaming replies, readable tool-call traces, ChatGPT-style Send/Speak voice mode, rich dish carousels, slide-to-order checkout, Group Orders, and live SSE delivery tracking.

---

## Screenshots

| Home & Voice Composer | Login & Instant Demo Accounts |
| :---: | :---: |
| <img src="docs/images/02-home.png" alt="Twiggy Genie Home Screen" width="100%" /> | <img src="docs/images/01-login.png" alt="Twiggy Genie Login Screen" width="100%" /> |
| *Rotating diet-aware greetings, weather suggestions, and ChatGPT-style Send/Speak composer.* | *Three isolated demo accounts across Bengaluru, Mumbai, and Hyderabad (auto-reset on login).* |

| Settings & Genie Voice | Group Orders (Host Mode) |
| :---: | :---: |
| <img src="docs/images/04-settings.png" alt="Settings and Genie Voice Selector" width="100%" /> | <img src="docs/images/05-group-order.png" alt="Group Order Drawer with Host Mode" width="100%" /> |
| *Diet, allergen blocking, budget cap, payment demo toggle, and `gpt-audio-mini` voice selector (`Cedar` default).* | *Shareable invite-code carts with server-side No Money Mode (prices stripped from guest API responses).* |

| Order History & One-Tap Reorder |
| :---: |
| <img src="docs/images/03-orders.png" alt="Order History Sidebar" width="60%" /> |
| *Six pre-seeded `DELIVERED` orders per demo account covering morning, lunch, and dinner so preference memory works anytime.* |

---

## Required Contract

### 1. Eval Token Endpoint (`POST /api/eval/token`)
Creates a fresh isolated user with the requested profile and returns a Bearer token usable on `/mcp` and all REST endpoints.

```bash
curl -s -X POST https://twiggy-genie-pied.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{
  "token": "<bearer_token>",
  "user_id": "eval_...",
  "profile": { "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "default_budget": 500, "allergens_confirmed": true }
}
```

> **Fail-safe allergen onboarding:** Passing `"allergens"` explicitly (including `[]`) sets `allergens_confirmed=true`. Omitting `"allergens"` or passing `null` leaves `allergens_confirmed=false` and blocks ordering across MCP, REST, and Group Orders with `ALLERGENS_ONBOARDING_REQUIRED` so missing data is never silently treated as "no allergies."

### 2. Connect Claude Desktop / Cursor / MCP Inspector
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

### 3. Exact 8 MCP Tools (`/mcp`)
Streamable HTTP · per-user Bearer auth · `stateless_http=True` · `json_response=True` · `serverInfo.version: "1.0.0"` · typed `outputSchema` · native `isError: true`.

| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Filter by city, cuisine, veg/jain, price, rating, spice, allergens, ETA, and RapidFuzz dish/name query |
| `get_menu` | Fetch dishes (`R001`-`R120`, `D0001`-`D3000`) with per-dish safety flags and sanitized descriptions |
| `add_to_cart` | Add/update/remove (`quantity=0`) with hard-coded allergen, diet, single-restaurant, and closed-restaurant checks |
| `view_cart` | Current user's cart items, subtotal, delivery fee (`₹0`), total, and ETA |
| `preview_order` | Creates versioned immutable snapshot (`cart_version`, `address_version`, `total_paise`) and returns `confirmation_id` |
| `place_order` | Requires valid, unexpired, unused, same-user `confirmation_id`; triggers native `ctx.elicit_url(...)` when approval is required |
| `track_order` | Live lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |
| `cancel_order` | Cancel while `PLACED`, `ACCEPTED`, or `PREPARING` |

**Read-only MCP Resources** (leaves `tools/list` strictly at 8 tools): `twiggy://preferences` (**G2**), `twiggy://suggestions` (**B4**).  
**Contract Discovery:** `GET /health` · `GET /api/meta` · `GET /api/genie/health`.

---

## Feature Status

### Mandatory
- [x] **M1** Auth & profile (PBKDF2, SHA-256 hashed tokens + HttpOnly cookie, per-user isolation, `POST /api/eval/token`, `allergens_confirmed`, demo auto-reset on login)
- [x] **M2** Commerce API (filters, RapidFuzz + dish-level search, ETA = prep + travel, menus, carts, lifecycle simulator, closed-restaurant blocking, `DELIVERY_FEE_RUPEES=0`)
- [x] **M3** MCP server (`/mcp`, exact 8 tools, typed schemas, per-user auth, atomic `confirmation_id`, native `ctx.elicit_url(...)` + `ctx.elicit(...)`)
- [x] **M4** Genie agent (`genie/`, multi-turn edits, cross-turn grounded IDs, clarifying questions, preview + confirmation before ordering, fake-order claim guard)
- [x] **M5** Guardrails in code (allergens, diet matrix, `> ₹2,000` re-confirm/approval, `cart_version`/`address_version`, ingestion-time prompt-injection sanitization pipeline)
- [x] **M6** Evals: reproducible scripts reporting task success, constraint violations, average tool calls, latency, and cost across **35 intents** (`gpt-6-luna`, 0 violations) and **25 intents** (`gpt-oss:20b`, 25/25, 0 violations)

### Good to Have
- [x] **G1** Streaming replies with readable tool-call trace, live per-tool status, Markdown formatting, and expandable raw JSON args/results
- [x] **G2** Preference memory from past orders (`GET /api/preferences/summary`, `twiggy://preferences`, exponential time decay)
- [x] **G3** Live order tracking pushed via SSE (`GET /api/orders/{id}/events`, animated progress bar and floating pill)

### Bonus
- [x] **B1** Voice ordering (ChatGPT-style Send/Speak composer, browser Web Speech API `en-IN` + `gpt-4o-mini-transcribe` STT, `gpt-audio-mini` TTS defaulting to `cedar` with Settings dropdown)
- [x] **B2** Hinglish support (`app/hinglish.py`, `POST /api/nlu/normalize-hinglish`, search safety-net fallback)
- [x] **B3** Group orders via shared link (`/api/groups/*`, server-side No Money Mode with live host toggle, shareable `?group=CODE`, SSE updates, per-friend guardrails)
- [x] **B4** Time-of-day / weather suggestions (`GET /api/suggestions`, Open-Meteo, `twiggy://suggestions`)

---

## Eval Results

M6 metrics reported as requested: **task success, constraint violations, average tool calls, latency, and cost**.

| Model | Runner (Intents) | Task Success | Constraint Violations | Avg Tool Calls | Avg Latency | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| **`gpt-6-luna` (OpenAI)** | `run_genie_eval.py` (35) | **91.4% (32/35)** | **0** | 5.83 | 10.94s | **`$0.017803`** (`$0.000509`/turn) |
| **`gpt-oss:20b` (Ollama)** | `run_evals.py` (25) | **100.0% (25/25)** | **0** | 1.28 | 18.79s | `$0.00000` |

- **Raw outputs:** [genie_eval_results_gpt_6_luna.json](backend/scripts/genie_eval_results_gpt_6_luna.json) (`gpt-6-luna`, **12,702.2** avg tokens/turn measured directly from OpenAI usage at `$0.10`/1M uncached input, `$0.01`/1M cached input, `$0.50`/1M output) and [eval_results_gpt_oss_20b.json](backend/scripts/eval_results_gpt_oss_20b.json) (`gpt-oss:20b`).
- **Key fix from evals:** Deferring auto-fallback `system` notes until after all parallel `tool_call_id` responses eliminated OpenAI HTTP 400 errors and lifted the 35-intent `gpt-6-luna` run from **82.9% (29/35)** to **91.4% (32/35)** with **0 violations**. The remaining 3 misses (`#19`, `#29`, `#34`) were transient provider disconnects/timeouts with zero safety violations.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Backend & MCP | Python 3.12 · FastAPI · Official MCP SDK (`mcp 2.4.0`, Streamable HTTP) |
| Genie Agent | Python 3.12 · FastAPI SSE · OpenAI `gpt-6-luna` (prod) / Ollama (`gpt-oss:20b` tested) |
| Voice (B1) | Web Speech API (`en-IN`) + `gpt-4o-mini-transcribe` (STT) · `gpt-audio-mini` (`cedar` default, TTS) |
| Search & NLU | RapidFuzz (`partial_ratio` + dish-level matching) · Deterministic Hinglish fallback |
| Database | SQLite (local + serverless `/tmp` fallback) · Postgres / `psycopg` v3 ready (`DATABASE_URL`) |
| Frontend | React · Vite · TypeScript · Tailwind CSS v4 · Lucide Icons |
| Hosting | **Vercel Services** (`frontend`, `backend`, `genie` with private service binding) · Docker |

---

## Test Logins (Auto-Reset on Every Login)

Logging into any demo account resets its profile, clears its cart/extra orders, and restores 6 seeded `DELIVERED` orders so **G2** ("your usual") works at any time of day.

| Email | Password | City | Diet | Allergens | Budget |
| --- | --- | --- | --- | --- | --- |
| `demo.veg@twiggy.local` | `password123` | Bengaluru | `veg` | `peanut` | ₹1,000 |
| `demo.jain@twiggy.local` | `password123` | Mumbai | `jain` | `gluten` | ₹1,000 |
| `demo.nonveg@twiggy.local` | `password123` | Hyderabad | `nonveg` | `shellfish` | ₹1,000 |

---

## Local Setup

See [backend/.env.example](backend/.env.example), [genie/.env.example](genie/.env.example), and [frontend/.env.example](frontend/.env.example) for all environment variables.

```bash
# 1. Core API & MCP Server (port 8000)
cd backend
cp .env.example .env
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Genie Agent (port 8001, talks strictly over HTTP /mcp)
cd genie
cp .env.example .env
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001

# 3. Web App (port 5173)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

### Run Tests (30 / 30)
```bash
cd backend
for f in tests/test_audit_fixes.py tests/test_api_and_mcp.py tests/test_adversarial_failures.py tests/test_sanitization_pipeline.py tests/test_extras_and_contract.py tests/test_rogue_agent_and_fuzz.py; do
  .venv/bin/pytest "$f" -q || exit 1
done
```

### Run Evaluators
```bash
cd backend
# 1. Live decoupled Genie agent evaluator
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 35

# 2. Inline MCP contract baseline evaluator
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b
```

---

## Additional REST Endpoints

- **Human Approval:** `GET /approve/{approval_id}` · `GET/POST /api/approvals/{approval_id}[/approve|/reject]`
- **G2 Preference Memory:** `GET /api/preferences/summary`
- **G3 Live SSE Tracking:** `GET /api/orders/{order_id}/events`
- **B1 Voice Mode:** `POST /api/genie/transcribe` · `POST /api/genie/speak`
- **B2 Hinglish Normalizer:** `POST /api/nlu/normalize-hinglish`
- **B3 Group Orders:** `POST /api/groups` · `POST /api/groups/{code}/join` · `GET/PATCH /api/groups/{code}` · `GET /api/groups/{code}/events` · `POST/PATCH/DELETE /api/groups/{code}/items[/{id}]` · `DELETE /api/groups/{code}/members/{user_id}` · `POST /api/groups/{code}/lock|unlock|revoke|checkout`
- **B4 Suggestions:** `GET /api/suggestions?city=...`

---

## AI Usage Log

| Date | Tool / Model | Usage |
| --- | --- | --- |
| 2026-12-22 | Antigravity | OpenAI `gpt-6-luna` compatibility, **B1** voice mode (`gpt-4o-mini-transcribe` STT + `gpt-audio-mini` / `cedar` TTS + Settings selector), demo-account login reset, **Vercel Services** live deploy, parallel `tool_call_id` fix, M6 `gpt-6-luna` 35-intent eval with real token cost, hero banner, screenshots, docs polish |
| 2026-12-22 | OpenAI (`gpt-6-luna`, `gpt-4o-mini-transcribe`, `gpt-audio-mini`) | Production Genie agent, server-side STT fallback, natural TTS voice output, and M6 35-intent eval run |
| 2026-12-22 | Antigravity | Typed Pydantic `outputSchema` on all 8 MCP tools, audit fixes merged to `main`, 30/30 pytest verification |
| 2026-12-21 | Antigravity | Architecture, Commerce API + MCP server, guardrails, sanitization pipeline, adversarial tests, M6 eval harness, G2/G3/B2/B3/B4, RapidFuzz search, decoupled `genie/` agent, React + Vite `frontend/` UI |
| 2026-12-21 | Ollama (`gpt-oss:20b`) | Local MCP contract testing, persona stress tests, sanitizer checks, and M6 25-intent baseline eval |

## License

Built solo for **India AI Open · Round 2 (2026)**.
