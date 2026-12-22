from __future__ import annotations

import os
import threading
import time
from collections import defaultdict, deque

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

# (path_prefix, methods_or_None, bucket_name, max_requests, window_seconds)
_BACKEND_RULES: tuple[tuple[str, set[str] | None, str, int, int], ...] = (
    ("/api/auth/login", {"POST"}, "auth_login", 20, 60),
    ("/api/auth/signup", {"POST"}, "auth_signup", 20, 60),
    ("/api/eval/token", {"POST"}, "eval_token", 40, 60),
    ("/oauth/register", {"POST"}, "oauth_register", 30, 60),
    ("/oauth/token", {"POST"}, "oauth_token", 40, 60),
    ("/oauth/authorize", {"POST"}, "oauth_authorize", 30, 60),
    ("/api/approvals/", {"POST"}, "approvals", 30, 60),
    ("/mcp", None, "mcp", 150, 60),
    ("/api/", None, "api_default", 300, 60),
)

_MAX_TRACKED_KEYS = 5000


class SlidingWindowLimiter:
    """Thread-safe in-memory sliding-window rate limiter with bounded memory."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._last_gc = time.monotonic()

    def allow(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int, int]:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            # Periodic cleanup to prevent unbounded memory growth under spoofed-IP floods
            if now - self._last_gc > 60 or len(self._buckets) > _MAX_TRACKED_KEYS:
                stale_keys = [k for k, q in self._buckets.items() if not q or q[-1] < cutoff]
                for k in stale_keys:
                    self._buckets.pop(k, None)
                if len(self._buckets) > _MAX_TRACKED_KEYS:
                    # Evict oldest-activity keys deterministically
                    for k, _ in sorted(
                        self._buckets.items(), key=lambda kv: kv[1][-1] if kv[1] else 0.0
                    )[: len(self._buckets) - _MAX_TRACKED_KEYS]:
                        self._buckets.pop(k, None)
                self._last_gc = now

            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()

            if len(q) >= limit:
                retry_after = max(1, int(window_seconds - (now - q[0])))
                return False, 0, retry_after

            q.append(now)
            remaining = max(0, limit - len(q))
            return True, remaining, 0


_limiter = SlidingWindowLimiter()


def get_client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()[:64] or "unknown"
    xri = request.headers.get("x-real-ip")
    if xri:
        return xri.strip()[:64] or "unknown"
    return (request.client.host if request.client else "unknown")[:64]


def _match_rule(path: str, method: str) -> tuple[str, int, int] | None:
    if method == "OPTIONS" or path in ("/health", "/api/meta"):
        return None
    for prefix, methods, bucket, limit, window in _BACKEND_RULES:
        if path.startswith(prefix) and (methods is None or method in methods):
            return bucket, limit, window
    return None


def _apply_security_headers(headers) -> None:
    headers.setdefault("X-Content-Type-Options", "nosniff")
    headers.setdefault("X-Frame-Options", "DENY")
    headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    headers.setdefault("Permissions-Policy", "camera=(), geolocation=(), payment=(), microphone=(self)")
    if os.getenv("VERCEL") or os.getenv("ENVIRONMENT") == "production":
        headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")


class SecurityAndRateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        if os.getenv("DISABLE_RATE_LIMIT") != "1":
            rule = _match_rule(request.url.path, request.method)
            if rule is not None:
                bucket, limit, window = rule
                client_ip = get_client_ip(request)
                allowed, remaining, retry_after = _limiter.allow(f"{bucket}:{client_ip}", limit, window)
                if not allowed:
                    resp = JSONResponse(
                        status_code=429,
                        content={
                            "error": "RATE_LIMIT_EXCEEDED",
                            "message": f"Too many requests. Please retry in {retry_after} seconds.",
                            "retry_after": retry_after,
                        },
                        headers={
                            "Retry-After": str(retry_after),
                            "X-RateLimit-Limit": str(limit),
                            "X-RateLimit-Remaining": "0",
                        },
                    )
                    _apply_security_headers(resp.headers)
                    return resp

        response = await call_next(request)
        _apply_security_headers(response.headers)
        return response
