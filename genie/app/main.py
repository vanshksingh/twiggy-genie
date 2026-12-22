from __future__ import annotations

from typing import Any

import httpx
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from app.agent import _chat_llm, _strip_fancy_dashes, run_genie_chat_stream
from app.config import get_settings

settings = get_settings()
origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()] or ["*"]

app = FastAPI(
    title="Twiggy Genie Agent Service",
    version="0.1.0",
    description="Decoupled streaming AI agent communicating strictly with Twiggy Core over MCP (/mcp).",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=("*" not in origins),
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[dict[str, Any]] = Field(default_factory=list)
    conversation_id: str = Field(default="default", min_length=1, max_length=128)


class SupportRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    order_id: str = Field(default="", max_length=64)
    restaurant_name: str = Field(default="", max_length=120)
    status: str = Field(default="", max_length=40)
    total: int | None = None
    items_summary: str = Field(default="", max_length=500)
    history: list[dict[str, Any]] = Field(default_factory=list)


def _extract_bearer(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing Authorization: Bearer <token>")
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(status_code=401, detail="Invalid Authorization header")
    return parts[1].strip()


@app.get("/health")
def health():
    s = get_settings()
    return {
        "status": "ok",
        "service": "twiggy-genie-agent",
        "llm_provider": s.llm_provider,
        "llm_model": s.llm_model,
        "mcp_target": f"{s.twiggy_backend_url.rstrip('/')}/mcp",
    }


@app.post("/api/genie/chat")
async def chat(payload: ChatRequest, authorization: str | None = Header(default=None)):
    token = _extract_bearer(authorization)
    return StreamingResponse(
        run_genie_chat_stream(
            token=token,
            user_message=payload.message,
            history=payload.history,
            conversation_id=payload.conversation_id,
        ),
        media_type="text/event-stream",
    )


class SpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1500)
    voice: str | None = Field(default=None, max_length=40)


@app.post("/api/genie/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
):
    """Transcribe user voice audio via OpenAI STT (fallback/upgrade to browser Web Speech API)."""
    _extract_bearer(authorization)
    s = get_settings()
    if s.llm_provider != "openai" or not s.llm_api_key:
        raise HTTPException(
            status_code=501,
            detail="Server speech-to-text requires LLM_PROVIDER=openai and LLM_API_KEY.",
        )
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Empty audio upload.")
    if len(audio_bytes) > 15 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Audio file too large (max 15 MB).")

    filename = file.filename or "speech.webm"
    content_type = file.content_type or "audio/webm"
    url = f"{s.llm_base_url.rstrip('/')}/audio/transcriptions"
    headers = {"Authorization": f"Bearer {s.llm_api_key}"}
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            r = await client.post(
                url,
                headers=headers,
                data={"model": s.stt_model},
                files={"file": (filename, audio_bytes, content_type)},
            )
            if r.status_code >= 400:
                raise HTTPException(status_code=502, detail=f"STT provider error ({r.status_code}): {r.text[:250]}")
            data = r.json()
            text = _strip_fancy_dashes(str(data.get("text") or "").strip())
            return {"text": text, "model": s.stt_model}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"STT request failed: {exc}") from exc


@app.post("/api/genie/speak")
async def speak_text(
    payload: SpeakRequest,
    authorization: str | None = Header(default=None),
):
    """Synthesize spoken Genie replies via OpenAI TTS as MP3 audio."""
    _extract_bearer(authorization)
    s = get_settings()
    if s.llm_provider != "openai" or not s.llm_api_key:
        raise HTTPException(
            status_code=501,
            detail="Server text-to-speech requires LLM_PROVIDER=openai and LLM_API_KEY.",
        )
    cleaned = _strip_fancy_dashes(payload.text).strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="Nothing to speak.")
    voice = (payload.voice or s.tts_voice or "coral").strip()
    url = f"{s.llm_base_url.rstrip('/')}/audio/speech"
    headers = {
        "Authorization": f"Bearer {s.llm_api_key}",
        "Content-Type": "application/json",
    }
    body = {
        "model": s.tts_model,
        "voice": voice,
        "input": cleaned[:1200],
        "response_format": "mp3",
    }
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            r = await client.post(url, headers=headers, json=body)
            if r.status_code >= 400:
                raise HTTPException(status_code=502, detail=f"TTS provider error ({r.status_code}): {r.text[:250]}")
            return Response(content=r.content, media_type="audio/mpeg")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"TTS request failed: {exc}") from exc


@app.post("/api/genie/support")
async def support_chat(payload: SupportRequest, authorization: str | None = Header(default=None)):
    """Basic chat-only placeholder support helper using the same configured Genie LLM (no tools)."""
    _extract_bearer(authorization)
    order_ctx = (
        f"Order {payload.order_id} from {payload.restaurant_name or 'restaurant'} "
        f"(status: {payload.status or 'unknown'}"
        + (f", total: Rs.{payload.total}" if payload.total is not None else "")
        + (f", items: {payload.items_summary}" if payload.items_summary else "")
        + ")"
    )
    messages: list[dict[str, Any]] = [
        {
            "role": "system",
            "content": (
                "You are Twiggy Care, a warm, concise demo customer-support helper (placeholder, chat-only, no real refunds or backend actions). "
                f"Context: {order_ctx}. "
                "Keep replies to 1 to 2 friendly sentences. Be honest that this is a demo support assistant, "
                "offer a helpful placeholder next step (e.g. courier pinged, ticket noted, or refund preview), "
                "and NEVER use em dashes or en dashes."
            ),
        }
    ]
    for m in payload.history[-8:]:
        role = m.get("role")
        content = m.get("content")
        if role in ("user", "assistant") and isinstance(content, str) and content.strip():
            messages.append({"role": role, "content": content.strip()[:600]})
    messages.append({"role": "user", "content": payload.message})
    try:
        resp = await _chat_llm(messages, [])
        reply = _strip_fancy_dashes((resp.get("content") or "").strip())
        if not reply:
            reply = f"Got it! I noted your request for {payload.order_id or 'this order'} in our demo support queue."
        return {"reply": reply, "model": get_settings().llm_model, "demo": True}
    except Exception:
        return {
            "reply": (
                f"Thanks for reaching out about {payload.order_id or 'your order'}! "
                "This is a demo support placeholder, so we've logged a note and marked it for follow-up."
            ),
            "model": "placeholder-fallback",
            "demo": True,
        }
