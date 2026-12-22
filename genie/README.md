# Twiggy Genie Agent (`genie/`)

Decoupled streaming AI agent service. It has **zero** imports from `backend/` and talks **strictly** to the standalone Twiggy Core server over HTTP (`POST /mcp`, `GET /api/auth/me`, `GET /api/preferences/summary`).

## Run Locally

```bash
cd genie
cp .env.example .env
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --reload --port 8001
```

## Supported Providers

- **OpenAI (production):** `LLM_PROVIDER=openai`, `LLM_MODEL=gpt-6-luna`, `LLM_REASONING_EFFORT=none` (`_is_reasoning_model()` omits custom `temperature` and handles Chat Completions function tools cleanly).
- **Ollama (local):** `LLM_PROVIDER=ollama`, `LLM_MODEL=gpt-oss:20b` (tested baseline, 25/25 pass, 0 violations).

## Endpoints

- `GET /health` and `GET /api/genie/health`: active LLM provider, model, and target MCP URL
- `POST /api/genie/chat`: streams SSE events (`activity`, `tool_start`, `tool_call`, `cards`, `elicitation`, `cart_sync`, `order_update`, `token`, `done` with `usage`)
- `POST /api/genie/transcribe`: server-side speech-to-text fallback via OpenAI `gpt-4o-mini-transcribe` (`multipart/form-data`, requires `python-multipart`)
- `POST /api/genie/speak`: natural voice synthesis via OpenAI `gpt-audio-mini` (defaults to `cedar`, returns `audio/mpeg`)
- `POST /api/genie/support`: lightweight order-help chat endpoint

## Reliability & Safety Guards

- Tracks cross-turn grounded restaurant/dish IDs so the model can never invent ungrounded IDs.
- Blocks hallucinated "order placed" claims when `place_order` was never called.
- Defers auto-fallback `system` notes until after all parallel `tool_call_id` responses to stay strictly compliant with OpenAI Chat Completions tool pairing.
- Retries transient HTTP disconnects/timeouts up to 3 times with clean error formatting.
- Accumulates real `prompt_tokens`, `cached_tokens`, `completion_tokens`, and `total_tokens` in the SSE `done` event for accurate M6 cost tracking.
