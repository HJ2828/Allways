"""Participant-owned outing state and returning-home suggestion mock."""
from typing import Literal
from uuid import UUID, uuid4

from fastapi import Response
from psycopg.types.json import Jsonb
from pydantic import model_validator

from .auth import AccessError
from .db import Conn
from .intake import Input, Utc
from .participant_access import AuthorizedParticipant, router

PATH = "/api/participants/{participant_id}/outings"
Decision = Literal["approved", "later", "opt_out"]


class StartOuting(Input):
    client_outing_id: UUID
    started_at: Utc


class OutingPatch(Input):
    heading_home_at: Utc | None = None
    arrived_at: Utc | None = None
    suggestion_response: Decision | None = None
    responded_at: Utc | None = None

    @model_validator(mode="after")
    def check_transition(self):
        if not (self.heading_home_at or self.arrived_at or self.suggestion_response):
            raise ValueError("A transition is required")
        if bool(self.suggestion_response) != bool(self.responded_at):
            raise ValueError("A response and its time are required together")
        return self


class Outing(OutingPatch):
    id: UUID
    started_at: Utc
    state: Literal["out", "heading_home", "arrived"]
    steps: int | None
    walk_ms: int | None
    suggestion_shown_at: Utc | None
    suggestion_reason: str | None

    @model_validator(mode="after")
    def check_transition(self):
        return self


class Saved(Input):
    id: UUID
    duplicate: bool


def get_outing(conn, participant, key):
    row = conn.execute(
        "SELECT * FROM public.outings WHERE participant_id=%s AND client_outing_id=%s",
        (participant.participant_id, key),
    ).fetchone()
    if row is None:
        raise AccessError(404, "outing_unavailable", "The outing is unavailable.")
    return row


def dto(row):
    return Outing(id=row["client_outing_id"], started_at=row["started_at"],
                  state="arrived" if row["arrived_at"] else "heading_home" if row["heading_home_at"] else "out",
                  steps=row["step_count"], walk_ms=row["walk_ms"],
                  **{key:row[key] for key in ("heading_home_at","arrived_at","suggestion_shown_at",
                                             "suggestion_reason","suggestion_response","responded_at")})


@router.post(PATH, status_code=201, responses={200: {"model": Saved}})
def start_outing(body: StartOuting, participant: AuthorizedParticipant, conn: Conn, response: Response) -> Saved:
    response.headers["Cache-Control"] = "no-store"
    if body.started_at > conn.execute("SELECT statement_timestamp() AS now").fetchone()["now"]:
        raise AccessError(422, "invalid_outing_time", "The outing starts in the future.")
    row = conn.execute(
        """INSERT INTO public.outings(participant_id,client_outing_id,started_at)
           VALUES (%s,%s,%s) ON CONFLICT(client_outing_id) DO NOTHING RETURNING client_outing_id""",
        (participant.participant_id,body.client_outing_id,body.started_at),
    ).fetchone()
    if row:
        return Saved(id=body.client_outing_id,duplicate=False)
    existing = conn.execute(
        "SELECT started_at FROM public.outings WHERE participant_id=%s AND client_outing_id=%s",
        (participant.participant_id,body.client_outing_id),
    ).fetchone()
    if not existing or existing["started_at"] != body.started_at:
        raise AccessError(409, "outing_conflict", "The outing identifier is already in use.")
    response.status_code = 200
    return Saved(id=body.client_outing_id,duplicate=True)


@router.get(PATH + "/{client_outing_id}")
def read_outing(client_outing_id: UUID, participant: AuthorizedParticipant, conn: Conn, response: Response) -> Outing:
    response.headers["Cache-Control"] = "no-store"
    return dto(get_outing(conn,participant,client_outing_id))


def suggestion_reason(conn, participant, at):
    if participant.participant_type == "visitor":
        return None
    row = conn.execute(
        """WITH day AS (SELECT (%s::timestamptz AT TIME ZONE 'Asia/Seoul')::date AS d),
           metrics AS (
             SELECT local_date,steps_left+steps_right AS n FROM public.daily_metrics,day
             WHERE participant_id=%s AND source=%s AND local_date BETWEEN d-3 AND d
           )
           SELECT (SELECT n FROM metrics,day WHERE local_date=d) AS today,
             (SELECT avg(n) FROM metrics,day WHERE local_date<d HAVING count(*)=3 AND avg(n)>0) AS usual,
             EXISTS (SELECT FROM public.change_notices n JOIN public.sessions s USING(session_id),day
                WHERE n.participant_id=%s AND s.participant_id=n.participant_id AND s.source=%s
                  AND s.measurement_context='daily_walk' AND n.shown_at<=%s
                  AND (n.shown_at AT TIME ZONE 'Asia/Seoul')::date=d) AS has_notice""",
        (at,participant.participant_id,participant.source,participant.participant_id,participant.source,at),
    ).fetchone()
    if row["has_notice"]:
        return "change_notice"
    if row["usual"] is not None and row["today"] is not None and row["today"]*10 >= row["usual"]*13:
        return "steps_above_usual"
    return None


def record_event(conn, participant, key, kind, at, detail):
    conn.execute(
        """INSERT INTO public.events(client_event_id,participant_id,event_type,occurred_at,detail)
           VALUES (%s,%s,%s,%s,%s)""",
        (uuid4(),participant.participant_id,kind,at,Jsonb({"client_outing_id":str(key), **detail})),
    )


@router.patch(PATH + "/{client_outing_id}")
def patch_outing(client_outing_id: UUID, body: OutingPatch, participant: AuthorizedParticipant,
                 conn: Conn, response: Response) -> Outing:
    response.headers["Cache-Control"] = "no-store"
    stored = get_outing(conn,participant,client_outing_id)
    row = stored.copy()
    now = conn.execute("SELECT statement_timestamp() AS now").fetchone()["now"]
    for key in ("heading_home_at","arrived_at","responded_at"):
        value = getattr(body,key)
        if value is not None and not row["started_at"] <= value <= now:
            raise AccessError(422, "invalid_outing_time", "The outing timestamps are out of order.")
    for key in ("heading_home_at","arrived_at"):
        value = getattr(body,key)
        if value is not None and row[key] not in (None,value):
            raise AccessError(409, "outing_transition_conflict", "The outing transition already occurred.")
        row[key] = value or row[key]
    if row["arrived_at"] and (not row["heading_home_at"] or row["arrived_at"] < row["heading_home_at"]):
        raise AccessError(409, "outing_transition_conflict", "Heading home is required before arrival.")
    if row["heading_home_at"] and not stored["heading_home_at"] and not row["arrived_at"]:
        reason = suggestion_reason(conn,participant,row["heading_home_at"])
        if reason:
            row["suggestion_reason"],row["suggestion_shown_at"] = reason,now
            record_event(conn,participant,client_outing_id,"suggestion_shown",now,{"reason":reason})
    if body.suggestion_response and (body.suggestion_response,body.responded_at) != (
        stored["suggestion_response"],stored["responded_at"],
    ):
        if (not stored["suggestion_shown_at"] or body.responded_at < stored["suggestion_shown_at"]
                or stored["suggestion_response"] in ("approved","opt_out")
                or (stored["responded_at"] and body.responded_at <= stored["responded_at"])
                or (row["arrived_at"] and body.responded_at > row["arrived_at"])):
            raise AccessError(409, "outing_suggestion_unavailable", "The outing suggestion cannot be answered.")
        row["suggestion_response"],row["responded_at"] = body.suggestion_response,body.responded_at
        record_event(conn,participant,client_outing_id,"suggestion_response",body.responded_at,
                     {"response":body.suggestion_response})
    if row["arrived_at"] and not stored["arrived_at"]:
        totals = conn.execute(
            """WITH by_side AS (
                 SELECT w.side,sum(w.stride_ms) AS ms,count(*) AS n
                 FROM public.steps w JOIN public.sessions s USING(session_id)
                 WHERE s.participant_id=%s AND s.source=%s AND s.measurement_context='daily_walk'
                   AND w.is_valid AND w.contact_at BETWEEN %s AND %s GROUP BY w.side
               ) SELECT coalesce(sum(n),0)::integer AS step_count,
                    round(avg(ms))::bigint AS walk_ms FROM by_side""",
            (participant.participant_id,participant.source,row["started_at"],row["arrived_at"]),
        ).fetchone()
        row.update(totals)
    if row != stored:
        conn.execute(
            """UPDATE public.outings SET heading_home_at=%(heading_home_at)s,arrived_at=%(arrived_at)s,
                 step_count=%(step_count)s,walk_ms=%(walk_ms)s,suggestion_reason=%(suggestion_reason)s,
                 suggestion_shown_at=%(suggestion_shown_at)s,suggestion_response=%(suggestion_response)s,
                 responded_at=%(responded_at)s WHERE outing_id=%(outing_id)s AND participant_id=%(participant_id)s""",row,
        )
    return dto(row)
