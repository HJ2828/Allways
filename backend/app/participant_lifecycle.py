"""v5.3 participant registration and confirmed deletion."""
from datetime import timedelta
from hashlib import sha256
from uuid import UUID

import psycopg
from fastapi import Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from .auth import AccessError
from .config import settings
from .db import Conn
from .participant_access import AuthorizedParticipant, LivePrincipal, ParticipantContext, router


class Registration(BaseModel):
    model_config = ConfigDict(extra="forbid")
    registration_id: UUID
    consent_accepted: StrictBool = False
    consent_version: str | None = Field(None, max_length=30)


def next_pseudonym(conn, prefix, now):
    """FR-AD-800 (approved 2026-12-14): tester P01, P02 ...; visitor V+MMDD+NN stored as V121401.

    The visitor form is shown as V1214-01 (display_id). The DB pattern ^V[0-9A-Z]+$ has no hyphen.
    """
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 55))", ("allways:pseudonym:" + prefix,))
    if prefix == "P":
        stem, width = "P", 2
    else:
        local = conn.execute("SELECT (%s AT TIME ZONE 'Asia/Seoul')::date AS day", (now,)).fetchone()["day"]
        stem, width = "V" + local.strftime("%m%d"), 2
    used = conn.execute(
        "SELECT pseudonym FROM public.participants WHERE pseudonym ~ %s",
        ("^" + stem + "[0-9]{2,3}$",),
    ).fetchall()
    numbers = [int(row["pseudonym"][len(stem):]) for row in used]
    issued = max(numbers, default=0)
    if prefix == "V":
        # A deleted visitor's row is gone, but its admission record stays for 168 hours.
        # Counting today's admissions keeps a deleted visitor's number from being reissued,
        # so raw CSV names ({가명ID}_{date}_raw.csv) never collide between two people.
        today = conn.execute(
            """SELECT count(*) AS n FROM allways_private.visitor_admissions
               WHERE ((retain_until - interval '168 hours') AT TIME ZONE 'Asia/Seoul')::date = %s""",
            (local,),
        ).fetchone()["n"]
        issued = max(issued, today)
    number = issued + 1
    if number > 999:
        raise AccessError(503, "registration_unavailable", "오늘 등록할 수 있는 인원을 넘었습니다.")
    return stem + str(number).zfill(width)


def insert_participant(conn, prefix, kind, now, consent_version):
    expires = now + timedelta(hours=168) if kind == "visitor" else None
    pseudonym = next_pseudonym(conn, prefix, now)
    row = conn.execute(
        """INSERT INTO public.participants
           (pseudonym, participant_type, source, consent_at, consent_version, created_at, expires_at)
           VALUES (%s,%s,'measured',%s,%s,%s,%s)
           ON CONFLICT (pseudonym) DO NOTHING
           RETURNING participant_id,pseudonym,participant_type,source,expires_at""",
        (pseudonym, kind, now if consent_version else None, consent_version, now, expires),
    ).fetchone()
    if row:
        return row
    raise AccessError(503, "registration_unavailable", "참가자를 등록할 수 없습니다.")


def require_fresh_visitor(created_at, now):
    if (
        created_at is None
        or created_at.utcoffset() is None
        or not timedelta(0) <= now - created_at < timedelta(minutes=15)
    ):
        raise AccessError(403, "fresh_session_required", "새 체험 인증 세션이 필요합니다.")


def register_visitor(conn, principal, body):
    if not settings.consent_version:
        raise AccessError(503, "consent_unavailable", "동의 문서를 확인할 수 없습니다.")
    if not body.consent_accepted or body.consent_version != settings.consent_version:
        raise AccessError(422, "consent_required", "현재 동의 문서를 확인하고 동의해 주세요.")

    subject_digest = sha256(principal.subject.bytes).digest()
    session_digest = sha256(principal.session_id.bytes).digest()
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 53))", (str(principal.subject),))
    now = conn.execute("SELECT clock_timestamp() AS now").fetchone()["now"]
    previous = conn.execute(
        """SELECT v.registration_id,v.session_digest,p.pseudonym,p.participant_type,p.source,p.expires_at,
                  p.consent_version,a.revoked_at,a.auth_user_id,a.auth_session_id
           FROM allways_private.visitor_admissions v
           LEFT JOIN public.participants p USING (participant_id)
           LEFT JOIN allways_private.participant_access a USING (participant_id)
           WHERE v.subject_digest=%s""",
        (subject_digest,),
    ).fetchone()
    if previous:
        if (
            previous["session_digest"] == session_digest
            and previous["registration_id"] == body.registration_id
            and previous["pseudonym"] is not None
            and previous["expires_at"] > now
            and previous["consent_version"] == body.consent_version
            and previous["revoked_at"] is None
            and previous["auth_user_id"] == principal.subject
            and previous["auth_session_id"] == principal.session_id
        ):
            return previous, False
        raise AccessError(409, "registration_conflict", "새 체험 인증 세션으로 다시 등록해 주세요.")
    require_fresh_visitor(principal.created_at, now)

    person = insert_participant(conn, "V", "visitor", now, body.consent_version)
    conn.execute(
        """INSERT INTO allways_private.participant_access(participant_id,auth_user_id,auth_session_id)
           VALUES (%s,%s,%s)""",
        (person["participant_id"], principal.subject, principal.session_id),
    )
    conn.execute(
        """INSERT INTO allways_private.visitor_admissions
           (subject_digest,session_digest,registration_id,participant_id,retain_until)
           VALUES (%s,%s,%s,%s,%s)""",
        (subject_digest, session_digest, body.registration_id, person["participant_id"], person["expires_at"]),
    )
    return person, True


def register_operator(conn, principal, body):
    if body.consent_accepted or body.consent_version is not None:
        raise AccessError(422, "unexpected_consent", "시연자 등록에 체험자 동의 값을 보낼 수 없습니다.")
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 53))", (str(principal.subject),))
    approved = conn.execute(
        """SELECT 1 FROM allways_private.approved_operators
           WHERE auth_user_id=%s AND revoked_at IS NULL""",
        (principal.subject,),
    ).fetchone()
    if approved is None:
        raise AccessError(403, "operator_not_approved", "승인된 시연자 계정이 필요합니다.")
    existing = conn.execute(
        """SELECT p.pseudonym,p.participant_type,p.source,p.expires_at,a.revoked_at
           FROM allways_private.participant_access a JOIN public.participants p USING(participant_id)
           WHERE a.auth_user_id=%s AND p.participant_type='tester'""",
        (principal.subject,),
    ).fetchone()
    if existing:
        if existing["revoked_at"] is not None:
            raise AccessError(403, "operator_not_approved", "참가자 권한이 철회됐습니다.")
        return existing, False
    now = conn.execute("SELECT clock_timestamp() AS now").fetchone()["now"]
    person = insert_participant(conn, "P", "tester", now, None)
    conn.execute(
        "INSERT INTO allways_private.participant_access(participant_id,auth_user_id) VALUES (%s,%s)",
        (person["participant_id"], principal.subject),
    )
    return person, True


@router.post("/api/participants", status_code=201)
def register_participant(
    body: Registration, principal: LivePrincipal, conn: Conn, response: Response,
) -> ParticipantContext:
    try:
        register = register_visitor if principal.anonymous else register_operator
        row, created = register(conn, principal, body)
    except (psycopg.errors.UndefinedTable, psycopg.errors.InvalidSchemaName,
            psycopg.errors.InsufficientPrivilege) as error:
        raise AccessError(503, "participant_store_unavailable", "참가자 등록을 사용할 수 없습니다.") from error
    except psycopg.errors.UniqueViolation as error:
        raise AccessError(409, "registration_conflict", "등록 요청이 기존 기록과 충돌합니다.") from error
    response.headers["Cache-Control"] = "no-store"
    response.status_code = 201 if created else 200
    return ParticipantContext.model_validate(row)

# API-06 deletion lives in record_deletion.py (two-step confirmation, approved 2026-12-14).
