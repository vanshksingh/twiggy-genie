# Twiggy Genie Agent (`genie/`)

This is the standalone AI chat and live voice service behind Twiggy Genie. It shares zero code with the backend and connects strictly over HTTP using the same MCP tools available to any external assistant.

## What It Does

- **Streaming chat (`POST /api/genie/chat`):** Streams replies live from the AI model while sending real-time progress events for tool calls, dish cards, basket updates, retries, and approval prompts.
- **Full-duplex voice calls (`POST /api/genie/realtime/token`):** Starts a live WebRTC voice session using OpenAI Realtime (`gpt-realtime-mini`) wired to all 8 MCP tools (plus order-history and end-call helpers), Latin-script Hinglish transcription (`gpt-4o-transcribe`), and natural `1.0` speaking speed. Gives a short spoken confirmation and hangs up cleanly after `place_order` succeeds or on goodbye (waiting for audio completion), and tears down cleanly on logout or account switch.
- **Voice message helpers:** Provides server-side speech-to-text fallback (`POST /api/genie/transcribe`) and natural read-aloud audio (`POST /api/genie/speak`, `Cedar` voice by default).
- **MCP tool proxy (`POST /api/genie/mcp-call`):** Allowlisted bridge used by live voice calls to invoke the 8 Twiggy MCP tools and return clean dish cards for the UI.
- **Order help chat (`POST /api/genie/support`):** Lightweight support assistant for quick order questions without calling ordering tools.
- **Health check (`GET /health`, `GET /api/genie/health`):** Reports the active AI provider, model, and target MCP server.

## Supported AI Models

- **OpenAI (production):** `gpt-6-luna` for chat, `gpt-realtime-mini` for live voice, `gpt-4o-transcribe` for speech-to-text, and `gpt-4o-mini-tts` for read-aloud audio.
- **Ollama (local):** `gpt-oss:20b` for fully local testing and evaluation.

## Safety & Reliability

- **Auth before paid calls:** Verifies every user's bearer token against the backend before calling OpenAI, blocking forged or expired tokens with `401`.
- **Rate limits & security headers:** Applies per-IP and per-token (SHA-256 hashed) rate limits with trusted-proxy IP handling (`x-vercel-forwarded-for` on Vercel, `TRUST_PROXY=1` elsewhere) and `Retry-After` headers, plus standard security headers (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, and `HSTS` in production).
- **Clean errors:** Logs raw upstream provider errors on the server and never exposes them to clients.
- **Grounded responses:** Tracks valid restaurant and dish IDs across turns, blocks fake "order placed" claims if no order was placed, caps repeated menu lookups, handles parallel tool calls cleanly, and reports real token usage for cost tracking.

## Run Locally

```bash
cd genie
cp .env.example .env
uv venv && uv pip install -e .
.venv/bin/uvicorn app.main:app --reload --port 8001
```
