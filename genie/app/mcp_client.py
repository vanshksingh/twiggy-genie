from __future__ import annotations

import json
from typing import Any

import httpx

from app.config import get_settings


def _mcp_url() -> str:
    return f"{get_settings().twiggy_backend_url.rstrip('/')}/mcp"


async def mcp_rpc(token: str, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(
            _mcp_url(),
            json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/json, text/event-stream",
                "Content-Type": "application/json",
            },
        )
        r.raise_for_status()
        return r.json()


async def list_mcp_tools(token: str) -> list[dict[str, Any]]:
    rpc = await mcp_rpc(token, "tools/list")
    return rpc.get("result", {}).get("tools", [])


async def call_mcp_tool(token: str, name: str, args: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    rpc = await mcp_rpc(token, "tools/call", {"name": name, "arguments": args})
    if "error" in rpc:
        return {"ok": False, "error": "MCP_RPC_ERROR", "details": rpc["error"]}, True
    res = rpc.get("result", {})
    is_error = bool(res.get("isError", False))
    content = res.get("content") or []
    raw_text = content[0].get("text", "{}") if content else "{}"
    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError:
        parsed = {"ok": not is_error, "raw": raw_text}
    return parsed, is_error


async def fetch_user_profile(token: str) -> dict[str, Any] | None:
    url = f"{get_settings().twiggy_backend_url.rstrip('/')}/api/auth/me"
    async with httpx.AsyncClient(timeout=10.0) as client:
        r = await client.get(url, headers={"Authorization": f"Bearer {token}"})
        if r.status_code != 200:
            return None
        return r.json()


async def fetch_user_preferences(token: str) -> dict[str, Any] | None:
    url = f"{get_settings().twiggy_backend_url.rstrip('/')}/api/preferences/summary"
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(url, headers={"Authorization": f"Bearer {token}"})
            if r.status_code != 200:
                return None
            return r.json()
    except Exception:
        return None
