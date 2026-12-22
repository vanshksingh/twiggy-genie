<div align="center">

# 🧞 Twiggy Genie

**Order food from any AI assistant over MCP.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-twiggy--genie--pied.vercel.app-FF6B2C?style=flat-square&logo=vercel&logoColor=white)](https://twiggy-genie-pied.vercel.app)
[![MCP Server](https://img.shields.io/badge/MCP-Streamable_HTTP_·_8_Tools-10B981?style=flat-square)](https://twiggy-genie-pied.vercel.app/mcp)
[![Tests](https://img.shields.io/badge/Tests-37%2F37_Passing-10B981?style=flat-square)](#run-tests-and-evals)
[![Guardrails](https://img.shields.io/badge/M6_Violations-0-10B981?style=flat-square)](#eval-results)
[![Python](https://img.shields.io/badge/Python-3.12_·_FastAPI-3776AB?style=flat-square&logo=python&logoColor=white)](backend/README.md)
[![React](https://img.shields.io/badge/React-Vite_·_Tailwind_v4-61DAFB?style=flat-square&logo=react&logoColor=black)](frontend)

<img src="docs/images/hero-banner.jpg" alt="Twiggy Genie Hero Banner" width="100%" />

[Live App](https://twiggy-genie-pied.vercel.app) · [Screenshots](#screenshots) · [Use with MCP](#use-with-claude-desktop-cursor-or-mcp-inspector) · [Eval Results](#eval-results) · [Architecture](ARCHITECTURE.md) · [Audit](AUDIT_REPORT.md) · [Test Matrix](TEST_MATRIX.md)

</div>

---

Twiggy Genie lets you say *"order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"* in **Claude Desktop, Cursor, MCP Inspector**, or **Twiggy's own web chat**. Every rule for diet, allergens, budget, closed restaurants, and order confirmation is enforced in backend code, not just the prompt. **[Test it live here.](https://twiggy-genie-pied.vercel.app)**

### How it is split up

The app runs as three separate services deployed together on **Vercel Services**:

1. **Twiggy Core (`backend/`)**: FastAPI commerce API and remote MCP server (`/mcp`) with 8 tools, seeded from `twiggy_genie_v1/` (120 restaurants, 3,000 dishes).
2. **Genie Agent (`genie/`)**: Standalone streaming chat and voice service. It never imports from `backend/` and only talks to it over HTTP (`/mcp`).
3. **Web App (`frontend/`)**: React + Vite + Tailwind app with live chat, visible tool calls, voice mode, dish carousels, slide-to-order checkout, group orders, and live delivery tracking.

---

## Screenshots

| Home & Voice Composer | Sign In & Demo Accounts |
| :---: | :---: |
| <img src="docs/images/02-home.png" alt="Twiggy Genie Home Screen" width="100%" /> | <img src="docs/images/01-login.png" alt="Twiggy Genie Login Screen" width="100%" /> |
| *Diet-aware greetings, seeded chats, dictation mic, and Speak button.* | *Three ready-to-use demo accounts across Bengaluru, Mumbai, and Hyderabad.* |

| Live Voice Call (Full-Duplex) | Order History & Reorder |
| :---: | :---: |
| <img src="docs/images/06-voice-call.png" alt="Full-Duplex Live Voice Call with Floating Genie" width="100%" /> | <img src="docs/images/03-orders.png" alt="Order History Sidebar" width="100%" /> |
| *Transparent floating Genie over live chat with waveform bars and direct MCP calls.* | *Past orders seeded across breakfast, lunch, and dinner for one-tap reorder.* |

| Settings & Genie Voice | Group Orders (Host Mode) |
| :---: | :---: |
| <img src="docs/images/04-settings.png" alt="Settings and Genie Voice Selector" width="100%" /> | <img src="docs/images/05-group-order.png" alt="Group Order Drawer with Host Mode" width="100%" /> |
| *Edit city, diet, allergies, budget, and pick Genie's voice (`Cedar` default).* | *Invite friends with a link. Host Mode hides prices from guests at the API level.* |

---

## Demo Accounts

Each demo login resets to a clean profile, empty cart, and 6 delivered past orders whenever you sign in, so every walkthrough starts fresh.

| Email | Password | City | Diet | Allergens | Budget |
| --- | --- | --- | --- | --- | --- |
| `demo.veg@twiggy.local` | `password123` | Bengaluru | `veg` | `peanut` | ₹1,000 |
| `demo.jain@twiggy.local` | `password123` | Mumbai | `jain` | `gluten` | ₹1,000 |
| `demo.nonveg@twiggy.local` | `password123` | Hyderabad | `nonveg` | `shellfish` | ₹1,000 |

---

## Use with Claude Desktop, Cursor, or MCP Inspector

### 1. Get a test token

```bash
curl -s -X POST https://twiggy-genie-pied.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

This creates a fresh isolated user and returns `{"token": "...", "user_id": "...", "profile": {...}}`.

> **Safety note:** If `"allergens"` is omitted or `null`, ordering stays blocked until allergies are confirmed so missing data is never treated as "no allergies." Passing `"allergens": []` confirms no allergies.

### 2. Add Twiggy to your MCP client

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

For local dev, swap the URL to `http://127.0.0.1:8000/mcp`.

### 3. Available MCP tools (8 exact)

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Search by city, cuisine, veg/jain, price, rating, spice, allergens, ETA, or dish name |
| `get_menu` | Load a restaurant's menu (`R001`-`R120`, `D0001`-`D3000`) with safety flags |
| `add_to_cart` | Add, update, or remove (`quantity=0`) dishes with hard-coded diet and allergen checks |
| `view_cart` | Show items, subtotal, delivery fee (`₹0`), total, and ETA |
| `preview_order` | Lock in a short-lived cart snapshot and return a `confirmation_id` |
| `place_order` | Place the order using a valid, unused `confirmation_id` (asks approval above ₹2,000) |
| `track_order` | Follow `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |
| `cancel_order` | Cancel before the order goes out for delivery |

Extra bonus data is exposed as read-only MCP resources (`twiggy://preferences` and `twiggy://suggestions`) so the tool list stays at exactly 8. Contract discovery lives at `GET /api/meta`, `GET /health`, and `GET /api/genie/health`.

---

## What's Built

### Mandatory
- [x] **M1 · Auth & profile:** Sign up, login, hashed tokens, per-user isolation, `/api/eval/token`, allergy confirmation, demo reset on login.
- [x] **M2 · Commerce API:** Filters, RapidFuzz dish/name search, ETA calculation, carts, order lifecycle simulator, closed-restaurant blocking, `₹0` delivery fee.
- [x] **M3 · MCP server:** Remote Streamable HTTP at `/mcp`, exact 8 tools with typed schemas, bearer auth, single-use `confirmation_id`, URL-mode approval elicitation.
- [x] **M4 · Genie agent:** Multi-turn edits, clarifying questions, preview before ordering, grounded ID checks, and fake-order claim blocking.
- [x] **M5 · Guardrails in code:** Allergen and diet blocks, `> ₹2,000` re-confirmation, cart/address version checks, and ingestion-time prompt-injection sanitization.
- [x] **M6 · Evals:** End-to-end eval scripts reporting task success, violations, tool calls, latency, and cost.

### Good to have
- [x] **G1 · Streaming chat:** Real-time upstream token streaming (`provider_sse` from OpenAI/Ollama) with a live, expandable tool-call trace.
- [x] **G2 · Preference memory:** Remembers past orders and suggests your usuals (`GET /api/preferences/summary`, `twiggy://preferences`).
- [x] **G3 · Live order tracking:** Real-time SSE updates pushed to the UI (`GET /api/orders/{id}/events`).

### Bonus
- [x] **B1 · Voice ordering:** Full-duplex OpenAI Realtime (`gpt-realtime-mini`, WebRTC) voice mode with a floating transparent Genie, animated composer waveform, **Voice mode started / stopped** chat dividers, direct calls to all 8 MCP tools (plus `get_order_history` and `end_voice_call` helpers, keeping `/mcp` strictly at 8 tools), Hindi/Hinglish Latin-script STT prompting, auto-hangup on goodbye, separate dictation mic button, and `gpt-4o-mini-tts` (`Cedar` default, 128 kbps MP3) for message read-aloud.
- [x] **B2 · Hinglish:** Understood primarily by the backend LLM (`gpt-6-luna` / `gpt-oss:20b`), with `backend/app/hinglish.py` acting as a deterministic safety-net fallback (`POST /api/nlu/normalize-hinglish`) for negations, allergens, budgets, and quantities.
- [x] **B3 · Group orders:** Shared invite links (`?group=CODE`), per-friend safety checks, live SSE updates, and Host Mode to hide prices from guests.
- [x] **B4 · Contextual suggestions:** Time-of-day and weather-aware picks using Open-Meteo (`GET /api/suggestions`).

---

## Eval Results

Metrics reported as asked in M6: **task success, constraint violations, average tool calls, latency, and cost**.

| Model | Runner (Intents) | Task Success | Constraint Violations | Avg Tool Calls | Avg Latency | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| **`gpt-6-luna` (OpenAI)** | `run_genie_eval.py` (35) | **91.4% (32/35)** | **0** | 5.83 | 10.94s | **`$0.017803`** (`$0.000509`/turn) |
| **`gpt-oss:20b` (Ollama)** | `run_evals.py` (25) | **100.0% (25/25)** | **0** | 1.28 | 18.79s | `$0.00000` |

- Raw outputs: [genie_eval_results_gpt_6_luna.json](backend/scripts/genie_eval_results_gpt_6_luna.json) (`gpt-6-luna`, 12,702.2 avg tokens/turn measured from OpenAI usage at `$0.10`/1M input, `$0.01`/1M cached input, `$0.50`/1M output) and [eval_results_gpt_oss_20b.json](backend/scripts/eval_results_gpt_oss_20b.json) (`gpt-oss:20b`). Full baselines, p50/p95 latencies, and failure breakdown live in [EVALUATION_REPORT.md](EVALUATION_REPORT.md).
- **What we fixed from evals:** An auto-fallback `system` message was being added inside a parallel `tool_calls` loop, causing OpenAI HTTP 400 errors. Deferring it until after all tool responses raised the 35-intent `gpt-6-luna` run from **82.9% (29/35)** to **91.4% (32/35)** with **0 violations**. The remaining 3 misses (`#19`, `#29`, `#34`) were transient OpenAI disconnects/timeouts.

---

## Tech Stack

| Layer | What we used |
| --- | --- |
| Backend & MCP | Python 3.12 · FastAPI · Official MCP SDK (`mcp 2.4.0`, Streamable HTTP) |
| Genie Agent | Python 3.12 · FastAPI SSE · OpenAI `gpt-6-luna` (live) / Ollama `gpt-oss:20b` (local) |
| Voice (B1) | OpenAI Realtime (`gpt-realtime-mini`, WebRTC) + `gpt-4o-mini-transcribe` (Latin Hinglish prompt) · `gpt-4o-mini-tts` (`Cedar` default) |
| Search & NLU | RapidFuzz · deterministic Hinglish normalizer |
| Database | SQLite (local + serverless `/tmp` fallback) · Postgres / `psycopg` v3 ready via `DATABASE_URL` |
| Frontend | React · Vite · TypeScript · Tailwind CSS v4 · Lucide Icons |
| Hosting | Vercel Services (`frontend`, `backend`, `genie` with private service binding) · Docker |

---

## Run Locally

Copy `.env.example` in each service folder ([backend](backend/.env.example), [genie](genie/.env.example), [frontend](frontend/.env.example)) and run all three:

```bash
# 1. Core API & MCP Server (port 8000)
cd backend
cp .env.example .env
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Genie Agent (port 8001)
cd genie
cp .env.example .env
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001

# 3. Web App (port 5173)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

### Run Tests and Evals

```bash
# Backend test suite (37 / 37)
cd backend
for f in tests/test_audit_fixes.py tests/test_api_and_mcp.py tests/test_adversarial_failures.py tests/test_sanitization_pipeline.py tests/test_extras_and_contract.py tests/test_rogue_agent_and_fuzz.py tests/test_red_team_audit.py; do
  .venv/bin/pytest "$f" -q || exit 1
done

# Live Genie eval (35 intents)
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 35

# Inline MCP baseline eval (25 intents)
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b
```

---

## AI Usage Log

| Date | Tool / Model | What it was used for |
| --- | --- | --- |
| 2026-12-22 | Antigravity | `gpt-6-luna` support, full-duplex Realtime voice mode (B1) with transparent floating Genie, `gpt-4o-mini-tts`, demo reset, Vercel Services deploy, parallel `tool_call_id` fix, real token cost tracking, hero banner, UI screenshots, and docs |
| 2026-12-22 | OpenAI (`gpt-6-luna`, `gpt-realtime-mini`, `gpt-4o-mini-transcribe`, `gpt-4o-mini-tts`) | Production Genie chat, full-duplex voice ordering, STT fallback, TTS read-aloud, and 35-intent M6 eval run |
| 2026-12-21 | Antigravity | Architecture, commerce API, MCP server, guardrails, sanitization pipeline, tests, eval scripts, G2/G3/B2/B3/B4, decoupled `genie/` agent, and React UI |
| 2026-12-21 | Ollama (`gpt-oss:20b`) | Local MCP testing, persona checks, sanitizer tests, and 25-intent M6 baseline eval |

## License

Built solo for **India AI Open · Round 2 (2026)**.
