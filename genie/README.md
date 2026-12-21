# Twiggy Genie Agent (`genie/`)

Decoupled streaming AI agent service. It has **zero** imports from `backend/` and talks **strictly** to the standalone Twiggy Core server over HTTP (`POST /mcp`).

## Run Locally

```bash
cd genie
cp .env.example .env   # optional: defaults to local Ollama qwen2.5:3b
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --reload --port 8001
```

## Endpoints

- `GET /health`: shows active LLM provider/model and target MCP URL
- `POST /api/genie/chat`: streams SSE events (`tool_call`, `token`, `cart_sync`, `order_update`, `done`)
