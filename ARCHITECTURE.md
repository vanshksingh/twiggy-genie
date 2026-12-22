# Twiggy Genie: Architecture

Twiggy Genie is split into **three independently built services** deployed atomically via **Vercel Services** and connected only by versioned HTTP and MCP contracts. The Genie web frontend and agent can evolve without ever breaking external MCP clients (Claude Desktop, Cursor, MCP Inspector).

```mermaid
flowchart LR
    subgraph Clients["Clients (Decoupled)"]
        EXT["External AI Assistants\n(Claude Desktop, Cursor, MCP Inspector)"]
        WEB["Genie Web App (frontend/)\nReact + Vite + Tailwind v4 + Voice"]
        AGENT["Genie Agent (genie/)\nFastAPI SSE · gpt-6-luna · STT/TTS"]
    end

    subgraph Core["Twiggy Core Service (backend/)"]
        API["FastAPI Commerce & Extras API\n/api/* · SSE Tracking · /approve/{id}"]
        MCP["Streamable HTTP MCP Server\n/mcp (Bearer Auth, Stateless, 8 Tools)"]
        RES["Read-Only MCP Resources\ntwiggy://preferences · twiggy://suggestions"]
        GUARD["Hard-Coded Guardrails\n(Diet, Allergens, Closed, >₹2,000, Versions)"]
        SEARCH["RapidFuzz + Dish-Level Search\n+ Hinglish Safety-Net Fallback"]
        SVC["Shared Domain Layer\n(commerce.py & extras.py)"]
        SAN["Ingestion Sanitization Pipeline\n(app/sanitization/)"]
    end

    subgraph External["External Services"]
        OAI["OpenAI API\ngpt-6-luna · gpt-realtime-mini · gpt-4o-mini-transcribe · gpt-4o-mini-tts"]
        METEO["Open-Meteo Weather API"]
    end

    subgraph Storage["Persistence"]
        DB["SQLite (local / serverless /tmp)\nPostgres + psycopg v3 ready (DATABASE_URL)"]
    end

    EXT -- "MCP Streamable HTTP\nAuthorization: Bearer" --> MCP
    AGENT -- "Private Vercel Service Binding\nPOST /mcp · /api/auth/me" --> MCP
    WEB -- "Same-Origin REST / SSE\nCookie or Bearer" --> API
    WEB -- "Same-Origin SSE Chat + Voice" --> AGENT
    AGENT --> OAI

    API --> SVC
    MCP --> SVC
    MCP --> RES
    RES --> SVC
    SVC --> GUARD
    SVC --> SEARCH
    SVC --> METEO
    SVC --> DB
    SAN --> DB
```

## Production Deployment Topology (Vercel Services)

All three services ship together from `main` in one Vercel project (`vercel.json`) on `https://twiggy-genie-pied.vercel.app`:

| Path | Target Service | Notes |
| --- | --- | --- |
| `/api/genie/*` | `genie` | Streaming chat, `/api/genie/health`, `/api/genie/transcribe`, `/api/genie/speak` |
| `/api/*`, `/mcp`, `/approve/*`, `/onboarding/*`, `/health` | `backend` | Commerce REST API, Streamable HTTP MCP server, URL-mode approval pages |
| `/*` | `frontend` | Static Vite SPA with catch-all rewrite to `/index.html` |

`genie` talks to `backend` over a **private Vercel Service Binding** (`TWIGGY_BACKEND_URL`), avoiding hardcoded hostnames, public CORS hops, and Deployment Protection friction. SSO protection is disabled so the live `.vercel.app` link works publicly in an Incognito window.

## Key Architectural Decisions

1. **Decoupled Core & Contract Versioning:** Both REST and `/mcp` call `app/commerce.py`, `app/extras.py`, and `app/guardrails.py`. Neither imports anything from `frontend/` or `genie/`. `GET /api/meta` exposes `contract_version: "1.0.0"`, `mcp_endpoint`, `approval_mode`, and the exact 8 `mcp_tools`, enforced by regression tests against `POST /mcp` `tools/list`.
2. **Exact 8-Tool MCP Contract + Read-Only Bonus Resources:** Automated graders expect the exact 8 tool names on `/mcp`. Bonus capabilities **G2** (preference memory) and **B4** (time-of-day/weather suggestions) are exposed as **read-only MCP Resources** (`twiggy://preferences`, `twiggy://suggestions`) plus REST endpoints, alongside **G3** (bounded SSE tracking), **B2** (Hinglish normalizer), and **B3** (group orders).
3. **Server-Owned Confirmation, Versions & Native URL-Mode Elicitation:**
   - `preview_order` creates an immutable `order_confirmations` snapshot with `cart_version`, `address_version`, `total_paise`, SHA-256 `cart_hash`, and TTL.
   - `place_order` validates owner, expiry, `cart_version`, `address_version`, live `total_paise`, and fresh diet/allergen rules, then claims the confirmation via an **atomic conditional `UPDATE`** (preventing concurrent double-order races).
   - High-value orders (`> ₹2,000`, or every order when `APPROVAL_MODE=always`) create a `pending_approvals` record and trigger `mcp 2.4.0`'s native **`ctx.elicit_url(...)`** toward `/approve/{approval_id}` (cookie-auth login page, never auto-approving on `GET`, never putting bearer tokens in the URL). Stateless clients receive a structured `approval_required` fallback with `approval_url` and native MCP **`isError: true`**.
4. **Ingestion-Time Prompt-Injection Sanitization (`app/sanitization/`):**
   - `restaurant_descriptions` stores `raw_description` and `sanitized_description` separately with `sanitization_status` (`clean | redacted | withheld | pending | failed`), `risk_level`, `classification`, `removed_segments`, and SHA-256 `source_hash`.
   - `normalizer.py` strips zero-width Unicode, HTML comments, chat-template tokens, and instruction-override patterns.
   - `validator.py` deterministically verifies every retained segment is an **exact verbatim substring** in **original order** with **no removed segment remaining**. Any failure **fails closed** (`withheld`/`failed`).
   - REST and MCP handlers **only** read `sanitized_description`.
5. **Search & Hinglish Safety Net:**
   - `search_restaurants` searches restaurant name, cuisine, ID, and every menu dish name using **RapidFuzz** (`fuzz.partial_ratio >= 78`) plus exact substring matching.
   - `app/hinglish.py` provides a zero-cost backup normalizer if raw Hinglish lands in `query` without ever overriding explicit typed parameters sent by an AI agent.
6. **Stateless Serverless Design & Demo Reset:**
   - `/mcp` runs with `stateless_http=True, json_response=True` (no `307` redirects on exact `/mcp`).
   - Order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) is computed deterministically from `placed_at` elapsed time so cold starts never lose state.
   - `reset_demo_user()` in `backend/app/seed.py` resets the 3 demo accounts (`demo.veg`, `demo.jain`, `demo.nonveg`) back to their default profile, empty cart, and 6 seeded `DELIVERED` historical orders on every login.
7. **Decoupled Genie Agent (`genie/`) & Voice Mode (B1):**
   - `genie/` has zero imports from `backend/`, tracks cross-turn grounded restaurant/dish IDs, blocks ungrounded dish IDs and fake order-placed claims, accumulates real OpenAI token usage (`prompt_tokens`, `cached_tokens`, `completion_tokens`, `total_tokens`) in the SSE `done` event, and defers auto-fallback `system` notes until after all parallel `tool_call_id` responses to stay strictly compatible with OpenAI tool-calling contracts.
   - Supports OpenAI reasoning-series compatibility (`_is_reasoning_model()` omits custom `temperature` and sets `reasoning_effort="none"` with Chat Completions tools), transient HTTP retries, **`gpt-4o-mini-transcribe`** STT fallback (`/api/genie/transcribe`), **`gpt-4o-mini-tts`** TTS (`/api/genie/speak`, defaulting to `cedar`, 128 kbps MP3), and full-duplex **`gpt-realtime-mini`** WebRTC voice mode (`/api/genie/realtime/token` + `/api/genie/mcp-call` direct 8-tool MCP proxy with `get_order_history` and `end_voice_call` client helpers).
8. **Group Orders & Server-Side No Money Mode:**
   - `group_orders` and `group_members` enforce authenticated reads, host-only lock/unlock/revoke/member-removal/checkout, live `PATCH /api/groups/{code}` toggling of `hide_prices`, and separate response schemas (`GroupOrderParticipantView` strips all financial keys server-side when `hide_prices=True`).

## Data Model Summary

| Table | Purpose |
| --- | --- |
| `users` | Auth credentials (PBKDF2), city/lat/lng, diet, allergens, `allergens_confirmed`, budget, `cart_version`, `address_version` |
| `auth_tokens` | SHA-256 hashed bearer tokens / HttpOnly session cookies with expiry |
| `restaurants` | Seeded `R001`-`R120` (coordinates, rating, open hours, `is_open`, price band) |
| `restaurant_descriptions` | Isolated `raw_description` vs `sanitized_description` + scan metadata & `source_hash` |
| `dishes` | Seeded `D0001`-`D3000` (`veg_type`, `jain_friendly`, `spice_level`, `allergens`, price, prep time) |
| `cart_items` | Per-user single-restaurant cart |
| `order_confirmations` | Versioned preview snapshots with `cart_hash`, `total_paise`, `status`, TTL, `used_at` |
| `pending_approvals` | Server-owned human approval records for URL-mode elicitation |
| `orders` | Placed orders with immutable item snapshot, lifecycle state, and `manual_stage_offset` |
| `group_orders` / `group_members` / `group_order_items` | Shared invite-code group carts (`GRP-...`), membership, `hide_prices`, and per-friend guardrail checks |

## Trade-offs

- **Why `confirmation_id` lives in code (not the prompt):** External MCP clients and LLMs are untrusted callers that can hallucinate, replay, or be steered by prompt injections. `preview_order` creates a short-lived server-owned snapshot bound to `user_id`, `cart_version`, `address_version`, SHA-256 `cart_hash`, and `total_paise`; `place_order` revalidates live state and consumes it via an atomic conditional `UPDATE`. Prompt instructions alone cannot guarantee single-use, tamper-proof ordering.
- **`DELIVERY_FEE_RUPEES=0` default:** Removing our extra `₹30` delivery fee eliminated budget mismatch failures (like `#28`) and aligned pricing strictly with the dataset and problem statement.
- **`APPROVAL_MODE=high_value_only` (default) vs `always`:** Default keeps automated eval harnesses smoothly testing `preview_order` -> `place_order(confirmation_id)` on normal orders while requiring approval above `₹2,000`; `always` locks down every transaction for interactive MCP clients.
- **Deferred fallback notes in `genie/`:** OpenAI rejects `system` messages interleaved between parallel `tool` responses (`HTTP 400`). Queueing auto-fallback notes until after the `for tc in calls:` loop preserves full ReAct recovery without breaking parallel tool calls.
- **SQLite locally / Postgres in prod:** Fast zero-config local dev & tests while remaining ready for Neon Postgres via `DATABASE_URL` (`psycopg` v3).

## Known Limits

- **Serverless SQLite fallback until Neon is attached:** `backend/app/db.py` supports Postgres (`psycopg` v3) out of the box via `DATABASE_URL`; until a Neon Postgres store is connected in Vercel Storage, production falls back to `/tmp/twiggy.db` (auto-seeded from the bundled JSONs on cold start).
- **Browser auth & CSRF:** Backend issues `HttpOnly` `twiggy_session` cookies, while the React app also keeps the bearer token in `localStorage` for **Copy MCP Setup** and Bearer calls.
- **In-memory Genie session state:** `genie/` stores per-`(token, conversation_id)` state in memory rather than persisting chat threads in Postgres.
- **Dataset allergen metadata:** Allergen checks rely strictly on dataset labels and cannot guarantee absence of kitchen cross-contamination.
