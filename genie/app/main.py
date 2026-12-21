from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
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
