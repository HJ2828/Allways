"""보행 AI 모델 하루 분석 결과 업로드와 조회 (FR-AD-402·403, NFR-AN-002·003).

- POST /api/participants/{id}/ai-analysis/runs : 하루 CSV를 모델로 분석한 결과 1건(걸음 수 + 지표별 n·합·제곱합)을 저장합니다.
- GET  /api/participants/{id}/ai-analysis?date= : 그날 가장 최근 실행의 요약. 없으면 null.
- 원시값(걸음 하나하나의 값, 프레임, CSV 내용)을 받는 필드는 없습니다. 받는 것은 지표별 n·합·제곱합뿐이고,
  평균은 읽을 때 합 ÷ n으로 계산합니다.
- rule_steps_left/right는 클라이언트가 보내지 않습니다. 서버가 그날(한국 날짜) 유효 걸음 수(daily_metrics)로 채웁니다.
  event_method 'rule'은 앱 규칙(frontend/src/ble/steps.js)을 뜻합니다.
- 같은 client_run_id를 다시 보내면 내용이 같을 때만 200 + duplicate:true, 다르면 409. 같은 입력(참여자·날짜·CSV 해시·모델 버전)을
  다른 client_run_id로 보내도 409입니다. runs와 metrics는 한 트랜잭션입니다.
- 체험자는 403 (FR-UU-407). 가명이 본인 것이 아니면 다른 API와 같이 404입니다.
- DB 런타임 역할은 이 테이블에 INSERT·SELECT만 갖습니다. 이 모듈은 수정·삭제를 하지 않습니다.
"""
import struct
from datetime import date, datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal
from uuid import UUID

import psycopg
from fastapi import Query, Response
from pydantic import (AfterValidator, AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field,
                      StringConstraints, model_validator)
from psycopg.types.json import Jsonb

from .auth import AccessError
from .db import Conn
from .participant_access import AuthorizedParticipant, router

# 올릴 수 있는 지표 (FR-AD-403). 이름이 다르면 422.
METRICS = ("stance_ms", "swing_ms", "stride_ms", "cadence_spm", "heel_strike")
MAX_N = 10_000_000

Utc = Annotated[AwareDatetime, AfterValidator(lambda value: value.astimezone(timezone.utc))]
Steps = Annotated[int, Field(strict=True, ge=0, le=2147483647)]
Version = Annotated[str, StringConstraints(min_length=1, max_length=40)]
Sha = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]


def f32(value):
    """real(32비트)로 저장된 값과 보낸 값을 같은 정밀도로 맞춰 비교하기 위함."""
    return None if value is None else struct.unpack("!f", struct.pack("!f", value))[0]


def to_float(value):
    """JSON 정수도 실수로 받습니다 (true/false·문자열은 거부)."""
    return float(value) if isinstance(value, int) and not isinstance(value, bool) else value


Number = Annotated[float, BeforeValidator(to_float), Field(strict=True, allow_inf_nan=False)]
Share = Annotated[float, BeforeValidator(to_float), Field(strict=True, ge=0, le=1, allow_inf_nan=False),
                  AfterValidator(lambda value: struct.unpack("!f", struct.pack("!f", value))[0])]  # real(32비트)로 맞춤
Warning = Annotated[str, StringConstraints(min_length=1, max_length=200)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class MetricIn(Input):
    metric: Literal["stance_ms", "swing_ms", "stride_ms", "cadence_spm", "heel_strike"]
    side: Literal["L", "R", "B"]
    n: Annotated[int, Field(strict=True, ge=0, le=MAX_N)]
    sum_value: Number
    sumsq_value: Number

    @model_validator(mode="after")
    def consistent(self):
        # 값이 모두 0 이상인 지표들이므로 합·제곱합도 0 이상이고, (합)² ≤ n × 제곱합이어야 합니다 (코시-슈바르츠).
        if self.sum_value < 0 or self.sumsq_value < 0:
            raise ValueError("negative")
        if self.n == 0:
            if self.sum_value != 0 or self.sumsq_value != 0:
                raise ValueError("empty metric must be zero")
        elif self.sum_value ** 2 > self.n * self.sumsq_value * (1 + 1e-9) + 1e-9:
            raise ValueError("sum and sum of squares disagree")
        if self.metric == "heel_strike" and (self.sum_value > self.n or abs(self.sumsq_value - self.sum_value) > 1e-9):
            raise ValueError("heel_strike is 0/1")  # 값이 0 또는 1이면 합 = 제곱합 ≤ n
        return self


class RunIn(Input):
    client_run_id: UUID
    local_date: date
    source_csv_sha256: Sha
    model_a_version: Version
    model_b_version: Version
    event_method_left: Literal["model", "rule"]
    event_method_right: Literal["model", "rule"]
    model_steps_left: Steps
    model_steps_right: Steps
    walking_share: Share | None = None
    warnings: list[Warning] = Field(default_factory=list, max_length=20)
    analyzed_at: Utc
    metrics: list[MetricIn] = Field(max_length=len(METRICS) * 3)

    @model_validator(mode="after")
    def unique_metrics(self):
        keys = [(m.metric, m.side) for m in self.metrics]
        if len(set(keys)) != len(keys):
            raise ValueError("duplicate metric")
        return self


class RunResult(BaseModel):
    client_run_id: UUID
    duplicate: bool
    rule_steps_left: int
    rule_steps_right: int


class MetricMean(BaseModel):
    metric: str
    side: str
    n: int
    mean: float | None  # 합 ÷ n (n이 0이면 null), 소수 셋째 자리


class AiAnalysisSummary(BaseModel):
    client_run_id: UUID
    local_date: date
    analyzed_at: datetime
    model_a_version: str
    model_b_version: str
    event_method_left: str
    event_method_right: str
    rule_steps_left: int
    rule_steps_right: int
    model_steps_left: int
    model_steps_right: int
    rule_steps: int
    model_steps: int
    walking_share: float | None
    warnings: list[str]
    metrics: list[MetricMean]


# ---------------------------------------------------------------- 도우미
def require_member(participant) -> None:
    if participant.participant_type == "visitor":
        raise AccessError(403, "ai_analysis_unavailable", "이 기능은 사용할 수 없어요.")


def conflict() -> AccessError:
    return AccessError(409, "payload_conflict", "기존 기록과 업로드 값이 일치하지 않습니다.")


def invalid() -> AccessError:
    return AccessError(422, "invalid_ai_analysis", "분석 결과의 값을 확인해 주세요.")


def mean_of(total: float, n: int) -> float | None:
    if not n:
        return None
    return float(Decimal(str(total / n)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP))


def rule_steps(conn, participant, day: date) -> tuple[int, int]:
    """그날(한국 날짜) 유효 걸음 수. 서버 집계(daily_metrics)에서만 읽습니다."""
    row = conn.execute(
        "SELECT steps_left::int AS l, steps_right::int AS r FROM public.daily_metrics"
        " WHERE participant_id=%s AND source=%s AND local_date=%s",
        (participant.participant_id, participant.source, day),
    ).fetchone()
    return (row["l"], row["r"]) if row else (0, 0)


def stored_metrics(conn, run_ids: list[int]) -> dict[int, list[dict]]:
    out: dict[int, list[dict]] = {run_id: [] for run_id in run_ids}
    rows = conn.execute(
        "SELECT run_id, metric, side, n, sum_value, sumsq_value FROM public.ai_analysis_metrics"
        " WHERE run_id = ANY(%s) ORDER BY run_id, metric, side", (run_ids,),
    ).fetchall()
    for row in rows:
        out[row["run_id"]].append(row)
    return out


def summaries_for(conn, participant, days: list[date]) -> dict[date, AiAnalysisSummary | None]:
    """날짜마다 가장 최근 실행(analyzed_at, run_id 순)의 요약. 없으면 None."""
    runs = conn.execute(
        """SELECT DISTINCT ON (local_date) *
           FROM public.ai_analysis_runs WHERE participant_id=%s AND local_date = ANY(%s)
           ORDER BY local_date, analyzed_at DESC, run_id DESC""",
        (participant.participant_id, days),
    ).fetchall()
    metrics = stored_metrics(conn, [run["run_id"] for run in runs])
    result: dict[date, AiAnalysisSummary | None] = {day: None for day in days}
    for run in runs:
        result[run["local_date"]] = AiAnalysisSummary(
            client_run_id=run["client_run_id"], local_date=run["local_date"], analyzed_at=run["analyzed_at"],
            model_a_version=run["model_a_version"], model_b_version=run["model_b_version"],
            event_method_left=run["event_method_left"], event_method_right=run["event_method_right"],
            rule_steps_left=run["rule_steps_left"], rule_steps_right=run["rule_steps_right"],
            model_steps_left=run["model_steps_left"], model_steps_right=run["model_steps_right"],
            rule_steps=run["rule_steps_left"] + run["rule_steps_right"],
            model_steps=run["model_steps_left"] + run["model_steps_right"],
            walking_share=None if run["walking_share"] is None else round(run["walking_share"], 4),
            warnings=run["warnings"] or [],
            metrics=[MetricMean(metric=m["metric"], side=m["side"], n=m["n"], mean=mean_of(m["sum_value"], m["n"]))
                     for m in metrics[run["run_id"]]],
        )
    return result


def same_content(run: dict, stored: list[dict], body: RunIn) -> bool:
    """이미 저장된 실행과 보낸 내용이 같은지. rule_steps는 서버가 채운 값이라 비교하지 않습니다."""
    scalars = ("local_date", "source_csv_sha256", "model_a_version", "model_b_version", "event_method_left",
               "event_method_right", "model_steps_left", "model_steps_right", "walking_share", "analyzed_at")
    if any(run[key] != getattr(body, key) for key in scalars if key != "walking_share"):
        return False
    if f32(run["walking_share"]) != f32(body.walking_share):
        return False
    if (run["warnings"] or []) != body.warnings:
        return False
    old = {(m["metric"], m["side"]): (m["n"], m["sum_value"], m["sumsq_value"]) for m in stored}
    new = {(m.metric, m.side): (m.n, m.sum_value, m.sumsq_value) for m in body.metrics}
    return old == new


# ---------------------------------------------------------------- API
@router.post("/api/participants/{participant_id}/ai-analysis/runs")
def upload_run(body: RunIn, participant: AuthorizedParticipant, conn: Conn, response: Response) -> RunResult:
    response.headers["Cache-Control"] = "no-store"
    require_member(participant)
    today = conn.execute("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date AS day").fetchone()["day"]
    if body.local_date > today:
        raise AccessError(422, "future_date", "오늘까지의 날짜를 골라 주세요.")

    previous = conn.execute(
        "SELECT * FROM public.ai_analysis_runs WHERE client_run_id=%s", (body.client_run_id,)
    ).fetchone()
    if previous is not None:
        if previous["participant_id"] != participant.participant_id:
            raise conflict()  # 남의 실행 ID는 존재 여부도 알려 주지 않습니다
        if not same_content(previous, stored_metrics(conn, [previous["run_id"]])[previous["run_id"]], body):
            raise conflict()
        return RunResult(client_run_id=body.client_run_id, duplicate=True,
                         rule_steps_left=previous["rule_steps_left"], rule_steps_right=previous["rule_steps_right"])

    left, right = rule_steps(conn, participant, body.local_date)
    try:
        with conn.transaction():  # 저장점: 실패해도 바깥 트랜잭션의 오류 처리를 위해
            run = conn.execute(
                """INSERT INTO public.ai_analysis_runs(client_run_id, participant_id, local_date, source_csv_sha256,
                       model_a_version, model_b_version, event_method_left, event_method_right,
                       rule_steps_left, rule_steps_right, model_steps_left, model_steps_right,
                       walking_share, warnings, analyzed_at)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING run_id""",
                (body.client_run_id, participant.participant_id, body.local_date, body.source_csv_sha256,
                 body.model_a_version, body.model_b_version, body.event_method_left, body.event_method_right,
                 left, right, body.model_steps_left, body.model_steps_right,
                 body.walking_share, Jsonb(body.warnings), body.analyzed_at),
            ).fetchone()
            for m in body.metrics:
                conn.execute(
                    "INSERT INTO public.ai_analysis_metrics(run_id, metric, side, n, sum_value, sumsq_value)"
                    " VALUES (%s,%s,%s,%s,%s,%s)",
                    (run["run_id"], m.metric, m.side, m.n, m.sum_value, m.sumsq_value),
                )
    except psycopg.errors.UniqueViolation as error:
        raise conflict() from error  # 같은 입력을 다른 client_run_id로 보낸 경우 (uq_ai_run_input)
    except (psycopg.IntegrityError, psycopg.errors.RaiseException, psycopg.errors.NumericValueOutOfRange) as error:
        raise invalid() from error
    return RunResult(client_run_id=body.client_run_id, duplicate=False, rule_steps_left=left, rule_steps_right=right)


@router.get("/api/participants/{participant_id}/ai-analysis")
def get_ai_analysis(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    local_date: Annotated[date, Query(alias="date")],
) -> AiAnalysisSummary | None:
    """그날 가장 최근 실행의 요약. 없으면 null."""
    response.headers["Cache-Control"] = "no-store"
    require_member(participant)
    return summaries_for(conn, participant, [local_date])[local_date]
