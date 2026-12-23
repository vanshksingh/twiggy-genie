# Twiggy Genie: Architecture

Twiggy Genie is split into **three independently built services** deployed together on **Vercel Services** and connected only by clean HTTP and MCP contracts. That keeps the web app and Genie agent completely separate from external MCP clients (ChatGPT, Claude Desktop, Cursor, MCP Inspector).

```mermaid
flowchart LR
    subgraph Clients["Clients (Decoupled)"]
        EXT["External AI Assistants\n(ChatGPT, Claude Desktop, Cursor, MCP Inspector)"]
        WEB["Web App (frontend/)\nReact + Vite + Tailwind v4 + Voice"]
        AGENT["Genie Agent (genie/)\nFastAPI SSE · gpt-6-luna · Voice"]
    end

    subgraph Core["Twiggy Core Service (backend/)"]
        API["FastAPI Commerce & OAuth 2.1 API\n/api/* · /oauth/* · /approve/{id}"]
        MCP["Streamable HTTP MCP Server\n/mcp (Bearer / OAuth, 8 Tools)"]
        RES["Read-Only MCP Resources\ntwiggy://preferences · twiggy://suggestions"]
        GUARD["Backend Guardrails\n(Diet, Allergens, Budget, Closed, Address, >₹2,000)"]
        SEARCH["Fuzzy & Exact-Number Search\n+ Hinglish Fallback Normalizer"]
        SVC["Shared Domain Layer\n(commerce.py & extras.py)"]
        SAN["Prompt-Injection Sanitizer\n(app/sanitization/)"]
    end

    subgraph External["External Services"]
        OAI["OpenAI API\ngpt-6-luna · gpt-realtime-mini · gpt-4o-transcribe · gpt-4o-mini-tts"]
        METEO["Open-Meteo Weather API"]
    end

    subgraph Storage["Persistence"]
        DB["Neon Postgres (production)\nSQLite (local dev)"]
    end

    EXT -- "MCP Streamable HTTP\nOAuth 2.1 or Bearer" --> MCP
    AGENT -- "Private Vercel Service Binding\nPOST /mcp · /api/auth/me" --> MCP
    WEB -- "Same-Origin REST / SSE\nCookie or Bearer" --> API
    WEB -- "Same-Origin SSE Chat + WebRTC Voice" --> AGENT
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

## Production Deployment (Vercel Services)

All three services deploy from `main` in one Vercel project (`https://twiggy-genie-pied.vercel.app`):

| Path | Service | Purpose |
| --- | --- | --- |
| `/api/genie/*` | `genie` | Streaming chat, health, live voice token, MCP proxy, STT, TTS, and support chat |
| `/api/*`, `/mcp`, `/.well-known/*`, `/oauth/*`, `/approve/*`, `/onboarding/*`, `/health` | `backend` | Commerce API, MCP server, OAuth 2.1 server, and human approval pages |
| `/*` | `frontend` | Static React app |

In production, `genie` reaches `backend` over a **private Vercel Service Binding** (`TWIGGY_BACKEND_URL`). Persistent data lives in **Neon Postgres** (connected via `DATABASE_URL`).

## Core Design Choices

1. **Shared business rules:** Both the REST API and the MCP server call the same backend service layer. No rule is duplicated or hidden inside prompts. `GET /api/meta` publishes the exact contract version, endpoint, and 8-tool list.
2. **Exact 8 MCP tools plus read-only bonus resources:** External evaluators expect the exact 8 tool names on `/mcp`. Preference memory (`twiggy://preferences`) and contextual suggestions (`twiggy://suggestions`) live as read-only MCP resources alongside REST endpoints so `tools/list` stays strictly at 8.
3. **OAuth 2.1 + PKCE and Bearer auth:** `/mcp` accepts standard Bearer tokens (including `/api/eval/token` for automated graders) as well as OAuth 2.1 + PKCE with RFC 9728 and RFC 8414 discovery, dynamic client registration, consent, and single-use `S256` code exchange.
4. **Tamper-proof confirmation and high-value approval (`> ₹2,000`):**
   - `preview_order` locks in an immutable cart snapshot with `cart_version`, `address_version`, `total_paise`, SHA-256 `cart_hash`, and expiry. It rejects silent delivery-address overrides (`400 ADDRESS_CHANGE_REQUIRED`).
   - `place_order` checks ownership, expiry, versions, live price, and fresh diet/allergen rules, then consumes the confirmation atomically so concurrent requests cannot double-order.
   - Above `₹2,000`, `place_order` strictly requires a verified `PendingApproval` row bound via `hmac.compare_digest` (SHA-256) to the exact order snapshot and consumed atomically. A caller-supplied `confirm_high_value=true` boolean is ignored as proof of approval.
   - Because Vercel serverless runs `/mcp` in stateless JSON mode (`stateless_http=True, json_response=True`), server-to-client `elicitation/create` falls back cleanly to returning `isError: true`, `HIGH_VALUE_RECONFIRM_REQUIRED`, `approval_id`, and `approval_url` pointing to `/approve/{id}`.
5. **Cookie auto sign-in & in-app approval pill:** `/approve/{id}` and `/onboarding/allergens` use an `HttpOnly` `twiggy_session` cookie (`Secure` in production), never auto-approve on `GET`, show real dish names and clear final status cards, and pass `preserve_session: true` during sign-in so demo carts and pending approvals are preserved. The web app also polls `GET /api/approvals` and displays a floating bottom **Slide-to-Approve** pill (reusing `SlideToOrder`) with a server-driven `expires_at` countdown and auto-reject, independent of the top live order tracking pill.
6. **Prompt-injection sanitization at load time:** Restaurant descriptions store `raw_description` and `sanitized_description` separately. Zero-width characters, hidden comments, chat-template tokens, and instruction-override phrases are stripped, and any uncertain output fails closed. An optional contextless LLM classifier (`SANITIZER_PROVIDER=ollama` locally or opt-in `openai` / `gpt-6-luna`) skips unchanged `source_hash` rows and enforces a strict `SANITIZER_MAX_CALLS_PER_HOUR` cap (default `20`). API and MCP responses only read the sanitized copy.
7. **Abuse protection & rate limiting:** `genie/` verifies every bearer token against `/api/auth/me` before calling OpenAI (`401` on invalid/forged tokens). Both services run bounded-memory sliding-window per-IP and per-token (SHA-256 hashed) rate limits with trusted-proxy IP handling (`x-vercel-forwarded-for` on Vercel, `TRUST_PROXY=1` elsewhere, `429` with `Retry-After` and `X-RateLimit-Scope`), emit standard security headers (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` in production), and never leak raw upstream errors.
8. **Search precision & Hinglish fallback:** Search combines RapidFuzz matching across restaurant names, cuisines, and dish names with exact trailing-number matching (so `Dosa Junction 7` never returns `Dosa Junction 97`). Strict validation rejects invalid `limit`, `veg_type`, and spice ranges. `app/hinglish.py` acts as a zero-cost backup normalizer alongside the primary LLM.
9. **Decoupled Genie agent & full-duplex voice:** `genie/` streams real upstream tokens, tracks grounded restaurant/dish IDs across turns, blocks fake order-placed claims, caps repeated `get_menu` loops (`10` per turn, `max_tool_turns=15`), and supports WebRTC full-duplex voice (`gpt-realtime-mini`) with `gpt-4o-transcribe` (Latin-script Hinglish prompt), `gpt-4o-mini-tts` (`Cedar`), and direct calls to all 8 MCP tools.
10. **Group orders & server-side No Money Mode:** When the host turns on `hide_prices`, participant REST and SSE payloads use a separate schema that strips all prices and totals on the server.
11. **Varied demo accounts:** Each of the 3 demo accounts (`demo.veg`, `demo.jain`, `demo.nonveg`) resets on normal login to 6 delivered past orders spread across 3 safe open restaurants (`3 + 2 + 1` split) so both order history and "your usual" memory work naturally.

## Database Tables

| Table | Purpose |
| --- | --- |
| `users` | Accounts (PBKDF2 passwords), location, diet, allergens, budget, `cart_version`, `address_version` |
| `auth_tokens` | SHA-256 hashed bearer tokens and HttpOnly session cookies |
| `oauth_clients` / `oauth_codes` | Dynamic OAuth 2.1 clients and single-use `S256` PKCE authorization codes |
| `restaurants` | Seeded `R001`-`R120` (coordinates, rating, hours, `is_open`, price band) |
| `restaurant_descriptions` | Separate `raw_description` and `sanitized_description` with scan status and hash |
| `dishes` | Seeded `D0001`-`D3000` (diet, Jain status, spice level, allergens, price, prep time) |
| `cart_items` | Per-user single-restaurant basket |
| `order_confirmations` | Versioned single-use checkout snapshots |
| `pending_approvals` | Server-owned human approval records bound to exact order snapshots |
| `orders` | Placed orders with immutable item snapshots and deterministic lifecycle stage |
| `group_orders` / `group_members` / `group_order_items` | Shared invite-code group carts, `hide_prices`, and per-friend safety checks |

## Trade-offs

- **Server-side confirmation vs. prompt-only checks:** Relying on prompts to confirm orders is easy to bypass through mistakes or prompt injections. Locking a short-lived snapshot on the server (`preview_order` -> `place_order`) adds one extra step, but guarantees single-use, tamper-proof ordering.
- **Stateless `approval_url` fallback vs. native SSE elicitation:** Vercel serverless works best with stateless HTTP POST responses, which cannot hold open bidirectional server-to-client prompts. Returning a verified `approval_url` keeps compatibility with ChatGPT, MCP Inspector, and automated eval harnesses while enforcing the exact same human-approval rule.
- **Zero delivery fee (`₹0`):** The problem statement does not specify a delivery charge, so removing our extra fee avoided unnecessary budget mismatches and kept totals strictly equal to dataset dish prices.
- **Default `high_value_only` approval mode vs. `always`:** Normal orders flow cleanly through `preview_order` -> `place_order(confirmation_id)` for automated tests, while anything over `₹2,000` still requires explicit human approval through `/approve/{id}`.
- **Neon Postgres in production vs. SQLite locally:** Local development and tests stay zero-config with SQLite, while production uses Neon Postgres for durable carts, orders, and tokens across cold starts.

## Known Notes

- **Stateless MCP & elicitation:** Vercel serverless requires stateless HTTP POST responses, so interactive URL-mode elicitation uses the server-enforced `approval_url` fallback rather than bidirectional SSE prompts.
- **In-memory rate limits & chat state:** Per-IP rate limits and Genie session maps are stored in process memory; pair with Vercel Firewall / WAF rules and an OpenAI spend cap for full multi-region protection.
- **Allergen metadata:** Checks rely strictly on the supplied dataset labels and cannot guarantee absence of kitchen cross-contamination.
