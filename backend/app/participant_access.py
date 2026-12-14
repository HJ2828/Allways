"""Resolve a participant only within the verified subject's active grant."""
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, Depends, Path, Request, Response
from pydantic import BaseModel

from .auth import AccessError, Authenticated, Principal
from .db import Conn


@dataclass(frozen=True)
class Participant:
    participant_id: int
    pseudonym: str
    participant_type: str
    source: str
    expires_at: datetime | None


def display_id(pseudonym: str) -> str:
    """V121401 -> V1214-01 for screens (FR-AD-800). Other IDs are shown as stored."""
    if len(pseudonym) >= 7 and pseudonym[0] == "V" and pseudonym[1:].isdigit():
        return f"{pseudonym[:5]}-{pseudonym[5:]}"
    return pseudonym


class ParticipantContext(BaseModel):
    pseudonym: str
    participant_type: Literal["tester", "visitor", "fixture"]
    # simulated stays readable for QA fixtures only; no public API creates it (approved 2026-12-14).
    source: Literal["measured", "demo", "simulated"]
    expires_at: datetime | None
    display_id: str = ""

    def model_post_init(self, _context) -> None:
        if not self.display_id:
            self.display_id = display_id(self.pseudonym)


Pseudonym = Annotated[str, Path(pattern=r"^[PVDS][0-9A-Z]{1,9}$")]

def get_live_principal(principal: Authenticated, conn: Conn) -> Principal:
    try:
        active = conn.execute(
            "SELECT allways_private.session_is_active(%s,%s) AS active",
            (principal.session_id, principal.subject),
        ).fetchone()
    except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedFunction, psycopg.errors.InvalidSchemaName,
            psycopg.errors.InsufficientPrivilege) as error:
        raise AccessError(503, "session_store_unavailable", "인증 세션을 확인할 수 없습니다.") from error
    if not active or not active["active"]:
        raise AccessError(401, "session_inactive", "인증 세션이 종료됐습니다.")
    return principal


LivePrincipal = Annotated[Principal, Depends(get_live_principal)]

ACCESS_SQL = """
    SELECT p.participant_id, p.pseudonym, p.participant_type, p.source, p.expires_at
    FROM public.participants AS p
    JOIN allways_private.participant_access AS a USING (participant_id)
    WHERE p.pseudonym = %s
      AND a.auth_user_id = %s
      AND a.revoked_at IS NULL
      AND (p.expires_at IS NULL OR p.expires_at > clock_timestamp())
      AND (
         (%s AND p.participant_type = 'visitor' AND p.source = 'measured'
             AND a.auth_session_id = %s AND p.expires_at IS NOT NULL
             AND p.consent_at <= clock_timestamp()
             AND NULLIF(btrim(p.consent_version), '') IS NOT NULL)
         OR (NOT %s AND a.auth_session_id IS NULL AND EXISTS (
             SELECT 1 FROM allways_private.approved_operators o
             WHERE o.auth_user_id=a.auth_user_id AND o.revoked_at IS NULL
         ) AND (
             (p.participant_type = 'tester' AND p.source = 'measured')
             OR (p.participant_type = 'fixture' AND p.source IN ('demo', 'simulated'))
         ))
      )
"""


def get_participant(participant_id: Pseudonym, principal: LivePrincipal, conn: Conn, request: Request) -> Participant:
    lock = " FOR SHARE OF p" if request.method == "GET" else " FOR UPDATE OF p"
    try:
        row = conn.execute(
            ACCESS_SQL + lock,
            (participant_id, principal.subject, principal.anonymous, principal.session_id, principal.anonymous),
        ).fetchone()
        if row is not None:
            # Refresh the ownership snapshot after acquiring the participant lock.
            row = conn.execute(
                ACCESS_SQL,
                (participant_id, principal.subject, principal.anonymous, principal.session_id, principal.anonymous),
            ).fetchone()
        if row is not None and row["expires_at"] is not None:
            # Recheck after acquiring the row locks, since waiting may cross the expiry boundary.
            active = conn.execute(
                "SELECT %s > clock_timestamp() AS active", (row["expires_at"],)
            ).fetchone()
            if not active["active"]:
                row = None
    except (psycopg.errors.UndefinedTable, psycopg.errors.InvalidSchemaName,
            psycopg.errors.InsufficientPrivilege, psycopg.OperationalError) as error:
        raise AccessError(503, "participant_store_unavailable", "참가자 권한을 확인할 수 없습니다.") from error
    if row is None:
        raise AccessError(404, "participant_not_found", "참가자를 찾을 수 없습니다.")
    return Participant(**row)


AuthorizedParticipant = Annotated[Participant, Depends(get_participant)]
router = APIRouter()


@router.get("/api/participants/{participant_id}/context")
def participant_context(participant: AuthorizedParticipant, response: Response) -> ParticipantContext:
    response.headers["Cache-Control"] = "no-store"
    return ParticipantContext(
        pseudonym=participant.pseudonym,
        participant_type=participant.participant_type,
        source=participant.source,
        expires_at=participant.expires_at,
    )


def block_legacy_contract(participant: AuthorizedParticipant) -> str:
    # Phase 2 must never send an authorized request down a v3 read/write path.
    raise AccessError(503, "contract_pending", "이 기능은 v5.2 전환 중입니다.")
