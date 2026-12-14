"""Today walk (API-01) from authorized v5.3 daily metrics and step history."""
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Annotated

from fastapi import Query, Response
from pydantic import BaseModel

from . import sentences
from .auth import AccessError
from .db import Conn
from .hourly_walk import analysis_day, hourly_walk
from .participant_access import AuthorizedParticipant, router


class Comparison(BaseModel):
    message: str
    baseline_date: date | None


class Observation(BaseModel):
    title: str
    note: str


class TodayWalk(BaseModel):
    walk_date: date
    walk_minutes: int | None
    steps: int
    steps_per_minute: int | None
    minutes_by_two_hours: list[int | None]
    contact_left_sec: float | None
    contact_right_sec: float | None
    contact_average_sec: float | None
    contact_asymmetry_percent: float | None
    heel_strike_percent: float | None
    step_interval_variation_percent: float | None
    pressure_left_forefoot_inner: int | None = None
    pressure_left_forefoot_outer: int | None = None
    pressure_left_heel: int | None = None
    pressure_right_forefoot_inner: int | None = None
    pressure_right_forefoot_outer: int | None = None
    pressure_right_heel: int | None = None
    last_recorded_at: datetime
    comparison: Comparison
    observation: Observation


def rounded(value, scale=1):
    return int((Decimal(str(value))/scale).quantize(Decimal("1"), rounding=ROUND_HALF_UP)) if value is not None else None


def seconds(value):
    return value / 1000 if value is not None else None


def walk_history(conn, participant, day, is_today):
    return conn.execute(
        """WITH requested AS (
             SELECT %s::date AS d, CASE WHEN %s THEN (statement_timestamp() AT TIME ZONE 'Asia/Seoul')::time
                                         ELSE '24:00'::time END AS cutoff
           )
           SELECT (w.contact_at AT TIME ZONE 'Asia/Seoul')::date AS day,
                  count(*) FILTER (WHERE (w.contact_at AT TIME ZONE 'Asia/Seoul')::time <= r.cutoff) AS steps,
                  max(w.contact_at) AS last_recorded_at
           FROM public.steps w JOIN public.sessions s USING(session_id) CROSS JOIN requested r
           WHERE s.participant_id=%s AND s.source=%s AND s.measurement_context='daily_walk'
             AND w.is_valid
             AND w.contact_at >= ((r.d-3)::timestamp AT TIME ZONE 'Asia/Seoul')
             AND w.contact_at < ((r.d+1)::timestamp AT TIME ZONE 'Asia/Seoul')
           GROUP BY 1 ORDER BY 1""",
        (day, is_today, participant.participant_id, participant.source),
    ).fetchall()


def walk_observation(conn, participant, day, metrics):
    if participant.participant_type == "visitor":
        return Observation(title=sentences.TITLE_COLLECTING, note=sentences.NOTE_COLLECTING)
    mapping = {
        "cadence": "steps_per_minute",
        "cycle_cv": "step_interval_variation_percent",
        "heel_strike_pct": "heel_strike_percent",
    }
    rows = conn.execute(
        "SELECT metric,mean_value,day_count FROM public.usual_3days(%s,%s,%s)",
        (participant.participant_id, day, participant.source),
    ).fetchall()
    means = {
        mapping[row["metric"]]: row["mean_value"]
        for row in rows
        if row["metric"] in mapping and row["day_count"] == 3 and row["mean_value"] is not None
    }
    current = {name: metrics[key] for key, name in mapping.items() if name in means and metrics[key] is not None}
    note = sentences.observation_note(current, means, 3) if current else sentences.NOTE_COLLECTING
    return Observation(
        title=sentences.observation_title(metrics["stance_asym_pct"], metrics["heel_strike_pct"]),
        note=note,
    )


@router.get("/api/participants/{participant_id}/walks/today")
def today_walk(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    local_date: Annotated[date | None, Query(alias="date")] = None,
) -> TodayWalk | None:
    response.headers["Cache-Control"] = "no-store"
    today = analysis_day(conn, None)
    day = local_date or today
    if day < date.min + timedelta(days=3) or day == date.max or day > today:
        raise AccessError(422, "invalid_date_range", "조회 날짜를 확인해 주세요.")
    metrics = conn.execute(
        """SELECT * FROM public.daily_metrics WHERE participant_id=%s AND source=%s AND local_date=%s""",
        (participant.participant_id,participant.source,day),
    ).fetchone()
    if not metrics or not (metrics["steps_left"] + metrics["steps_right"]):
        return None
    history = {row["day"]:row for row in walk_history(conn,participant,day,day==today)}
    if day not in history:
        return None
    previous = [row["steps"] for key,row in history.items() if key != day]
    comparison = Comparison(
        message=sentences.comparison_message(history[day]["steps"],previous),
        baseline_date=day-timedelta(days=3) if len(previous)==3 else None,
    )
    hours = hourly_walk(participant,conn,response,day).hours
    buckets = []
    for i in range(0,24,2):
        pair = hours[i:i+2]
        measured = [h.estimated_walk_ms for h in pair if h.estimated_walk_ms is not None]
        buckets.append(rounded(sum(measured),60000) if measured else None)
    right, left = metrics["stance_r_ms"], metrics["stance_l_ms"]
    n_r, n_l = int(metrics["stance_r_n"] or 0), int(metrics["stance_l_n"] or 0)
    weighted = ((right or 0)*n_r+(left or 0)*n_l)/(n_r+n_l) if n_r+n_l else None
    full = participant.participant_type != "visitor"
    return TodayWalk(
        walk_date=day, steps=metrics["steps_left"]+metrics["steps_right"],
        walk_minutes=rounded(metrics["estimated_walk_ms"],60000),
        steps_per_minute=rounded(metrics["cadence"]),
        minutes_by_two_hours=buckets,
        contact_left_sec=seconds(left) if full else None,
        contact_right_sec=seconds(right) if full else None,
        contact_average_sec=seconds(weighted) if full else None,
        contact_asymmetry_percent=metrics["stance_asym_pct"] if full else None,
        heel_strike_percent=metrics["heel_strike_pct"] if full else None,
        step_interval_variation_percent=metrics["cycle_cv"] if full else None,
        last_recorded_at=history[day]["last_recorded_at"],
        comparison=comparison, observation=walk_observation(conn,participant,day,metrics),
    )
