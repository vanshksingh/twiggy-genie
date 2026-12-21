from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import AuthToken, User, ensure_utc, utcnow

_PBKDF2_ITERATIONS = 100_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iterations_str, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iterations_str))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except ValueError:
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def issue_auth_token(db: Session, user: User) -> str:
    raw_token = f"twg_{secrets.token_urlsafe(32)}"
    ttl_hours = get_settings().auth_token_ttl_hours
    record = AuthToken(
        token_hash=hash_token(raw_token),
        user_id=user.id,
        expires_at=utcnow() + timedelta(hours=ttl_hours),
    )
    db.add(record)
    db.commit()
    return raw_token


def resolve_user_from_token(db: Session, token: str | None) -> User | None:
    if not token:
        return None
    token_hash = hash_token(token.strip())
    record = db.get(AuthToken, token_hash)
    if not record:
        return None
    expires_at = ensure_utc(record.expires_at)
    if expires_at is None or expires_at <= datetime.now(timezone.utc):
        return None
    return db.get(User, record.user_id)


def extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1].strip() or None


def get_current_user(
    authorization: str | None = Header(default=None),
    twiggy_session: str | None = Cookie(default=None),
    db: Session = Depends(get_db),
) -> User:
    token = extract_bearer_token(authorization) or twiggy_session
    user = resolve_user_from_token(db, token)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing authentication credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user
