# Twiggy Genie — Architecture

Twiggy Genie is intentionally split into **independently deployable services** connected only by versioned HTTP and MCP contracts, so the Genie web frontend or agent can change without ever breaking external MCP clients (Claude Desktop, Cursor, MCP Inspector).

```mermaid
flowchart LR
    subgraph Clients["Clients (Decoupled)"]
        EXT["External AI Assistants\n(Claude Desktop, Cursor, MCP Inspector)"]
        WEB["Genie Web App\n(frontend/ — React + Vite)"]
        AGENT["Genie Agent\n(genie/ — talks ONLY to /mcp)"]
    end

    subgraph Core["Twiggy Core Service (backend/)"]
        API["FastAPI Commerce REST API\n/api/* & /approve/{id}"]
        MCP["Streamable HTTP MCP Server\n/mcp (Bearer Auth, Stateless)"]
        GUARD["Hard-Coded Guardrails\n(Diet, Allergens, Closed, >₹2,000, Versions)"]
        SVC["Shared Domain Layer\n(commerce.py)"]
        SAN["Ingestion Sanitization Pipeline\n(app/sanitization/)"]
    end

    subgraph Storage["Persistence"]
        DB["SQLite (local) / Neon Postgres (prod)\nraw vs sanitized tables separated"]
    end

    EXT -- "MCP Streamable HTTP\nAuthorization: Bearer" --> MCP
    AGENT -- "MCP Streamable HTTP\nAuthorization: Bearer" --> MCP
    WEB -- "REST / SSE\nAuthorization: Bearer" --> API
    WEB -. "Chat" .-> AGENT

    API --> SVC
    MCP --> SVC
    SVC --> GUARD
    SVC --> DB
    SAN --> DB
```

## Key Architectural Decisions

1. **Single source of truth, zero frontend coupling:** Both the REST API and `/mcp` call `app/commerce.py` and `app/guardrails.py`. Neither imports anything from `frontend/` or any LLM agent code. Contract metadata is exposed at `GET /api/meta` (`contract_version: "1.0.0"`).
2. **Server-owned confirmation & approval state:** `place_order` requires an unexpired, unused, same-user `confirmation_id` from `preview_order` with matching `cart_version`, `address_version`, and `total_paise`. An atomic conditional `UPDATE` prevents concurrent double-order race conditions. High-value orders (`> ₹2,000`, or all orders when `APPROVAL_MODE=always`) create a `pending_approvals` record and surface URL-mode elicitation pointing to `/approve/{approval_id}` (never carrying bearer tokens in the URL and never auto-approving on `GET`).
3. **Ingestion-time prompt-injection sanitization:** Restaurant descriptions are processed once at ingestion (`app/sanitization/`) and stored separately in `restaurant_descriptions` (`raw_description` vs `sanitized_description`, plus `sanitization_status`, `source_hash`, `removed_segments`, `model_name`, `prompt_version`). Deterministic validation rejects hallucinated or reordered LLM output and fails closed (`withheld` / `failed`). API and MCP handlers only read `sanitized_description`.
4. **Stateless MCP & timestamp-driven simulator:** `/mcp` runs with `stateless_http=True, json_response=True`, and order status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) is computed deterministically from `placed_at` elapsed time — so server restarts and serverless cold starts never drop state.
5. **Trade-offs:**
   - Default `APPROVAL_MODE=high_value_only` keeps automated eval harnesses working smoothly on standard orders while enforcing human approval above `₹2,000`; `APPROVAL_MODE=always` locks down every purchase for interactive MCP clients.
   - Deterministic pre-screen runs during local seed with zero external LLM cost; the context-isolated LLM classifier (`use_llm=True`) runs only on new/changed `source_hash` descriptions.
