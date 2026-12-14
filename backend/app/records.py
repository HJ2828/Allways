"""보정(S-02), 내 걸음(S-12), 게임 결과(S-09) 저장·읽기.

- 모든 ID(calibration_id, my_walk_id, game_result_id)는 브라우저가 만든 UUID입니다.
  같은 ID로 다시 보내면 저장하지 않고 duplicate=true를 돌려줍니다 (재전송 안전, 업로드 API와 같은 규칙).
- 다른 참여자의 ID면 409.
- 내 걸음 통계는 서버가 이미 받은 걸음(step_records)으로 계산합니다. 브라우저는 걸음을 먼저 업로드하고
  (flushSyncQueue) 그 연결(session_id)과 구간만 알려 줍니다. 계산 정의는 usual_3days()와 같습니다.
"""

import json
import statistics
from typing import Literal
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import AwareDatetime, BaseModel, Field, model_validator

from .config import settings
from .db import Conn, ParticipantId, ensure_participant

router = APIRouter()

DB_INPUT_ERRORS = (
    psycopg.errors.CheckViolation,
    psycopg.errors.ForeignKeyViolation,
    psycopg.errors.NumericValueOutOfRange,
)
BLOCK = 20  # 좌우 차이 표준편차를 낼 때 묶는 걸음 수 (usual_3days와 같음, REQ-04.2)


class Saved(BaseModel):
    id: UUID
    duplicate: bool


def _db_errors_to_422(error: psycopg.Error) -> HTTPException:
    return HTTPException(status_code=422, detail=f"저장할 수 없는 값입니다: {error.diag.message_primary}")


def _check_owner(conn: psycopg.Connection, table: str, key: str, value: UUID, participant_id: str) -> bool:
    """이미 있으면 True. 다른 참여자의 것이면 409."""
    row = conn.execute(f"select participant_id from {table} where {key} = %s", (value,)).fetchone()
    if row and row["participant_id"] != participant_id:
        raise HTTPException(status_code=409, detail=f"다른 참여자의 {key}입니다.")
    return row is not None


# ================================================================ 보정 (TBL-02·03, S-02 · S-12 · 게임)
class CalibrationValueIn(BaseModel):
    side: Literal["left", "right"]
    channel: Literal["p1_inner", "p2_outer", "p3_heel"]
    unloaded_raw: int | None = Field(None, ge=0, le=65535)  # 16비트 (D-41 A)
    loaded_raw: int | None = Field(None, ge=0, le=65535)


class CalibrationIn(BaseModel):
    calibration_id: UUID
    posture: Literal["standing", "seated"]
    context: Literal["calibration", "my-walk", "game"]
    checks_passed: dict[str, bool] | None = None  # 예: {"tiptoe": true, "heel": true, "outer-edge": true}
    calibrated_at: AwareDatetime
    values: list[CalibrationValueIn] = Field(default_factory=list, max_length=6)

    @model_validator(mode="after")
    def one_value_per_sensor(self):
        keys = [(v.side, v.channel) for v in self.values]
        if len(keys) != len(set(keys)):
            raise ValueError("발·센서가 겹치는 값이 있습니다")
        return self


class CalibrationOut(CalibrationIn):
    pass


def save_calibration(participant_id: ParticipantId, body: CalibrationIn, conn: Conn) -> Saved:
    """API-08 보정 1회 저장. 받은 calibration_id는 연결(sessions)·내 걸음·게임 결과에 붙입니다."""
    ensure_participant(conn, participant_id)
    if _check_owner(conn, "calibrations", "calibration_id", body.calibration_id, participant_id):
        return Saved(id=body.calibration_id, duplicate=True)
    try:
        conn.execute(
            "insert into calibrations (calibration_id, participant_id, source, posture, context, checks_passed, calibrated_at)"
            " values (%s, %s, %s, %s, %s, %s, %s)",
            (body.calibration_id, participant_id, settings.data_source, body.posture, body.context,
             json.dumps(body.checks_passed) if body.checks_passed is not None else None, body.calibrated_at),
        )
        for v in body.values:
            conn.execute(
                "insert into calibration_values (calibration_id, side, channel, unloaded_raw, loaded_raw)"
                " values (%s, %s, %s, %s, %s)",
                (body.calibration_id, v.side, v.channel, v.unloaded_raw, v.loaded_raw),
            )
    except DB_INPUT_ERRORS as error:
        raise _db_errors_to_422(error) from error
    return Saved(id=body.calibration_id, duplicate=False)


def latest_calibration(
    participant_id: ParticipantId, conn: Conn,
    posture: Literal["standing", "seated"] = "standing",
) -> CalibrationOut | None:
    """API-09 가장 최근 보정 (자세별). 없으면 null."""
    row = conn.execute(
        "select calibration_id, posture, context, checks_passed, calibrated_at from calibrations"
        " where participant_id = %s and source = %s and posture = %s"
        " order by calibrated_at desc limit 1",
        (participant_id, settings.data_source, posture),
    ).fetchone()
    if not row:
        return None
    values = conn.execute(
        "select side, channel, unloaded_raw, loaded_raw from calibration_values"
        " where calibration_id = %s order by side, channel",
        (row["calibration_id"],),
    ).fetchall()
    return CalibrationOut(**row, values=values)


# ================================================================ 내 걸음 (TBL-08, S-12)
class MyWalkIn(BaseModel):
    my_walk_id: UUID
    session_id: UUID  # S-12에서 걸은 연결. 걸음은 이미 업로드되어 있어야 함
    walked_from: AwareDatetime | None = None  # S-12-4 걷기 구간 (없으면 연결 전체)
    walked_to: AwareDatetime | None = None
    calibration_id: UUID | None = None
    name: str = Field("내 걸음", min_length=1, max_length=40)
    shoe_note: str | None = Field(None, max_length=200)


class MyWalk(BaseModel):
    """my_walks 한 행 (열 이름 그대로)."""

    my_walk_id: UUID
    calibration_id: UUID | None
    name: str
    stance_left_sec_mean: float | None
    stance_left_sec_sd: float | None
    stance_right_sec_mean: float | None
    stance_right_sec_sd: float | None
    contact_asymmetry_percent_mean: float | None
    contact_asymmetry_percent_sd: float | None
    step_interval_variation_percent: float | None
    steps_per_minute_mean: float | None
    steps_per_minute_sd: float | None
    heel_strike_percent: float | None
    forefoot_strike_percent: float | None
    unclear_strike_percent: float | None
    steps_used_left: int | None
    steps_used_right: int | None
    shoe_note: str | None
    created_at: AwareDatetime


class MyWalkSaved(Saved):
    my_walk: MyWalk


def _mean(xs):
    return statistics.fmean(xs) if xs else None


def _sd(xs):
    return statistics.stdev(xs) if len(xs) >= 2 else None


def _asymmetry(left, right):
    if not left or not right:
        return None
    l, r = statistics.fmean(left), statistics.fmean(right)
    return (l - r) / ((l + r) / 2) * 100 if l + r else None


def my_walk_stats(steps: list[dict]) -> dict:
    """걸음 목록(시간순) → my_walks 통계 열. 정의는 usual_3days()·daily_walks와 같습니다."""
    left = [s for s in steps if s["side"] == "left"]
    right = [s for s in steps if s["side"] == "right"]
    stance = {side: [float(s["stance_sec"]) for s in rows if s["stance_sec"] is not None]
              for side, rows in (("left", left), ("right", right))}
    cycles = [float(s["cycle_sec"]) for s in steps if s["cycle_sec"]]
    spm = [120.0 / c for c in cycles]
    # 좌우 차이: 좌우 각 20걸음 묶음마다 하나 (usual_3days blk와 같음)
    blocks = []
    for b in range(min(len(left), len(right)) // BLOCK):
        lb = stance["left"][b * BLOCK:(b + 1) * BLOCK]
        rb = stance["right"][b * BLOCK:(b + 1) * BLOCK]
        value = _asymmetry(lb, rb)
        if value is not None:
            blocks.append(value)
    strikes = [s["strike_type"] for s in steps if s["strike_type"]]  # 착지 유형을 모르는 걸음(클립형 IMU만)은 뺌

    def strike_percent(kind):
        return 100.0 * strikes.count(kind) / len(strikes) if strikes else None

    def r(x, n):
        return round(x, n) if x is not None else None

    return {
        "stance_left_sec_mean": r(_mean(stance["left"]), 3),
        "stance_left_sec_sd": r(_sd(stance["left"]), 3),
        "stance_right_sec_mean": r(_mean(stance["right"]), 3),
        "stance_right_sec_sd": r(_sd(stance["right"]), 3),
        "contact_asymmetry_percent_mean": r(_asymmetry(stance["left"], stance["right"]), 2),
        "contact_asymmetry_percent_sd": r(_sd(blocks), 2),
        "step_interval_variation_percent": r(_sd(cycles) / _mean(cycles) * 100 if len(cycles) >= 2 else None, 2),
        "steps_per_minute_mean": r(_mean(spm), 2),
        "steps_per_minute_sd": r(_sd(spm), 2),
        "heel_strike_percent": r(strike_percent("heel"), 2),
        "forefoot_strike_percent": r(strike_percent("forefoot"), 2),
        "unclear_strike_percent": r(strike_percent("unclear"), 2),
        "steps_used_left": len(left),
        "steps_used_right": len(right),
    }


MY_WALK_COLUMNS = ", ".join(MyWalk.model_fields)


def save_my_walk(participant_id: ParticipantId, body: MyWalkIn, conn: Conn) -> MyWalkSaved:
    """API-10 내 걸음 만들기 (S-12-5). 이전 내 걸음은 지우지 않고 남깁니다 (TBL-08)."""
    ensure_participant(conn, participant_id)
    if _check_owner(conn, "my_walks", "my_walk_id", body.my_walk_id, participant_id):
        row = conn.execute(f"select {MY_WALK_COLUMNS} from my_walks where my_walk_id = %s", (body.my_walk_id,)).fetchone()
        return MyWalkSaved(id=body.my_walk_id, duplicate=True, my_walk=MyWalk(**row))
    if not _check_owner(conn, "sessions", "session_id", body.session_id, participant_id):
        raise HTTPException(status_code=422, detail="아직 업로드되지 않은 연결입니다. 걸음을 먼저 보내 주세요.")

    steps = conn.execute(
        "select side, stance_sec, cycle_sec, strike_type from step_records"
        " where session_id = %s and valid and coalesce(label, '') <> 'sitting'"
        "   and (%s::timestamptz is null or contact_at >= %s)"
        "   and (%s::timestamptz is null or contact_at <= %s)"
        " order by contact_at",
        (body.session_id, body.walked_from, body.walked_from, body.walked_to, body.walked_to),
    ).fetchall()
    need = settings.rules["my_walk"]["steps_per_side"]
    stats = my_walk_stats(steps)
    if stats["steps_used_left"] < need or stats["steps_used_right"] < need:
        raise HTTPException(
            status_code=422,
            detail=f"유효 걸음이 모자랍니다: 왼발 {stats['steps_used_left']} · 오른발 {stats['steps_used_right']}"
                   f" (발마다 {need}걸음 필요)",
        )
    try:
        row = conn.execute(
            f"insert into my_walks (my_walk_id, participant_id, source, calibration_id, name, shoe_note, {', '.join(stats)})"
            f" values (%s, %s, %s, %s, %s, %s, {', '.join(['%s'] * len(stats))})"
            f" returning {MY_WALK_COLUMNS}",
            (body.my_walk_id, participant_id, settings.data_source, body.calibration_id, body.name,
             body.shoe_note, *stats.values()),
        ).fetchone()
    except DB_INPUT_ERRORS as error:
        raise _db_errors_to_422(error) from error
    return MyWalkSaved(id=body.my_walk_id, duplicate=False, my_walk=MyWalk(**row))


def current_my_walk(participant_id: ParticipantId, conn: Conn) -> MyWalk | None:
    """API-11 가장 최근 내 걸음 (VW-03 current_my_walk). 없으면 null."""
    row = conn.execute(
        f"select {MY_WALK_COLUMNS} from my_walks where participant_id = %s and source = %s"
        " order by created_at desc limit 1",
        (participant_id, settings.data_source),
    ).fetchone()
    return MyWalk(**row) if row else None


def my_walk_as_usual(conn: psycopg.Connection, participant_id: str) -> dict[str, float] | None:
    """평소가 3일 미만일 때 임시 평소로 쓸 내 걸음 지표 (REQ-05.1 S-12-5). usual_3days()와 같은 지표 이름."""
    row = current_my_walk(participant_id, conn)
    if not row:
        return None
    pairs = {
        "contact_asymmetry_percent": row.contact_asymmetry_percent_mean,
        "steps_per_minute": row.steps_per_minute_mean,
        "step_interval_variation_percent": row.step_interval_variation_percent,
        "heel_strike_percent": row.heel_strike_percent,
    }
    return {k: v for k, v in pairs.items() if v is not None}


# ================================================================ 게임 결과 (TBL-09, S-09)
class GameResultIn(BaseModel):
    game_result_id: UUID
    game: Literal["drum", "fishing", "cycling"]
    session_id: UUID | None = None
    seated_calibration_id: UUID | None = None
    character: str | None = Field(None, max_length=40)  # 캐릭터 목록 [확인 필요]
    latency_ms: float | None = Field(None, ge=0, le=999999)  # 측정 방법 [확인 필요]
    success_count: int | None = Field(None, ge=0)
    attempt_count: int | None = Field(None, ge=0)
    drum_max_bpm: int | None = Field(None, ge=0, le=32767)
    drum_mean_offset_ms: float | None = Field(None, ge=-999999, le=999999)
    fishing_longest_hold_sec: float | None = Field(None, ge=0, le=9999)
    detail: dict | None = None  # 미결 항목 (자전거 지표 등)
    ended_at: AwareDatetime

    @model_validator(mode="after")
    def fields_match_game(self):
        if self.game != "drum" and (self.drum_max_bpm is not None or self.drum_mean_offset_ms is not None):
            raise ValueError("drum_* 값은 드럼 게임에만 넣습니다")
        if self.game != "fishing" and self.fishing_longest_hold_sec is not None:
            raise ValueError("fishing_* 값은 낚시 게임에만 넣습니다")
        if (self.success_count is not None and self.attempt_count is not None
                and self.success_count > self.attempt_count):
            raise ValueError("성공 수가 시도 수보다 많습니다")
        return self


class GameResult(GameResultIn):
    pass


GAME_COLUMNS = ", ".join(GameResultIn.model_fields)


def save_game_result(participant_id: ParticipantId, body: GameResultIn, conn: Conn) -> Saved:
    """API-12 게임 한 판 저장 (결과 화면까지 간 판만, D-25 A). session_id를 붙이려면 그 연결이 먼저 업로드되어 있어야 합니다."""
    ensure_participant(conn, participant_id)
    if _check_owner(conn, "game_results", "game_result_id", body.game_result_id, participant_id):
        return Saved(id=body.game_result_id, duplicate=True)
    values = body.model_dump()
    values["detail"] = json.dumps(values["detail"]) if values["detail"] is not None else None
    try:
        conn.execute(
            f"insert into game_results (participant_id, source, {GAME_COLUMNS})"
            f" values (%s, %s, {', '.join(['%s'] * len(values))})",
            (participant_id, settings.data_source, *values.values()),
        )
    except DB_INPUT_ERRORS as error:
        raise _db_errors_to_422(error) from error
    return Saved(id=body.game_result_id, duplicate=False)


def list_game_results(
    participant_id: ParticipantId, conn: Conn,
    game: Literal["drum", "fishing", "cycling"] | None = None,
    limit: int = Query(10, ge=1, le=100),
) -> list[GameResult]:
    """API-13 게임 결과 최근 것부터 (지난 기록 표시용)."""
    rows = conn.execute(
        f"select {GAME_COLUMNS} from game_results"
        " where participant_id = %s and source = %s and (%s::text is null or game = %s)"
        " order by ended_at desc limit %s",
        (participant_id, settings.data_source, game, game, limit),
    ).fetchall()
    return [GameResult(**row) for row in rows]
