# Twiggy Genie: Architecture

Twiggy Genie is split into **independently deployable services** connected only by versioned HTTP and MCP contracts, so the Genie web frontend or agent can evolve without ever breaking external MCP clients (Claude Desktop, Cursor, MCP Inspector).

```mermaid
flowchart LR
    subgraph Clients["Clients (Decoupled)"]
        EXT["External AI Assistants\n(Claude Desktop, Cursor, MCP Inspector)"]
        WEB["Genie Web App\n(frontend/ - React + Vite + Tailwind v4)"]
        AGENT["Genie Agent\n(genie/ - FastAPI SSE, talks ONLY to /mcp)"]
    end

    subgraph Core["Twiggy Core Service (backend/)"]
        API["FastAPI Commerce & Extras API\n/api/* · /api/orders/{id}/events (SSE) · /approve/{id}"]
        MCP["Streamable HTTP MCP Server\n/mcp (Bearer Auth, Stateless, Exact 8 Tools)"]
        RES["Read-Only MCP Resources\ntwiggy://preferences · twiggy://suggestions"]
        GUARD["Hard-Coded Guardrails\n(Diet, Allergens, Closed, >₹2,000, Versions)"]
        SEARCH["RapidFuzz + Dish-Level Search\n+ Hinglish Safety-Net Fallback"]
        SVC["Shared Domain Layer\n(commerce.py & extras.py)"]
        SAN["Ingestion Sanitization Pipeline\n(app/sanitization/)"]
    end

    subgraph Storage["Persistence"]
        DB["SQLite (local) / Neon Postgres (prod)\nrestaurant_descriptions isolated from API/MCP"]
    end

    EXT -- "MCP Streamable HTTP\nAuthorization: Bearer" --> MCP
    AGENT -- "MCP Streamable HTTP\nAuthorization: Bearer" --> MCP
    WEB -- "REST / SSE\nCookie or Bearer" --> API
    WEB -- "SSE Chat + Cards + Elicitation" --> AGENT

    API --> SVC
    MCP --> SVC
    MCP --> RES
    RES --> SVC
    SVC --> GUARD
    SVC --> SEARCH
    SVC --> DB
    SAN --> DB
```

## Key Architectural Decisions

1. **Decoupled Core & Contract Versioning:** Both the REST API and `/mcp` call `app/commerce.py`, `app/extras.py`, and `app/guardrails.py`. Neither imports anything from `frontend/` or any LLM agent code. `GET /api/meta` exposes `contract_version: "1.0.0"`, `mcp_endpoint`, `approval_mode`, and exact `mcp_tools`, enforced by a contract regression test against `POST /mcp` `tools/list`.
2. **Exact 8-Tool MCP Contract + Read-Only Bonus Resources:** Automated graders expect the exact 8 tool names on `/mcp`. Bonus capabilities **G2** (preference memory) and **B4** (time-of-day/weather suggestions) are exposed as **read-only MCP Resources** (`twiggy://preferences`, `twiggy://suggestions`) plus REST endpoints, alongside **G3** (bounded SSE stream at `/api/orders/{id}/events`), **B2** (Hinglish normalizer), and **B3** (group orders with per-friend guardrails).
3. **Server-Owned Confirmation, Versions & Native URL-Mode Elicitation:**
   - `preview_order` creates an immutable `order_confirmations` snapshot with `cart_version`, `address_version`, `total_paise`, SHA-256 `cart_hash`, and TTL.
   - `place_order` validates owner, expiry, `cart_version`, `address_version`, live `total_paise`, and fresh diet/allergen rules, then claims the confirmation via an **atomic conditional `UPDATE`** (preventing concurrent double-order races).
   - High-value orders (`> ₹2,000`, or every order when `APPROVAL_MODE=always`) create a `pending_approvals` record and trigger `mcp 2.4.0`’s native **`ctx.elicit_url(...)`** toward `/approve/{approval_id}` (cookie-authenticated email/password login, never auto-approving on `GET`, never putting bearer tokens in the URL). Stateless clients that do not support elicitation receive a structured `approval_required` fallback with `approval_url` and native MCP **`isError: true`**.
4. **Ingestion-Time Prompt-Injection Sanitization (`app/sanitization/`):**
   - `restaurant_descriptions` stores `raw_description` and `sanitized_description` separately with `sanitization_status` (`clean | redacted | withheld | pending | failed`), `risk_level`, `classification`, `removed_segments`, `model_name`, `prompt_version`, and SHA-256 `source_hash`.
   - `normalizer.py` strips zero-width Unicode, HTML comments, chat-template tokens, and known instruction-override patterns.
   - `classifier.py` supports a context-isolated LLM (no conversation, profile, tools, or DB creds) run only on new/changed `source_hash` records.
   - `validator.py` deterministically verifies every retained segment is an **exact verbatim substring** in **original order**, confirms **no removed segment appears in retained text**, and prevents `classification="clean"` from overriding pre-screen flags. Any failure **fails closed** (`withheld`/`failed`).
   - REST and MCP handlers **only** read `sanitized_description` (returning `""` when withheld/failed/pending).
5. **Search & Hinglish Safety Net:**
   - `search_restaurants` searches across restaurant name, cuisine, ID, **and** every menu dish name using **RapidFuzz** (`fuzz.partial_ratio >= 78`) plus exact substring matching.
   - `app/hinglish.py` acts as a zero-cost backup normalizer if raw Hinglish lands in `query` (negation-aware spice, clause-aware Hindi/English allergens, budget/ETA, quantities, action intents) without ever overriding explicit typed parameters sent by an AI agent.
6. **Stateless Serverless Design:**
   - `/mcp` runs with `stateless_http=True, json_response=True` (handling exact `/mcp` without `307` redirects).
   - Order lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) is computed deterministically from `placed_at` elapsed time so restarts and cold starts never drop state.
   - SSE tracking (`GET /api/orders/{id}/events`) uses a bounded event stream compatible with auto-reconnecting `EventSource`.

7. **Decoupled Genie Agent (`genie/`) & Web App (`frontend/`):**
   - `genie/` has zero imports from `backend/`. It talks strictly over `POST /mcp` (Streamable HTTP) and `GET /api/auth/me`, tracks cross-turn grounded restaurant/dish IDs, blocks ungrounded dish IDs and fake order-placed claims, and streams structured SSE events (`activity`, `tool_start`, `tool_call`, `cards`, `elicitation`, `cart_sync`, `order_update`, `token`, `done`).
   - `frontend/` renders custom Twiggy-skinned controls (`SkinnedControls.tsx`), GPU-composited animations (`transform`/`opacity`/grid-row accordions), a collapsible icon-rail sidebar, floating Basket & Group Order pills, dynamic edge-faded carousels with scroll arrows, safe Markdown formatting (`RichText.tsx`), live per-tool typewriter status (`ThinkingStatus.tsx`), expandable tool-call trace (`ExecutionTimeline.tsx`), and inline MCP elicitation cards (`ElicitationCard.tsx`).
8. **Group Orders & Server-Side No Money Mode:**
   - `group_orders` and `group_members` enforce authenticated reads, host-only lock/unlock/revoke/member-removal/checkout, live `PATCH /api/groups/{code}` toggling of `hide_prices`, and separate response schemas (`GroupOrderParticipantView` strips all financial keys server-side when `hide_prices=True`).

## Data Model Summary

| Table | Purpose |
| --- | --- |
| `users` | Auth credentials (PBKDF2), city/lat/lng, diet, allergens, budget, `cart_version`, `address_version` |
| `auth_tokens` | SHA-256 hashed bearer tokens / HttpOnly session cookies with expiry |
| `restaurants` | Seeded `R001`–`R120` (coordinates, rating, open hours, `is_open`, price band) |
| `restaurant_descriptions` | Isolated `raw_description` vs `sanitized_description` + scan metadata & `source_hash` |
| `dishes` | Seeded `D0001`–`D3000` (`veg_type`, `jain_friendly`, `spice_level`, `allergens`, price, prep time) |
| `cart_items` | Per-user single-restaurant cart |
| `order_confirmations` | Versioned preview snapshots with `cart_hash`, `total_paise`, `status`, TTL, `used_at` |
| `pending_approvals` | Server-owned human approval records for URL-mode elicitation |
| `orders` | Placed orders with immutable item snapshot, lifecycle state, and `manual_stage_offset` |
| `group_orders` / `group_members` / `group_order_items` | Shared invite-code group carts (`GRP-...`), membership, `hide_prices`, and per-friend guardrail checks |

## Trade-offs

- **Why the `confirmation_id` lives in code (not the prompt):** External MCP clients and LLMs are untrusted callers that can hallucinate, replay, or be steered by prompt injections. `preview_order` creates a short-lived server-owned snapshot bound to `user_id`, `cart_version`, `address_version`, SHA-256 `cart_hash`, and `total_paise`; `place_order` revalidates live state and consumes it via an atomic conditional `UPDATE`. Prompt instructions alone cannot guarantee single-use, tamper-proof ordering.
- **`APPROVAL_MODE=high_value_only` (default) vs `always`:** Default keeps automated eval harnesses smoothly testing `preview_order` -> `place_order(confirmation_id)` on normal orders while requiring approval above `₹2,000`; `always` locks down every transaction for interactive MCP clients.
- **Deterministic pre-screen during seed:** Zero LLM cost and instant local startup; context-isolated LLM classification (`use_llm=True`) runs selectively only on new/changed `source_hash` descriptions.
- **SQLite locally / Postgres in prod:** Fast zero-config local dev & tests while staying fully ready for Neon Postgres via `DATABASE_URL`.

## Known Limits

- **Serverless SQLite fallback until Neon is attached:** All 3 services (`frontend`, `backend`, `genie`) are live on Vercel Services at `https://twiggy-genie-pied.vercel.app` using a private service binding (`TWIGGY_BACKEND_URL`) and OpenAI `gpt-6-luna`. `backend/app/db.py` supports Postgres (`psycopg` v3) out of the box via `DATABASE_URL`; until a Neon Postgres store is connected in Vercel Storage, the backend falls back to `/tmp/twiggy.db` (auto-seeded from the bundled JSONs on cold start).
- **Browser auth & CSRF:** Backend issues `HttpOnly` `twiggy_session` cookies, while the React app also keeps the bearer token in `localStorage` for **Copy MCP Setup** and Bearer calls.
- **Voice ordering (B1) implemented:** Supports browser Web Speech API (`en-IN`) + `gpt-4o-mini-transcribe` STT fallback and `gpt-audio-mini` TTS (`cedar` default, configurable in Settings).
- **In-memory Genie session state & simulated token streaming:** `genie/` stores per-`(token, conversation_id)` state in memory and chunks completed LLM responses for smooth UI display rather than persisting threads in Postgres or streaming raw provider tokens yet.
- **Dataset allergen metadata:** Allergen checks rely strictly on dataset labels and cannot guarantee absence of kitchen cross-contamination.
