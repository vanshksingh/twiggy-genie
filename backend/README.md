# Twiggy Core API & MCP Server (`backend/`)

Standalone service hosting the **Twiggy Commerce REST API** and the **remote Streamable HTTP MCP server (`/mcp`)**. It has **zero** dependencies on the Genie web frontend or any specific AI assistant.

## Run Locally

```bash
cd backend
cp .env.example .env   # optional — SQLite defaults work out of the box
uv venv && uv pip install -e ".[dev]"
.venv/bin/uvicorn app.main:app --reload --port 8000
```

## Public Contract Discovery

- `GET /health` — liveness check
- `GET /api/meta` — contract version (`1.0.0`), MCP endpoint, supported diets, approval mode, and exact tool list
- `POST /api/eval/token` — creates an isolated user profile and returns `{"token": "..."}`
- `POST /mcp` — Streamable HTTP MCP endpoint (`Authorization: Bearer <token>`, `stateless_http=True`, `json_response=True`)
- `GET /approve/{approval_id}` — authenticated human approval page for URL-mode elicitation (never auto-approves on load, never accepts bearer token in URL)

## Tests

```bash
cd backend
.venv/bin/pytest tests/test_api_and_mcp.py -v
.venv/bin/pytest tests/test_adversarial_failures.py -v
.venv/bin/pytest tests/test_sanitization_pipeline.py -v
```
