"""Register an isolated, expiring run for an approved replay asset."""
from datetime import timedelta
from secrets import token_hex
from typing import Literal
from uuid import UUID

from fastapi import Response
from pydantic import Field

from .auth import AccessError
from .config import settings
from .db import Conn
from .intake import Input, Utc
from .participant_access import LivePrincipal, router


class RunRequest(Input):
    client_run_id: UUID
    demo_asset_id: str = Field(min_length=1, max_length=100)
    dashboard_version: str = Field(min_length=1, max_length=20)


class RunContext(Input):
    pseudonym: str
    client_session_id: UUID
    data_source: Literal["demo"] = "demo"
    started_at: Utc
    expires_at: Utc


@router.post("/api/demo-runs", status_code=201, responses={200: {"model": RunContext}})
def register_run(body: RunRequest, principal: LivePrincipal, conn: Conn, response: Response) -> RunContext:
    response.headers["Cache-Control"] = "no-store"
    if principal.anonymous or not conn.execute(
        """SELECT 1 FROM allways_private.approved_operators WHERE auth_user_id=%s AND revoked_at IS NULL""",
        (principal.subject,),
    ).fetchone():
        raise AccessError(403, "operator_not_approved", "An approved operator is required.")
    if body.demo_asset_id not in settings.demo_asset_ids:
        raise AccessError(422, "demo_asset_unavailable", "The replay asset is unavailable.")
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 54))", (str(body.client_run_id),))
    row = conn.execute(
        """SELECT p.pseudonym,p.expires_at,s.client_session_id,s.started_at,s.demo_asset_id,
                  s.dashboard_version,a.auth_user_id,a.revoked_at
           FROM public.sessions s JOIN public.participants p USING(participant_id)
           JOIN allways_private.participant_access a USING(participant_id)
           WHERE s.client_session_id=%s AND s.source='demo' AND p.source='demo'""",
        (body.client_run_id,),
    ).fetchone()
    if row:
        if (row["auth_user_id"] != principal.subject or row["revoked_at"] is not None
                or row["demo_asset_id"] != body.demo_asset_id or row["dashboard_version"] != body.dashboard_version):
            raise AccessError(409, "demo_run_conflict", "The replay identifier is already in use.")
        response.status_code = 200
        return RunContext(**{key: row[key] for key in ("pseudonym","expires_at","client_session_id","started_at")})

    now = conn.execute("SELECT clock_timestamp() AS now").fetchone()["now"]
    expires = now + timedelta(hours=168)
    pseudonym = "D" + token_hex(5).upper()[:9]
    participant_id = conn.execute(
        """INSERT INTO public.participants(pseudonym,participant_type,source,created_at,expires_at)
           VALUES (%s,'fixture','demo',%s,%s) RETURNING participant_id""",
        (pseudonym,now,expires),
    ).fetchone()["participant_id"]
    session = conn.execute(
        """INSERT INTO public.sessions(participant_id,source,device_type,measurement_context,client_session_id,
                 demo_asset_id,dashboard_version,started_at)
           VALUES (%s,'demo','insole','daily_walk',%s,%s,%s,%s)
           ON CONFLICT(client_session_id) DO NOTHING RETURNING session_id""",
        (participant_id,body.client_run_id,body.demo_asset_id,body.dashboard_version,now),
    ).fetchone()
    if not session:
        raise AccessError(409, "demo_run_conflict", "The replay identifier is already in use.")
    conn.execute(
        "INSERT INTO allways_private.participant_access(participant_id,auth_user_id) VALUES (%s,%s)",
        (participant_id,principal.subject),
    )
    return RunContext(pseudonym=pseudonym, client_session_id=body.client_run_id, started_at=now, expires_at=expires)
