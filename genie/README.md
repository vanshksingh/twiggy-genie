# Twiggy Genie Agent (`genie/`)

Decoupled streaming AI chat and full-duplex voice service. Zero imports from `backend/`; it communicates **strictly** over HTTP (`POST /mcp`, `GET /api/auth/me`, `GET /api/preferences/summary`).

## Run Locally

```bash
cd genie
cp .env.example .env
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --reload --port 8001
```

## Supported Providers

- **OpenAI (production):** `LLM_PROVIDER=openai`, `LLM_MODEL=gpt-6-luna`, `LLM_REASONING_EFFORT=none` (`_is_reasoning_model()` omits custom `temperature` and handles Chat Completions function tools cleanly).
- **Ollama (local):** `LLM_PROVIDER=ollama`, `LLM_MODEL=gpt-oss:20b` (tested baseline: 25/25 pass, 0 violations).

## Endpoints

- `GET /health` and `GET /api/genie/health`: active LLM provider, model, and target MCP URL
- `POST /api/genie/chat`: streams SSE events (`activity`, `tool_start`, `tool_call`, `cards`, `elicitation`, `cart_sync`, `order_update`, `token`, `done` with real token `usage`)
- `POST /api/genie/realtime/token`: mints an ephemeral OpenAI Realtime (`gpt-realtime-mini`) WebRTC client secret wired to all 8 MCP tools plus `get_order_history` and `end_voice_call` helpers, using `gpt-4o-transcribe` (Latin-script Hinglish instruction prompt) and native `1.0` voice speed
- `POST /api/genie/mcp-call`: strictly allowlisted 8-tool Bearer proxy to `/mcp` returning enriched dish cards and compact model output for Realtime tool calls
- `POST /api/genie/transcribe`: server-side speech-to-text fallback via OpenAI `gpt-4o-transcribe` (`multipart/form-data`, max 15 MB)
- `POST /api/genie/speak`: natural voice synthesis via OpenAI `gpt-4o-mini-tts` (defaults to `cedar`, 128 kbps MP3; also supports `gpt-audio-mini`)
- `POST /api/genie/support`: lightweight order-help chat endpoint (no tools)

## Security & Reliability Controls

- **Bearer token verification:** `/api/genie/realtime/token`, `/transcribe`, `/speak`, and `/support` verify the caller's token against `/api/auth/me` before making any paid OpenAI request (forged/expired tokens return `401`).
- **Per-IP rate limiting & security headers (`app/rate_limit.py`):** Bounded-memory sliding-window limits (`realtime/token` 8/min, `support` 15/min, `transcribe` 20/min, `chat` 25/min, `speak` 30/min, `mcp-call` 90/min) returning `429 RATE_LIMIT_EXCEEDED` with `Retry-After`, plus `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` in production.
- **Sanitized upstream errors:** Raw OpenAI error bodies and exceptions are logged server-side and never returned in client `502` responses.
- **Grounded agent guards:** Tracks cross-turn restaurant/dish IDs, blocks hallucinated "order placed" claims when `place_order` was never called, defers auto-fallback `system` notes until after parallel `tool_call_id` responses, retries transient disconnects/timeouts up to 3 times, and reports real token usage for M6 cost tracking.
