"""FR-AD-801 내 기록 지우기 (API-06, approved 2026-12-14).

Two steps, so a bare confirmed=true can never delete records:

1. POST .../records/deletion-challenge
   - tester (P) and demo fixture (D): the caller must have signed in with a password within
     REAUTH_WINDOW. The time comes from the verified Supabase /user response.
   - visitor (V, anonymous): an approved operator confirms face to face by sending their own
     freshly signed-in token in X-Operator-Authorization.
   The server returns a one-time challenge bound to participant, auth session and action.
2. DELETE .../records with {"confirmed": true, "challenge": "..."}
   The challenge is verified, used once, and the participant is removed through
   allways_private.delete_participant_records (v5.4). Cascades remove every child row.

The browser stops that participant's upload queue before step 2; the server rejects later
uploads because the participant no longer exists (404). Downloaded CSV files are outside
the server's reach and the response says so.
"""
import base64
import hashlib
import hmac
import json
import threading
import time
from datetime import timedelta
from secrets import token_urlsafe
from typing import Annotated

import psycopg
from fastapi import Header, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import auth
from .auth import AccessError
from .config import settings
from .db import Conn
from .participant_access import AuthorizedParticipant, LivePrincipal, router

PATH = "/api/participants/{participant_id}/records"
REAUTH_WINDOW = timedelta(minutes=5)
CHALLENGE_SECONDS = 120
ACTION = "delete_records"

_used: dict[str, float] = {}
_used_lock = threading.Lock()


class ChallengeOut(BaseModel):
    challenge: str
    expires_in_sec: int


class DeletionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmed: StrictBool
    challenge: str = Field(min_length=1, max_length=2048)


class Deleted(BaseModel):
    deleted: bool
    downloaded_csv_note: str = "이미 내려받은 원시값 CSV는 서버가 지울 수 없습니다. 기기에서 직접 지워 주세요."


def secret() -> bytes:
    key = settings.deletion_challenge_secret.encode()
    if len(key) < 32:
        raise AccessError(503, "deletion_unavailable", "기록 삭제 확인을 사용할 수 없습니다.")
    return key


def require_recent_sign_in(principal, now) -> None:
    signed_in = principal.last_sign_in_at
    if principal.anonymous or signed_in is None or not timedelta(0) <= now - signed_in <= REAUTH_WINDOW:
        raise AccessError(403, "reauthentication_required", "비밀번호로 다시 로그인한 뒤 지워 주세요.")


def require_operator(conn, token: str | None, now):
    if not token or not token.startswith("Bearer "):
        raise AccessError(403, "operator_confirmation_required", "시연자 확인이 필요합니다.")
    operator = auth.verify_access_token(token.removeprefix("Bearer ").strip())
    active = conn.execute(
        """SELECT allways_private.session_is_active(%s,%s) AS active,
                  EXISTS(SELECT 1 FROM allways_private.approved_operators
                          WHERE auth_user_id=%s AND revoked_at IS NULL) AS approved""",
        (operator.session_id, operator.subject, operator.subject),
    ).fetchone()
    if operator.anonymous or not active["active"] or not active["approved"]:
        raise AccessError(403, "operator_confirmation_required", "승인된 시연자의 확인이 필요합니다.")
    require_recent_sign_in(operator, now)


def sign(payload: dict) -> str:
    message = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(message + hmac.digest(secret(), message, "sha256")).decode()


def verify(challenge: str) -> dict:
    key = secret()
    try:
        raw = base64.b64decode(challenge, altchars=b"-_", validate=True)
        message, signature = raw[:-32], raw[-32:]
        if not hmac.compare_digest(signature, hmac.digest(key, message, "sha256")):
            raise ValueError
        return json.loads(message)
    except (ValueError, UnicodeError):
        raise AccessError(422, "invalid_challenge", "삭제 확인 값이 올바르지 않습니다.") from None


def use_once(nonce: str, expires: float) -> None:
    now = time.time()
    with _used_lock:
        for key in [k for k, until in _used.items() if until < now]:
            del _used[key]
        if nonce in _used:
            raise AccessError(409, "challenge_used", "이미 사용한 삭제 확인 값입니다.")
        _used[nonce] = expires


@router.post(PATH + "/deletion-challenge")
def issue_challenge(
    participant: AuthorizedParticipant,
    principal: LivePrincipal,
    conn: Conn,
    response: Response,
    x_operator_authorization: Annotated[str | None, Header()] = None,
) -> ChallengeOut:
    response.headers["Cache-Control"] = "no-store"
    secret()
    now = conn.execute("SELECT clock_timestamp() AS now").fetchone()["now"]
    if participant.participant_type == "visitor":
        require_operator(conn, x_operator_authorization, now)
    else:
        require_recent_sign_in(principal, now)
    payload = {
        "a": ACTION, "p": participant.pseudonym, "pid": participant.participant_id,
        "sub": str(principal.subject), "sid": str(principal.session_id),
        "exp": int(now.timestamp()) + CHALLENGE_SECONDS, "n": token_urlsafe(16),
    }
    return ChallengeOut(challenge=sign(payload), expires_in_sec=CHALLENGE_SECONDS)


@router.delete(PATH)
def delete_records(
    body: DeletionRequest, participant: AuthorizedParticipant, principal: LivePrincipal, conn: Conn,
    response: Response,
) -> Deleted:
    response.headers["Cache-Control"] = "no-store"
    if not body.confirmed:
        raise AccessError(422, "confirmation_required", "기록 삭제를 확인해 주세요.")
    claim = verify(body.challenge)
    if (claim.get("a") != ACTION or claim.get("p") != participant.pseudonym
            or claim.get("pid") != participant.participant_id
            or claim.get("sub") != str(principal.subject) or claim.get("sid") != str(principal.session_id)):
        raise AccessError(403, "challenge_mismatch", "이 기록을 지울 수 있는 확인 값이 아닙니다.")
    if claim.get("exp", 0) < time.time():
        raise AccessError(409, "challenge_expired", "확인 시간이 지났습니다. 다시 시도해 주세요.")
    use_once(hashlib.sha256(claim["n"].encode()).hexdigest(), claim["exp"])
    try:
        row = conn.execute(
            "SELECT allways_private.delete_participant_records(%s,%s) AS deleted",
            (participant.participant_id, principal.subject),
        ).fetchone()
    except (psycopg.errors.UndefinedFunction, psycopg.errors.InsufficientPrivilege) as error:
        raise AccessError(503, "deletion_unavailable", "기록 삭제 기능이 아직 DB에 설치되지 않았습니다.") from error
    if not row or not row["deleted"]:
        raise AccessError(404, "participant_not_found", "참가자를 찾을 수 없습니다.")
    return Deleted(deleted=True)
