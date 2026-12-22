# Twiggy Core API & MCP Server (`backend/`)

Standalone service hosting the **Twiggy Commerce REST API** and the **remote Streamable HTTP MCP server (`/mcp`)**. It has **zero** dependencies on the Genie web frontend or any specific AI assistant.

## Run Locally

```bash
cd backend
cp .env.example .env   # optional: SQLite defaults work out of the box
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```

## Key Endpoints

- `GET /health`: liveness check
- `GET /api/meta`: contract version (`1.0.0`), MCP endpoint, supported diets, approval mode, `delivery_fee_rupees` (`0`), and exact 8-tool list
- `POST /api/eval/token`: creates an isolated user profile and returns `{"token": "...", "user_id": "...", "profile": {...}}`
- `POST /api/auth/signup` / `POST /api/auth/login` / `GET /api/auth/me` / `PUT /api/auth/profile` (demo accounts auto-reset to default state on every login via `reset_demo_user()`)
- `POST /mcp`: Streamable HTTP MCP endpoint (`Authorization: Bearer <token>`, `stateless_http=True`, `json_response=True`, typed `outputSchema` on all 8 tools)
- `GET /approve/{approval_id}`: authenticated human approval page for URL-mode elicitation (never auto-approves on `GET`, never puts bearer token in URL)
- `GET /api/orders/{order_id}/events`: bounded SSE live order tracking stream (**G3**)
- `GET /api/preferences/summary`: exponential time-decay preference memory (**G2**)
- `GET /api/suggestions?city=...`: time-of-day and weather suggestions (**B4**)
- `/api/groups/*`: shared invite-code group orders with server-side No Money Mode (**B3**)

## Database

- **Local dev:** SQLite (`sqlite:///./twiggy.db`) auto-seeded from `twiggy_genie_v1/` (`R001`-`R120`, `D0001`-`D3000`) plus 3 demo accounts and 6 `DELIVERED` historical orders each.
- **Production (Vercel):** Supports Postgres via `DATABASE_URL` (`postgresql+psycopg://` normalized automatically, `psycopg[binary]` included in `requirements.txt`). Falls back to `/tmp/twiggy.db` if `DATABASE_URL` is unset, seeded from bundled `backend/twiggy_genie_v1/`.

## Tests (30 / 30 across 6 suites)

```bash
cd backend
for f in tests/test_audit_fixes.py tests/test_api_and_mcp.py tests/test_adversarial_failures.py tests/test_sanitization_pipeline.py tests/test_extras_and_contract.py tests/test_rogue_agent_and_fuzz.py; do
  .venv/bin/pytest "$f" -q || exit 1
done
```

## Evaluators

```bash
# Live decoupled Genie agent evaluator (35 intents)
.venv/bin/python scripts/run_genie_eval.py --backend http://127.0.0.1:8000 --genie http://127.0.0.1:8001 --limit 35

# Inline MCP contract baseline evaluator (25 intents)
.venv/bin/python scripts/run_evals.py --limit 25 --model gpt-oss:20b
```
