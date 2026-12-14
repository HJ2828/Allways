"""Participant-owned sharing and daily exports."""
import csv
from datetime import date, datetime, timedelta
from io import StringIO
from typing import Annotated
from uuid import uuid4

from fastapi import Query, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, StrictBool

from .auth import AccessError
from .db import Conn
from .hourly_walk import analysis_day
from .participant_access import AuthorizedParticipant, router

PREFIX = "/api/participants/{participant_id}"
NO_STORE = {"Cache-Control": "no-store"}


class ShareSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    share_steps: StrictBool = False
    share_walk_days: StrictBool = False
    share_different_days: StrictBool = False


class ShareUpdate(ShareSettings):
    share_steps: StrictBool
    share_walk_days: StrictBool
    share_different_days: StrictBool


class FamilyWeek(BaseModel):
    date_from: date
    date_to: date
    weekly_steps: int | None = None
    walk_days: int | None = None
    walked_by_day: list[bool] | None = None
    different_days: int | None = None


OnDate = Annotated[date | None, Query(alias="date")]


def sharing_scope(participant):
    if participant.participant_type == "visitor":
        raise AccessError(403, "sharing_unavailable", "Sharing is unavailable for this participant.")


def current_sharing(conn, participant):
    row = conn.execute(
        """SELECT share_steps, share_walk_days, share_change_notice AS share_different_days
           FROM public.share_settings WHERE participant_id=%s""",
        (participant.participant_id,),
    ).fetchone()
    return ShareSettings.model_validate(row) if row else ShareSettings()


@router.get(PREFIX + "/share-settings")
def get_share_settings(participant: AuthorizedParticipant, conn: Conn, response: Response) -> ShareSettings:
    sharing_scope(participant)
    response.headers.update(NO_STORE)
    return current_sharing(conn, participant)


@router.put(PREFIX + "/share-settings")
def put_share_settings(body: ShareUpdate, participant: AuthorizedParticipant, conn: Conn, response: Response) -> ShareSettings:
    sharing_scope(participant)
    response.headers.update(NO_STORE)
    if body.model_dump() == current_sharing(conn, participant).model_dump():
        return body
    conn.execute(
        """INSERT INTO public.share_settings(participant_id,share_steps,share_walk_days,share_change_notice)
           VALUES (%s,%s,%s,%s)
           ON CONFLICT(participant_id) DO UPDATE SET share_steps=excluded.share_steps,
             share_walk_days=excluded.share_walk_days, share_change_notice=excluded.share_change_notice,
             updated_at=statement_timestamp()""",
        (participant.participant_id, body.share_steps, body.share_walk_days, body.share_different_days),
    )
    conn.execute(
        """INSERT INTO public.events(client_event_id,participant_id,event_type,occurred_at,detail)
           VALUES (%s,%s,'share_changed',statement_timestamp(),%s)""",
        (uuid4(), participant.participant_id, Jsonb(body.model_dump())),
    )
    return body


@router.get(PREFIX + "/family/week", response_model_exclude_none=True)
def family_week(participant: AuthorizedParticipant, conn: Conn, response: Response, day: OnDate = None) -> FamilyWeek:
    sharing_scope(participant)
    response.headers.update(NO_STORE)
    end = analysis_day(conn, day)
    if end < date.min + timedelta(days=7):
        raise AccessError(422, "invalid_date_range", "Invalid date range.")
    start = end - timedelta(days=7)
    preferences = current_sharing(conn, participant)
    result = FamilyWeek(date_from=start, date_to=end)
    if preferences.share_steps or preferences.share_walk_days:
        rows = conn.execute(
            """SELECT local_date, steps_left+steps_right AS steps FROM public.daily_metrics
               WHERE participant_id=%s AND source=%s AND local_date BETWEEN %s AND %s""",
            (participant.participant_id, participant.source, start, end),
        ).fetchall()
        if preferences.share_steps:
            result.weekly_steps = sum(row["steps"] for row in rows)
        if preferences.share_walk_days:
            walked = {row["local_date"] for row in rows if row["steps"] > 0}
            result.walk_days = len(walked)
            result.walked_by_day = [start + timedelta(days=i) in walked for i in range(8)]
    if preferences.share_different_days:
        result.different_days = conn.execute(
            """SELECT count(DISTINCT (n.shown_at AT TIME ZONE 'Asia/Seoul')::date) AS days
               FROM public.change_notices n JOIN public.sessions s USING(session_id)
               WHERE n.participant_id=%s AND s.participant_id=n.participant_id
                 AND s.source=%s AND s.measurement_context='daily_walk'
                 AND (n.shown_at AT TIME ZONE 'Asia/Seoul')::date BETWEEN %s AND %s""",
            (participant.participant_id, participant.source, start, end),
        ).fetchone()["days"]
    return result


@router.get(PREFIX + "/walks/export.csv", response_class=Response)
def daily_csv(participant: AuthorizedParticipant, conn: Conn, day: Annotated[date, Query(alias="date")]) -> Response:
    day = analysis_day(conn, day)
    fields = ["contact_at", "side"]
    if participant.participant_type != "visitor":
        fields += ["stance_ms", "stride_ms", "strike_type"]
    rows = conn.execute(
        """SELECT w.contact_at, w.side, w.stance_ms, w.stride_ms, w.strike_type
           FROM public.steps w JOIN public.sessions s USING(session_id)
           WHERE s.participant_id=%s AND s.source=%s AND s.measurement_context='daily_walk'
             AND w.is_valid AND (w.contact_at AT TIME ZONE 'Asia/Seoul')::date=%s
           ORDER BY w.contact_at, w.step_id""",
        (participant.participant_id, participant.source, day),
    )
    output = StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(fields)
    for row in rows:
        writer.writerow([row[field] for field in fields])
    return Response(output.getvalue(), media_type="text/csv",
                    headers={**NO_STORE, "Content-Disposition": f'attachment; filename="walk-{day.isoformat()}.csv"'})


class ShownNotice(BaseModel):
    metric: str
    side: str
    shown_at: datetime


class WalkSummary(BaseModel):
    date: date
    steps: int
    estimated_walk_ms: int | None
    comparison: str | None
    notices: list[ShownNotice]
    tomorrow_message: str | None = None


@router.get(PREFIX + "/walks/summary")
def walk_summary(participant: AuthorizedParticipant, conn: Conn, response: Response, day: OnDate = None) -> WalkSummary:
    from .today_walk import rounded, today_walk

    response.headers.update(NO_STORE)
    day = analysis_day(conn, day)
    today = today_walk(participant, conn, response, day)
    if today is None:
        return WalkSummary(date=day, steps=0, estimated_walk_ms=None, comparison=None, notices=[])
    row = conn.execute(
        """SELECT estimated_walk_ms FROM public.daily_metrics
           WHERE participant_id=%s AND source=%s AND local_date=%s""",
        (participant.participant_id, participant.source, day),
    ).fetchone()
    notices = []
    if participant.participant_type != "visitor":
        notices = conn.execute(
            """SELECT n.metric,n.side,n.shown_at FROM public.change_notices n
               JOIN public.sessions s USING(session_id)
               WHERE n.participant_id=%s AND s.participant_id=n.participant_id
                 AND s.source=%s AND s.measurement_context='daily_walk'
                 AND (n.shown_at AT TIME ZONE 'Asia/Seoul')::date=%s
               ORDER BY n.shown_at,n.notice_id""",
            (participant.participant_id, participant.source, day),
        ).fetchall()
    return WalkSummary(date=day, steps=today.steps, estimated_walk_ms=rounded(row["estimated_walk_ms"]),
                       comparison=today.comparison.message, notices=notices)
