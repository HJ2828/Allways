"""ALLWays FastAPI 서버 (읽기 화면 1차 연결).

브라우저 → 이 서버 → Supabase. 브라우저는 Supabase에 직접 접근하지 않습니다 (DB 설계 v3 1절).
JSON 이름은 snake_case입니다. camelCase 변환은 frontend/src/api/ 안에서만 합니다 (AGENTS F12).
API 명세: docs/gom991002/05_백엔드_API_1차.md
"""

import json
import uuid
from datetime import date, datetime, time, timedelta
from typing import Annotated

import psycopg
from fastapi import Depends, FastAPI, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from .config import settings
from .auth import AccessError
from .participant_access import block_legacy_contract, router as participant_router
from . import ai_analysis, analysis, change_notices, demo_runs, game_results, hourly_walk, intake, measurement_profiles, outings, participant_lifecycle, participant_reports, record_deletion, today_walk
from .db import Conn, ParticipantId, ensure_participant
from . import sentences
from .change import router as change_router
from .records import my_walk_as_usual
from .records import router as records_router

app = FastAPI(title="ALLWays API", version="5.3")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Operator-Authorization"],
)
legacy_guard = [Depends(block_legacy_contract)]
app.include_router(participant_router)
app.include_router(records_router, dependencies=legacy_guard)
app.include_router(change_router)

@app.exception_handler(AccessError)
def participant_access_error(_request: Request, error: AccessError) -> JSONResponse:
    headers = {"Cache-Control": "no-store"}
    if error.status == 401:
        headers["WWW-Authenticate"] = "Bearer"
    return JSONResponse(
        status_code=error.status,
        content={"error": {"code": error.code, "message": error.message}},
        headers=headers,
    )


@app.exception_handler(RequestValidationError)
def invalid_request(_request: Request, _error: RequestValidationError) -> JSONResponse:
    # Pydantic's default response can reflect credentials or prohibited raw inputs.
    return JSONResponse(
        status_code=422,
        content={"error": {"code": "invalid_input", "message": "입력값을 확인해 주세요."}},
        headers={"Cache-Control": "no-store"},
    )

# 기준 날짜(한국 날짜). 비우면 서버의 오늘. 시연·점검용으로만 넘깁니다.
OnDate = Annotated[date | None, Query(alias="date")]


# ---------------------------------------------------------------- 응답 형식
class DailyWalk(BaseModel):
    """VW-01 daily_walks 한 행. 열 이름 그대로 (대응표 2절)."""

    walk_date: date
    walk_minutes: int
    steps: int
    steps_per_minute: int | None
    minutes_by_two_hours: list[int]
    contact_left_sec: float | None
    contact_right_sec: float | None
    contact_average_sec: float | None
    contact_asymmetry_percent: float | None
    heel_strike_percent: float | None
    step_interval_variation_percent: float | None
    pressure_left_forefoot_inner: int | None
    pressure_left_forefoot_outer: int | None
    pressure_left_heel: int | None
    pressure_right_forefoot_inner: int | None
    pressure_right_forefoot_outer: int | None
    pressure_right_heel: int | None
    last_recorded_at: datetime


class Comparison(BaseModel):
    """평소 이맘때와 걸음 수 비교 (S-03 맨 위 문장)."""

    message: str
    baseline_date: date  # 3일 평소의 첫날


class Observation(BaseModel):
    """오늘의 걸음 특징 (S-03)."""

    title: str
    note: str


class TodayWalk(DailyWalk):
    """API-01 응답. daily_walks 한 행 + 서버가 만든 문장 두 개."""

    comparison: Comparison
    observation: Observation


class WeekDay(BaseModel):
    date: date
    walked: bool
    is_today: bool


class AnalysisProgress(BaseModel):
    left_steps: int
    right_steps: int
    required_steps: int


class ShareSettings(BaseModel):
    share_steps: bool
    share_walk_days: bool
    share_different_days: bool


# ---------------------------------------------------------------- 공통
def seoul_today(conn: psycopg.Connection) -> date:
    """"하루"는 한국 시간으로 자릅니다 (DB 설계 공통 규칙)."""
    return conn.execute("select (now() at time zone 'Asia/Seoul')::date as d").fetchone()["d"]


DAILY_COLUMNS = ", ".join(DailyWalk.model_fields)


@app.get("/health")
def liveness() -> dict:
    """배포 환경(Lightsail)의 상태 확인용. DB를 건드리지 않아 DB가 잠시 느려도 컨테이너를 다시 띄우지 않습니다."""
    return {"ok": True}


@app.get("/api/health")
def health(conn: Conn) -> dict:
    conn.execute("select 1")
    return {"ok": True, "data_source": settings.data_source}


@app.get("/api/config")
def get_config() -> dict:
    """계산 기준값 (config/config.json 그대로, NFR-06). 브라우저는 version을 sessions.dashboard_version으로 보냅니다."""
    return settings.rules


# ---------------------------------------------------------------- S-03 오늘의 걸음
def get_today_walk(participant_id: ParticipantId, conn: Conn, on: OnDate = None) -> TodayWalk | None:
    """오늘(한국 날짜) daily_walks 한 행 + 비교 문장. 기록이 없으면 null."""
    today = seoul_today(conn)
    day = on or today
    row = conn.execute(
        f"select {DAILY_COLUMNS} from daily_walks"
        " where participant_id = %s and source = %s and walk_date = %s",
        (participant_id, settings.data_source, day),
    ).fetchone()
    if not row:
        return None
    return TodayWalk(
        **row,
        comparison=build_comparison(conn, participant_id, day, today),
        observation=build_observation(conn, participant_id, day, row),
    )


def build_comparison(conn: psycopg.Connection, participant_id: str, day: date, today: date) -> Comparison:
    """오늘 지금 시각까지 걸음 수 ↔ 직전 3일 중 기록 있는 날의 같은 시각까지 걸음 수 평균.

    걸음 기준은 daily_walks와 같음 (유효 + 앉아 있기 제외). 지난 날을 물으면 하루 전체끼리 비교.
    """
    if day == today:
        cutoff = conn.execute("select (now() at time zone 'Asia/Seoul')::time as t").fetchone()["t"]
    else:
        cutoff = time.max
    first = day - timedelta(days=3)
    rows = conn.execute(
        "select (contact_at at time zone 'Asia/Seoul')::date as d,"
        "       count(*) filter (where (contact_at at time zone 'Asia/Seoul')::time <= %s)::int as n"
        " from step_records"
        " where participant_id = %s and source = %s and valid and coalesce(label, '') <> 'sitting'"
        "   and (contact_at at time zone 'Asia/Seoul')::date between %s and %s"
        " group by 1",
        (cutoff, participant_id, settings.data_source, first, day),
    ).fetchall()
    by_day = {r["d"]: r["n"] for r in rows}
    usual = [n for d, n in by_day.items() if d != day]  # 기록 있는 날만 (REQ-05.1)
    message = sentences.comparison_message(by_day.get(day, 0), usual)
    return Comparison(message=message, baseline_date=first)


def build_observation(conn: psycopg.Connection, participant_id: str, day: date, row: dict) -> Observation:
    """제목은 오늘 하루 값(daily_walks), 덧붙이는 말은 오늘 평지 걷기 ↔ 3일 평소(usual_3days, 없으면 내 걸음)."""
    today_flat = conn.execute(
        "select contact_asymmetry_percent, steps_per_minute, step_interval_variation_percent, heel_strike_percent"
        " from usual_metrics_by_day where participant_id = %s and source = %s and walk_date = %s",
        (participant_id, settings.data_source, day),
    ).fetchone()
    usual_rows = conn.execute(
        "select metric, mean_value, day_count from usual_3days(%s, %s, %s, %s::jsonb)",
        (participant_id, day, settings.data_source, json.dumps(settings.rules["usual_trend_min"])),
    ).fetchall()
    usual = {r["metric"]: r["mean_value"] for r in usual_rows if r["mean_value"] is not None}
    usual_days = max((r["day_count"] for r in usual_rows), default=0)
    obs = sentences.build_observation(
        row["contact_asymmetry_percent"], row["heel_strike_percent"], today_flat, usual, usual_days,
        my_walk_as_usual(conn, participant_id),  # 평소가 3일 미만이면 내 걸음이 임시 평소 (REQ-05.1)
    )
    return Observation(title=obs.title, note=obs.note)


def get_week_walks(participant_id: ParticipantId, conn: Conn, on: OnDate = None) -> list[WeekDay]:
    """이번 주 월~일 7칸. 유효 걸음이 1걸음 이상 있는 날이 걸은 날."""
    today = on or seoul_today(conn)
    monday = today - timedelta(days=today.weekday())
    sunday = monday + timedelta(days=6)
    rows = conn.execute(
        "select walk_date from daily_walks"
        " where participant_id = %s and source = %s and walk_date between %s and %s and steps > 0",
        (participant_id, settings.data_source, monday, sunday),
    ).fetchall()
    walked = {r["walk_date"] for r in rows}
    days = [monday + timedelta(days=i) for i in range(7)]
    return [WeekDay(date=d, walked=d in walked, is_today=d == today) for d in days]


def get_analysis_progress(participant_id: ParticipantId, conn: Conn, on: OnDate = None) -> AnalysisProgress:
    """오늘 양발 유효 걸음 수 (daily_walks와 같은 기준: 유효 + 앉아 있기 제외)."""
    day = on or seoul_today(conn)
    row = conn.execute(
        "select count(*) filter (where side = 'left')::int as left_steps,"
        "       count(*) filter (where side = 'right')::int as right_steps"
        " from step_records"
        " where participant_id = %s and source = %s and valid and coalesce(label, '') <> 'sitting'"
        "   and (contact_at at time zone 'Asia/Seoul')::date = %s",
        (participant_id, settings.data_source, day),
    ).fetchone()
    return AnalysisProgress(**row, required_steps=settings.required_steps_per_side)
