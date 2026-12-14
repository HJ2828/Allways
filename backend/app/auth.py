"""Verify Supabase access tokens at the Auth trust boundary."""
import base64
import json
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

import httpx
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings


class AccessError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status = status
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Principal:
    subject: UUID
    session_id: UUID
    anonymous: bool
    created_at: datetime | None = None
    # Supabase Auth user.last_sign_in_at, read from the verified /user response (not a client claim).
    last_sign_in_at: datetime | None = None


def unauthorized() -> AccessError:
    return AccessError(401, "authentication_required", "유효한 로그인이 필요합니다.")


def unavailable() -> AccessError:
    return AccessError(503, "authentication_unavailable", "인증 서비스를 사용할 수 없습니다.")


def auth_issuer() -> str:
    try:
        url = urlsplit(settings.supabase_url)
        if (
            url.scheme != "https"
            or not url.hostname
            or not url.hostname.endswith(".supabase.co")
            or url.netloc != url.hostname
            or url.path not in ("", "/")
            or url.query
            or url.fragment
            or not settings.supabase_publishable_key.startswith("sb_publishable_")
        ):
            raise unavailable()
    except ValueError as error:
        raise unavailable() from error
    return f"https://{url.hostname}/auth/v1"


def access_claims(token: str, issuer: str) -> Principal:
    # These claims are untrusted until the configured Auth service accepts the exact token.
    try:
        _, payload, _ = token.split(".")
        raw = base64.b64decode(payload + "=" * (-len(payload) % 4), altchars=b"-_", validate=True)
        claims = json.loads(raw)
        if not isinstance(claims, dict):
            raise unauthorized()
        expires_at = claims.get("exp")
        not_before = claims.get("nbf", 0)
        now = time.time()
        if (
            claims.get("iss") != issuer
            or claims.get("aud") not in ("authenticated", ["authenticated"])
            or claims.get("role") != "authenticated"
            or type(expires_at) is not int
            or expires_at <= now
            or type(not_before) is not int
            or not_before > now
            or type(claims.get("is_anonymous")) is not bool
        ):
            raise unauthorized()
        return Principal(UUID(claims["sub"]), UUID(claims["session_id"]), claims["is_anonymous"])
    except (ValueError, TypeError, AttributeError, KeyError, RecursionError) as error:
        raise unauthorized() from error


def verify_access_token(token: str) -> Principal:
    issuer = auth_issuer()
    if len(token) > 8192:
        raise unauthorized()
    principal = access_claims(token, issuer)
    try:
        response = httpx.get(
            f"{issuer}/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": settings.supabase_publishable_key,
            },
            timeout=3.0,
            follow_redirects=False,
            trust_env=False,
        )
    except (httpx.RequestError, httpx.InvalidURL) as error:
        raise unavailable() from error
    if response.status_code in (401, 403):
        raise unauthorized()
    if response.status_code != 200:
        raise unavailable()
    try:
        verified_user = response.json()
        if not isinstance(verified_user, dict):
            raise ValueError()
        verified_id = UUID(verified_user["id"])
        verified_anonymous = verified_user["is_anonymous"]
        created_at = verified_user.get("created_at")
        created_at = datetime.fromisoformat(created_at.replace("Z", "+00:00")) if created_at is not None else None
        if created_at is not None and created_at.utcoffset() is None:
            raise ValueError()
        if type(verified_anonymous) is not bool:
            raise ValueError()
        last_sign_in = verified_user.get("last_sign_in_at")
        last_sign_in = datetime.fromisoformat(last_sign_in.replace("Z", "+00:00")) if last_sign_in is not None else None
        if last_sign_in is not None and last_sign_in.utcoffset() is None:
            raise ValueError()
    except (ValueError, TypeError, AttributeError, KeyError, RecursionError) as error:
        raise unavailable() from error
    if verified_id != principal.subject or verified_anonymous is not principal.anonymous:
        raise unauthorized()
    access_claims(token, issuer)
    return Principal(principal.subject, principal.session_id, principal.anonymous, created_at, last_sign_in)


bearer = HTTPBearer(auto_error=False)


def get_principal(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Principal:
    if credentials is None:
        raise unauthorized()
    return verify_access_token(credentials.credentials)


Authenticated = Annotated[Principal, Depends(get_principal)]
