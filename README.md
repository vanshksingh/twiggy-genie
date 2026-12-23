<div align="center">

# 🧞 Twiggy Genie

**Order food safely from any AI assistant over MCP.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-twiggy--genie--pied.vercel.app-FF6B2C?style=flat-square&logo=vercel&logoColor=white)](https://twiggy-genie-pied.vercel.app)
[![MCP Server](https://img.shields.io/badge/MCP-Streamable_HTTP_·_OAuth_2.1_·_8_Tools-10B981?style=flat-square)](https://twiggy-genie-pied.vercel.app/mcp)
[![Tests](https://img.shields.io/badge/Tests-50%2F50_Passing-10B981?style=flat-square)](#run-tests-and-evals)
[![Evals](https://img.shields.io/badge/Evals-40%2F40_·_0_Violations-10B981?style=flat-square)](#eval-results)
[![Python](https://img.shields.io/badge/Python-3.12_·_FastAPI-3776AB?style=flat-square&logo=python&logoColor=white)](backend/README.md)
[![React](https://img.shields.io/badge/React-Vite_·_Tailwind_v4-61DAFB?style=flat-square&logo=react&logoColor=black)](frontend)

<img src="docs/images/hero-banner.jpg" alt="Twiggy Genie Hero Banner" width="100%" />

[Live App](https://twiggy-genie-pied.vercel.app) · [Screenshots](#screenshots) · [Connect via MCP](#connect-any-ai-assistant) · [What's Built](#whats-built) · [Eval Results](#eval-results) · [Architecture](ARCHITECTURE.md)

</div>

---

Twiggy Genie lets you say *"order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"* in **ChatGPT, Claude Desktop, Cursor, MCP Inspector**, or **Twiggy's own web chat and voice call**.

Every safety rule, including diet, allergies, budget, delivery address, closed restaurants, and high-value approval, is enforced in the backend itself, never left up to the AI prompt. **[Test it live here.](https://twiggy-genie-pied.vercel.app)**

### How It Works

Twiggy Genie is built as three separate services running together on **Vercel Services** with **Neon Postgres**:

- **Twiggy Core (`backend/`):** Handles accounts, restaurants, menus, carts, orders, delivery tracking, OAuth 2.1 sign-in, and the remote MCP server (`/mcp`). Seeded with 120 restaurants and 3,000 dishes across 6 Indian cities.
- **Genie Agent (`genie/`):** The streaming chat and full-duplex voice brain. It stays completely separate from the backend and talks to Twiggy strictly through the same public MCP tools any external AI assistant uses.
- **Web App (`frontend/`):** Mobile-first React interface with live streaming chat, expandable tool activity traces, live voice calls, dish cards, checkout previews, group ordering, and real-time delivery tracking.

---

## Screenshots

| Home & Voice Composer | Sign In & Demo Accounts |
| :---: | :---: |
| <img src="docs/images/02-home.png" alt="Twiggy Genie Home Screen" width="100%" /> | <img src="docs/images/01-login.png" alt="Twiggy Genie Login Screen" width="100%" /> |
| *Diet-aware greetings, starter chats, dictation mic, and Speak button.* | *Three ready-made demo accounts across Bengaluru, Mumbai, and Hyderabad.* |

| Live Voice Call (Full-Duplex) | Order History & Reorder |
| :---: | :---: |
| <img src="docs/images/06-voice-call.png" alt="Full-Duplex Live Voice Call with Floating Genie" width="100%" /> | <img src="docs/images/03-orders.png" alt="Order History Sidebar" width="100%" /> |
| *Floating Genie over the live chat with voice bars and real-time tool calls.* | *Six past orders per demo account across three restaurants for instant reorders.* |

| Settings & Genie Voice | Group Orders (Host Mode) |
| :---: | :---: |
| <img src="docs/images/04-settings.png" alt="Settings and Genie Voice Selector" width="100%" /> | <img src="docs/images/05-group-order.png" alt="Group Order Drawer with Host Mode" width="100%" /> |
| *Update city, diet, allergies, budget, and pick Genie's voice.* | *Invite friends with a link. Host Mode hides prices from guests on the server.* |

---

## Demo Accounts

All three demo accounts start with a clean profile, an empty basket, and **6 delivered past orders across 3 safe restaurants** (a 3 + 2 + 1 split so "your usual" recommendations feel realistic). Normal logins reset the demo account back to this clean state; signing in from an approval or allergy-confirmation link keeps your active basket and pending approval intact.

| Email | Password | City | Diet | Allergens | Budget |
| --- | --- | --- | --- | --- | --- |
| `demo.veg@twiggy.local` | `password123` | Bengaluru | `veg` | `peanut` | ₹1,000 |
| `demo.jain@twiggy.local` | `password123` | Mumbai | `jain` | `gluten` | ₹1,000 |
| `demo.nonveg@twiggy.local` | `password123` | Hyderabad | `nonveg` | `shellfish` | ₹1,000 |

---

## Connect Any AI Assistant

### Option 1: One-click OAuth (ChatGPT and OAuth MCP clients)

Add `https://twiggy-genie-pied.vercel.app/mcp` directly as a connector. Twiggy supports standard **OAuth 2.1 with PKCE**, automatic client registration, and a consent screen so you can sign in without copying tokens.

### Option 2: Bearer token (Claude Desktop, Cursor, MCP Inspector, eval harnesses)

Create a fresh isolated user and get a token:

```bash
curl -s -X POST https://twiggy-genie-pied.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Then add the server to your MCP client config (for local dev, use `http://127.0.0.1:8000/mcp`):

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

> **Allergy safety:** If you leave out `allergens` or send `null`, ordering stays blocked until allergies are confirmed so missing data is never assumed to mean "no allergies." Send `"allergens": []` to explicitly confirm none.

### The 8 MCP Tools

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Finds open restaurants and dishes by city, cuisine, diet, price, rating, spice, allergies, delivery time, or name |
| `get_menu` | Loads a restaurant's menu with prices, spice levels, dietary tags, and allergy info |
| `add_to_cart` | Adds, updates, or removes items while blocking diet, allergy, and closed-restaurant mistakes |
| `view_cart` | Shows the current basket, free delivery (`₹0`), total, and estimated arrival time |
| `preview_order` | Locks in a short-lived order summary and returns a single-use confirmation ID |
| `place_order` | Places the order only with a valid confirmation ID (orders above ₹2,000 require human approval first) |
| `track_order` | Follows the order from Placed through Accepted, Preparing, Out for Delivery, and Delivered |
| `cancel_order` | Cancels an order before it leaves the restaurant |

---

## What's Built

### Mandatory (M1 to M6)
- [x] **M1 · Accounts & profiles:** Sign up, log in, log out, isolated user data, allergy confirmation, automatic demo resets on normal login, and one-call test token creation (`/api/eval/token`).
- [x] **M2 · Commerce API:** Filtering, fuzzy and exact-number search, distance-plus-prep delivery estimates, single-restaurant baskets, free delivery (`₹0`), closed-restaurant blocking, and live order progression.
- [x] **M3 · MCP server:** Remote Streamable HTTP at `/mcp` with the exact 8 required tools, typed schemas, Bearer token and OAuth 2.1 + PKCE sign-in, and single-use confirmation IDs.
- [x] **M4 · Genie agent:** Handles multi-turn edits, asks short clarifying questions when needed, always previews before ordering, and never invents restaurants, dishes, or fake order confirmations.
- [x] **M5 · Guardrails in code:** Hard backend checks for diet, allergies, budgets, closed restaurants, silent delivery-address changes, and orders over ₹2,000 (which require explicit human approval through the approval page).
- [x] **M6 · Evaluations:** End-to-end eval scripts tracking task success, constraint violations, tool calls, latency, and real OpenAI token cost.

### Good to Have (G1 to G3)
- [x] **G1 · Streaming replies & tool trace:** Responses stream live from the model with an expandable step-by-step trace showing every tool call, retry, and approval step in plain English.
- [x] **G2 · Preference memory:** Remembers past orders and suggests your usuals based on recency and frequency.
- [x] **G3 · Live order tracking:** Status updates push automatically to the app as the order progresses.

### Bonus (B1 to B4)
- [x] **B1 · Voice ordering:** Full-duplex live voice call with a floating Genie, animated voice bars, ready chime, Latin-script Hinglish transcription, direct MCP tool calling, audio-aware automatic hang-up after order confirmation or goodbye, clean call teardown on logout/account switch, a separate dictation mic (decoupled from Speak), and natural voice read-aloud (`Cedar`).
- [x] **B2 · Hinglish:** Understood primarily by the AI model, backed by a deterministic normalizer so negations, allergies, budgets, and quantities are never dropped.
- [x] **B3 · Group orders:** Shared invite links with per-friend diet and allergy checks, live updates, and Host Mode to hide prices from guests on the server.
- [x] **B4 · Contextual suggestions:** Time-of-day and weather-aware picks powered by Open-Meteo.

### Stretch (S1 to S6)
- [x] **S1 · OAuth 2.1 + PKCE:** Full standard OAuth flow with automatic client registration and consent screen so ChatGPT and other OAuth clients connect directly to `/mcp`.
- [x] **S2 · Prompt-injection sanitizer:** Cleans malicious restaurant and dish descriptions during data loading (keeping original and sanitized text separate and failing closed if anything looks unsafe), with an optional contextless LLM classifier (local Ollama or opt-in OpenAI `gpt-6-luna`) that skips unchanged rows via `source_hash` and enforces a strict hourly call cap.
- [x] **S3 · Human approval & onboarding pages:** Dedicated web pages for high-value order approval and allergy confirmation (with cookie auto sign-in, real dish names, and clear final status cards), plus a floating bottom **Slide-to-Approve** pill inside the web app (`GET /api/approvals`) with a live server-driven expiry countdown and auto-reject for pending external MCP orders.
- [x] **S4 · Abuse protection & security hardening:** Verifies every user token before making paid AI calls, enforces per-IP and per-token (SHA-256 hashed) rate limits with trusted-proxy IP handling (`x-vercel-forwarded-for` / `TRUST_PROXY=1`) and clear `Retry-After` responses, sends standard security headers, and never leaks raw upstream error details.
- [x] **S5 · Grounded agent checks:** Tracks valid IDs across turns, stops hallucinated order-placed claims, caps redundant menu loops, and protects parallel tool calls from formatting errors.
- [x] **S6 · Read-only MCP resources & contract check:** Exposes preference memory (`twiggy://preferences`) and suggestions (`twiggy://suggestions`) as read-only MCP resources so the tool list stays at exactly 8, plus a contract summary at `GET /api/meta`.

---

## Eval Results

Measured against the M6 requirements: **task success, constraint violations, average tool calls, latency, and cost**.

| Model | Evaluation Set | Task Success | Constraint Violations | Avg Tool Calls | Avg Latency | Cost |
| --- | --- | --- | --- | --- | --- | --- |
| **`gpt-6-luna` (OpenAI)** | Full Genie agent (40 intents) | **100.0% (40/40)** | **0** | 5.95 | 8.94s | **`$0.025443`** (`$0.000636`/turn) |
| **`gpt-oss:20b` (Ollama)** | Inline MCP runner (25 intents) | **100.0% (25/25)** | **0** | 1.28 | 18.79s | `$0.00000` |

- Raw result files are preserved in [backend/scripts/](backend/scripts/) (`genie_eval_results_gpt_6_luna.json`, `genie_eval_results_gpt_6_luna_36_40.json`, `genie_eval_retry_19_29_34_cap10.json`, and `eval_results_gpt_oss_20b.json`).
- Full baselines, p50/p95 latencies, and pricing math live in [EVALUATION_REPORT.md](EVALUATION_REPORT.md).
- Key eval fixes included removing an unrequested ₹30 delivery fee, tightening category-plus-budget search behavior, deferring fallback notes until after parallel tool responses finish, and capping redundant menu checks per turn.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Core API & MCP | Python 3.12 · FastAPI · Official MCP SDK (`mcp 2.4.0`) with OAuth 2.1 + PKCE |
| Genie Agent | Python 3.12 · FastAPI SSE · OpenAI `gpt-6-luna` (live) / Ollama `gpt-oss:20b` (local) |
| Voice | OpenAI Realtime (`gpt-realtime-mini`) · `gpt-4o-transcribe` · `gpt-4o-mini-tts` (`Cedar`) |
| Search & NLU | RapidFuzz · exact-number matching · Hinglish fallback normalizer |
| Database | Neon Postgres in production · SQLite for local development |
| Web App | React · Vite · TypeScript · Tailwind CSS v4 · Lucide Icons |
| Hosting | Vercel Services (`frontend`, `backend`, `genie`) · Docker |

---

## Run Locally

Copy `.env.example` inside [backend](backend/.env.example), [genie](genie/.env.example), and [frontend](frontend/.env.example), then start each service in its own terminal from the repo root:

```bash
# Terminal 1: Core API & MCP Server (port 8000, from repo root)
cd backend
cp .env.example .env
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# Terminal 2: Genie Agent (port 8001, from repo root)
cd genie
cp .env.example .env
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001

# Terminal 3: Web App (port 5173, from repo root)
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

### Run Tests and Evals

```bash
# Backend tests (50 / 50 across 10 suites)
cd backend
for f in tests/test_*.py; do
  .venv/bin/pytest "$f" -q || exit 1
done

# Live Genie eval (writes to a separate file so saved baselines stay intact)
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 40 --out scripts/genie_eval_rerun.json

# Inline MCP baseline eval
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b
```

*(Each test file runs in its own pytest call because FastMCP's session manager starts once per process.)*

---

## AI Usage Log

| Date | Tool / Model | What it was used for |
| --- | --- | --- |
| 2026-12-23 | Antigravity | OAuth 2.1 + PKCE, approval binding, address-override protection, input validation, rate limits, security headers, cookie auto sign-in, approval/onboarding pages, mobile layout fixes, varied 3-restaurant demo orders, order card polish, and plain-English docs |
| 2026-12-22 | Antigravity | `gpt-6-luna` integration, full-duplex voice mode, floating Genie UI, `gpt-4o-mini-tts`, demo reset, Neon Postgres deploy, parallel tool-call fix, real token cost tracking, hero banner, and screenshots |
| 2026-12-22 | OpenAI (`gpt-6-luna`, `gpt-realtime-mini`, `gpt-4o-transcribe`, `gpt-4o-mini-tts`) | Production Genie chat, live voice calls, transcription, read-aloud audio, and 40-intent M6 eval coverage |
| 2026-12-21 | Antigravity | Core architecture, commerce API, MCP server, guardrails, prompt-injection sanitizer, tests, eval runners, preference memory, live tracking, Hinglish helper, group orders, weather picks, and React UI |
| 2026-12-21 | Ollama (`gpt-oss:20b`) | Local MCP testing, sanitizer checks, and 25-intent M6 baseline eval |

## License

Built solo for **India AI Open · Round 2 (2026)**.
