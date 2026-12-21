from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agent import run_genie_chat_stream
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
