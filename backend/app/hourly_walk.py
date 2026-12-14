"""Hourly read model (API-22) backed by the v5.2 aggregate views."""
from datetime import date, timedelta
from typing import Annotated

from fastapi import Query, Response
from pydantic import BaseModel

from .auth import AccessError
from .config import settings

from .db import Conn
from .participant_access import AuthorizedParticipant, router


class Hour(BaseModel):
    hour: int
    steps: int
    estimated_walk_ms: int | None


class HourlyWalk(BaseModel):
    date: date
    hours: list[Hour]


@router.get("/api/participants/{participant_id}/walks/hourly")
def hourly_walk(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    local_date: Annotated[date | None, Query(alias="date")] = None,
) -> HourlyWalk:
    day = local_date
    if day is None:
        day = conn.execute("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date AS day").fetchone()["day"]
    outcomes = conn.execute(
        """WITH counts AS (
               SELECT h.hour_of_day, sum(h.valid_count) AS steps
               FROM public.hourly_agg h JOIN public.sessions s USING (session_id)
               WHERE s.participant_id=%s AND s.source=%s
                 AND s.measurement_context='daily_walk' AND h.local_date=%s
               GROUP BY h.hour_of_day
           ), times AS (
               SELECT hour_of_day, round(sum(estimated_walk_ms)::numeric)::bigint AS estimated_walk_ms
               FROM public.hourly_walk_time WHERE participant_id=%s AND source=%s AND local_date=%s
               GROUP BY hour_of_day
           )
           SELECT h AS hour, coalesce(counts.steps,0) AS steps, times.estimated_walk_ms
           FROM generate_series(0,23) h
           LEFT JOIN counts ON counts.hour_of_day=h
           LEFT JOIN times ON times.hour_of_day=h ORDER BY h""",
        (participant.participant_id, participant.source, day) * 2,
    ).fetchall()
    response.headers["Cache-Control"] = "no-store"
    return HourlyWalk(date=day,hours=[Hour.model_validate(row) for row in outcomes])

class AnalysisProgress(BaseModel):
    left_steps: int
    right_steps: int
    required_steps: int


class WeekDay(BaseModel):
    date: date
    walked: bool
    is_today: bool


def analysis_day(conn: Conn, local_date: date | None) -> date:
    if local_date is not None:
        return local_date
    return conn.execute("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date AS day").fetchone()["day"]


@router.get("/api/participants/{participant_id}/analysis-progress")
def analysis_progress(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    local_date: Annotated[date | None, Query(alias="date")] = None,
) -> AnalysisProgress:
    day = analysis_day(conn, local_date)
    counts = conn.execute(
        """SELECT coalesce(sum(h.valid_count) FILTER (WHERE h.side='L'),0) AS left_steps,
                  coalesce(sum(h.valid_count) FILTER (WHERE h.side='R'),0) AS right_steps
           FROM public.hourly_agg h JOIN public.sessions s USING (session_id)
           WHERE s.participant_id=%s AND s.source=%s
             AND s.measurement_context='daily_walk' AND h.local_date=%s""",
        (participant.participant_id, participant.source, day),
    ).fetchone()
    response.headers["Cache-Control"] = "no-store"
    return AnalysisProgress(**counts, required_steps=settings.required_steps_per_side)


@router.get("/api/participants/{participant_id}/walks/week")
def week_walk(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    local_date: Annotated[date | None, Query(alias="date")] = None,
) -> list[WeekDay]:
    reference = analysis_day(conn, local_date)
    try:
        first = reference - timedelta(days=reference.weekday())
        last = first + timedelta(days=6)
    except OverflowError as error:
        raise AccessError(422, "invalid_date_range", "조회할 주의 날짜를 확인해 주세요.") from error
    rows = conn.execute(
        """SELECT DISTINCT h.local_date FROM public.hourly_agg h
           JOIN public.sessions s USING (session_id)
           WHERE s.participant_id=%s AND s.source=%s AND s.measurement_context='daily_walk'
             AND h.local_date BETWEEN %s AND %s AND h.valid_count>0""",
        (participant.participant_id, participant.source, first, last),
    ).fetchall()
    walked = {row["local_date"] for row in rows}
    response.headers["Cache-Control"] = "no-store"
    return [
        WeekDay(date=day, walked=day in walked, is_today=day == reference)
        for day in (first + timedelta(days=offset) for offset in range(7))
    ]
