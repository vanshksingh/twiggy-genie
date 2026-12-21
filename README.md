# Twiggy Genie

Order food from any AI assistant over **MCP (Model Context Protocol)** — built for **India AI Open · Round 2 (AI Engineer · Build)**.

> **Status:** Initial repository setup (local development in progress). Live deployment, test credentials, and eval benchmarks will be added as each phase lands.

## Overview

Twiggy Genie consists of three components:

1. **Twiggy Commerce API** — FastAPI backend serving restaurants, menus, carts, orders, auth/profiles, and an order-status lifecycle simulator seeded from the official dataset (`R001`–`R120`, `D0001`–`D3000`).
2. **Twiggy MCP Server** — Remote **Streamable HTTP** MCP server at `/mcp` (`stateless_http=True`), authenticated per user via bearer token, exposing all 8 required tools with typed schemas and server-side safety guardrails.
3. **Genie Web App** — React + Vite + TypeScript chat interface with streaming replies, visible tool-call traces, live cart panel, preference memory, live order tracking, and bonus ordering experiences.

## Planned Tech Stack

| Layer | Choice |
| --- | --- |
| Backend & MCP | Python · FastAPI · Official MCP SDK (`FastMCP`, Streamable HTTP) |
| Database | Neon Postgres (production) · SQLite (local development) |
| Frontend | React · Vite · TypeScript · Tailwind CSS · Lucide Icons · Framer Motion |
| Agent / LLM | OpenAI-compatible tool-calling client (configurable via `.env`) |
| Hosting | Vercel (frontend + stateless Python API & MCP) |

## Required Contract

### Eval Token Endpoint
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
Creates a fresh isolated user with the given profile and returns `{"token": "..."}` usable as the MCP bearer token (`Authorization: Bearer <token>`).

### MCP Endpoint & Tools
Endpoint: `/mcp` (Streamable HTTP, per-user bearer auth)

| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Filter restaurants by city, cuisine, veg/diet, price, rating, and ETA |
| `get_menu` | Fetch dishes for a restaurant (IDs preserved as `R001`–`R120`, `D0001`–`D3000`) |
| `add_to_cart` | Add dishes with code-enforced allergen, diet, and closed-restaurant checks |
| `view_cart` | Return current user's cart items and subtotal |
| `preview_order` | Compute totals, ETA, and return a server-side `confirmation_id` |
| `place_order` | Place order (requires valid, unexpired `confirmation_id` from `preview_order`) |
| `track_order` | Return order status along `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` |
| `cancel_order` | Cancel an active order where allowed |

## Setup (Coming in Phase 1)

Local setup instructions and `.env.example` will be added alongside the backend and frontend scaffolding.

## Test Logins

_To be added once authentication and seed accounts are implemented._

## Feature Status

### Mandatory
- [ ] **M1** Auth & profile (diet, allergens, address, budget, per-user isolation)
- [ ] **M2** Commerce API (filters, ETA, menus, carts, order lifecycle simulator, closed-restaurant blocking)
- [ ] **M3** MCP server (`/mcp`, 8 exact tools, typed schemas, bearer auth, `confirmation_id` enforcement)
- [ ] **M4** Genie agent (multi-turn edits, clarifying questions, preview + confirmation before ordering)
- [ ] **M5** Hard-coded guardrails (allergens, diet, >₹2,000 re-confirmation, prompt-injection defense)
- [ ] **M6** End-to-end eval script (≥25 intents: task success, violations, tool calls, latency, cost)

### Good to Have
- [ ] **G1** Streaming replies with readable tool-call trace
- [ ] **G2** Preference memory from past orders
- [ ] **G3** Live order tracking pushed into chat (SSE / WebSocket)

### Bonus
- [ ] Voice ordering (speech in and out)
- [ ] Hinglish support
- [ ] Group orders via shared link
- [ ] Time-of-day / weather suggestions

## Eval Results

_To be populated after running the M6 eval suite._

| Metric | Value |
| --- | --- |
| Intents evaluated | — |
| Task success rate | — |
| Constraint violations | — |
| Avg tool calls | — |
| Avg latency | — |
| Estimated cost | — |

## AI Usage Log

| Date | Tool / Model | Usage |
| --- | --- | --- |
| 2026-12-21 | Antigravity | Problem-statement analysis, architecture planning, initial repo & README setup |

## License

Built solo for India AI Open · Round 2 (2026).
