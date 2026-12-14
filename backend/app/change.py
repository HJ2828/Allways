"""S-04 변화: 오늘 ↔ 고른 날 비교 (기능명세서 REQ-05.3 v2.5 "S-04 = 오늘 ↔ 고른 날 비교").

- 지표는 평지 걷기 유효 걸음으로 계산합니다 (VW-02 usual_metrics_by_day, 평소 계산과 같은 재료).
- 비교할 수 있는 날 = 그날 평지 걷기 유효 걸음이 좌우 각 40걸음 이상 (S-04b "좌우 각 40걸음 넘게").
- 달라졌다고 보는 기준은 API-01 특징과 같은 config.json change.thresholds (출발값).
- 문장은 "{고른 날}보다 …" (REQ-05.3), 금지 표현 검사 (REQ-07.1)는 sentences.py가 합니다.
"""

from datetime import date, timedelta
from typing import Literal

import psycopg
from fastapi import APIRouter, Query
from pydantic import BaseModel

from . import sentences
from .config import settings
from .auth import AccessError
from .db import Conn
from .participant_access import AuthorizedParticipant, Participant

router = APIRouter()

WEEKDAY = "월화수목금토일"
# 화면 지표 id ↔ 계산 지표 이름. 순서는 sentences.CHANGE_THRESHOLDS와 같음 (좌우 차이 → 분당 걸음 → 리듬 → 착지)
METRIC_IDS = {
    "contact_asymmetry_percent": "contact-time",
    "steps_per_minute": "cadence",
    "step_interval_variation_percent": "rhythm",
    "heel_strike_percent": "first-contact",
}
TITLES = {"contact-time": "두 발을 디딘 시간", "rhythm": "걸음의 리듬", "cadence": "분당 걸음 수",
          "first-contact": "먼저 닿는 곳"}
HEADLINE_SUBJECT = {"contact-time": "두 발을 디딘 시간이", "rhythm": "걸음의 리듬이", "cadence": "분당 걸음 수가",
                    "first-contact": "먼저 닿는 곳이"}
NEXT_STEP = "오늘은 평소 걷는 길로 편하게 걸어 보세요."
RHYTHM_DESCRIPTION = "걸음 사이의 시간 간격을 두 날의 물결로 겹쳐 봐요."

Status = Literal["collecting", "similar", "changed"]


def comparable_steps() -> int:
    return settings.rules["change"]["comparable_steps_per_side"]


# ---------------------------------------------------------------- 날 이름 (한국어)
def has_batchim(word: str) -> bool:
    code = ord(word[-1]) - 0xAC00
    if 0 <= code < 11172:
        return code % 28 != 0
    return word[-1] in "0136789"  # 숫자로 끝나면 읽는 소리 기준 (영·일·삼·육·칠·팔·구)


def with_and(word: str) -> str:
    return word + ("과" if has_batchim(word) else "와")


def with_topic(word: str) -> str:
    return word + ("은" if has_batchim(word) else "는")


def month_day(d: date) -> str:
    return f"{d.month}월 {d.day}일"


def day_label(d: date, today: date) -> str:
    """S-04d 목록 이름. 예: '어제 · 12월 3일(목)', '12월 2일(수)'"""
    text = f"{month_day(d)}({WEEKDAY[d.weekday()]})"
    return f"어제 · {text}" if d == today - timedelta(days=1) else text


def day_name(d: date, today: date) -> str:
    """문장 안에서 부르는 말. 예: '어제', '12월 2일'"""
    return "어제" if d == today - timedelta(days=1) else month_day(d)


# ---------------------------------------------------------------- 읽기
def metrics_by_day(conn: psycopg.Connection, participant: Participant, days: list[date]) -> dict[date, dict]:
    rows = conn.execute(
        "select local_date as walk_date, steps_left, steps_right,"
        " stance_l_ms/1000 as stance_left_sec, stance_r_ms/1000 as stance_right_sec,"
        " stance_asym_pct as contact_asymmetry_percent, cadence as steps_per_minute,"
        " cycle_cv as step_interval_variation_percent, heel_strike_pct as heel_strike_percent"
        " from public.daily_metrics where participant_id = %s and source = %s and local_date = any(%s)",
        (participant.participant_id, participant.source, days),
    ).fetchall()
    return {r["walk_date"]: {k: (float(v) if v is not None and k not in ("walk_date",) else v)
                             for k, v in r.items()} for r in rows}


def is_comparable(m: dict | None) -> bool:
    need = comparable_steps()
    return bool(m) and m["steps_left"] >= need and m["steps_right"] >= need


def amounts(conn: psycopg.Connection, participant: Participant, days: list[date]) -> dict[date, dict]:
    rows = conn.execute(
        "select local_date as walk_date, (steps_left+steps_right)::bigint as steps,"
        " round(estimated_walk_ms::numeric/60000)::bigint as walk_minutes from public.daily_metrics"
        " where participant_id = %s and source = %s and local_date = any(%s)",
        (participant.participant_id, participant.source, days),
    ).fetchall()
    return {r["walk_date"]: r for r in rows}


def seoul_today(conn: psycopg.Connection) -> date:
    return conn.execute("select (now() at time zone 'Asia/Seoul')::date as d").fetchone()["d"]


# ---------------------------------------------------------------- S-04d 비교할 날 목록
class CompareDay(BaseModel):
    date: date
    label: str
    comparable: bool
    steps: int | None
    walk_minutes: int | None


def walked_days_before(conn, participant: Participant, before: date, limit: int) -> list[date]:
    rows = conn.execute(
        "select local_date as walk_date from public.daily_metrics where participant_id = %s and source = %s"
        " and local_date < %s and steps_left+steps_right>0 order by local_date desc limit %s",
        (participant.participant_id, participant.source, before, limit),
    ).fetchall()
    return [r["walk_date"] for r in rows]


def comparison_day(conn: Conn, participant: Participant, requested: date | None) -> date:
    if participant.participant_type == "visitor":
        raise AccessError(403, "change_unavailable", "체험자에게는 변화 비교가 제공되지 않습니다.")
    current = seoul_today(conn)
    day = requested or current
    if day <= date.min or day > current:
        raise AccessError(422, "invalid_date_range", "비교 날짜를 확인해 주세요.")
    return day


@router.get("/api/participants/{participant_id}/change/days")
def compare_days(
    participant: AuthorizedParticipant, conn: Conn,
    on: date | None = Query(None, alias="date"),
    before: date | None = None,
    limit: int = Query(7, ge=1, le=60),
) -> list[CompareDay]:
    """API-14 비교할 날 목록 (S-04d). 기록이 있는 날만, 최근 날부터. before보다 이전 날만 (더 보기)."""
    today = comparison_day(conn, participant, on)
    days = walked_days_before(conn, participant, min(before or today, today), limit)
    metrics = metrics_by_day(conn, participant, days)
    amount = amounts(conn, participant, days)
    out = []
    for d in days:
        ok = is_comparable(metrics.get(d))
        out.append(CompareDay(date=d, label=day_label(d, today), comparable=ok,
                              steps=amount[d]["steps"] if ok else None,
                              walk_minutes=amount[d]["walk_minutes"] if ok else None))
    return out


# ---------------------------------------------------------------- S-04a · S-04e 변화 안내
class Bar(BaseModel):
    value: float
    label: str


class ChangeItem(BaseModel):
    id: str
    summary: str
    detail: str
    bar_max: float
    before: Bar
    after: Bar


class Metric(BaseModel):
    id: str
    title: str
    status: Status


class Progress(BaseModel):
    left_steps: int
    right_steps: int
    required_steps: int


class ChangeOverview(BaseModel):
    kind: Literal["empty", "collecting", "changed", "similar"]
    required_steps: int | None = None  # empty
    compare_date_iso: date | None = None
    compare_day: str | None = None  # 예: "어제"
    compare_date: str | None = None  # 예: "12월 3일(목)"
    progress: Progress | None = None  # collecting
    changes: list[ChangeItem] | None = None  # changed
    metrics: list[Metric] | None = None
    next_step: str | None = None  # changed


def bar(metric: str, value: float) -> Bar:
    if metric == "contact_asymmetry_percent":
        return Bar(value=round(abs(value), 1), label=f"차이 {round(abs(value))}%")
    if metric == "steps_per_minute":
        return Bar(value=round(value), label=f"{round(value)}걸음")
    if metric == "step_interval_variation_percent":
        return Bar(value=round(value, 1), label=f"변동 {round(value)}%")
    return Bar(value=round(value), label=f"뒤꿈치 {round(value)}%")


BAR_MAX = {"contact_asymmetry_percent": 15, "steps_per_minute": 144,
           "step_interval_variation_percent": 15, "heel_strike_percent": 100}
DETAIL = {"contact_asymmetry_percent": "두 발을 디딘 시간 · 좌우 차이", "steps_per_minute": "분당 걸음 수",
          "step_interval_variation_percent": "걸음 간격 · 변동", "heel_strike_percent": "먼저 닿는 곳 · 뒤꿈치 비율"}


@router.get("/api/participants/{participant_id}/change")
def change_overview(
    participant: AuthorizedParticipant, conn: Conn,
    on: date | None = Query(None, alias="date"),
    compare_date: date | None = None,
) -> ChangeOverview:
    """API-15 오늘 ↔ 고른 날 (기본: 어제)."""
    today = comparison_day(conn, participant, on)
    base_day = compare_date or (today - timedelta(days=1))
    if base_day >= today:
        raise AccessError(422, "invalid_date_range", "비교 날짜를 확인해 주세요.")
    m = metrics_by_day(conn, participant, [base_day, today])
    if not is_comparable(m.get(base_day)):
        return ChangeOverview(kind="empty", required_steps=comparable_steps())
    base, now = m[base_day], m.get(today)
    names = dict(compare_date_iso=base_day, compare_day=day_name(base_day, today),
                 compare_date=day_label(base_day, today).removeprefix("어제 · "))
    if not is_comparable(now):
        need = comparable_steps()
        return ChangeOverview(
            kind="collecting", **names,
            progress=Progress(left_steps=int(now["steps_left"]) if now else 0,
                              right_steps=int(now["steps_right"]) if now else 0, required_steps=need),
            metrics=[Metric(id=i, title=TITLES[i], status="collecting") for i in METRIC_IDS.values()],
        )

    changes, similar = [], []
    for metric, mid in METRIC_IDS.items():
        if now.get(metric) is None or base.get(metric) is None:
            similar.append(Metric(id=mid, title=TITLES[mid], status="collecting"))
            continue
        change = sentences.direction(metric, now[metric], base[metric])
        if not change:
            similar.append(Metric(id=mid, title=TITLES[mid], status="similar"))
            continue
        before, after = bar(metric, base[metric]), bar(metric, now[metric])
        changes.append(ChangeItem(
            id=mid, summary=sentences.change_sentence(metric, change, names["compare_day"]), detail=DETAIL[metric],
            bar_max=max(BAR_MAX[metric], before.value, after.value), before=before, after=after,
        ))
    if changes:
        return ChangeOverview(kind="changed", **names, changes=changes, metrics=similar,
                              next_step=sentences.safe(NEXT_STEP))
    if all(metric.status == "collecting" for metric in similar):
        return ChangeOverview(kind="collecting", **names, metrics=similar)
    return ChangeOverview(kind="similar", **names, metrics=similar)


# ---------------------------------------------------------------- S-04c 세부 분석
class DetailDay(BaseModel):
    date: date
    title: str
    name: str
    short: str


class ContactSide(BaseModel):
    left_sec: float | None
    right_sec: float | None
    asymmetry_percent: float | None


class RhythmSide(BaseModel):
    average_sec: float | None
    variation_percent: float | None


class Amount(BaseModel):
    steps: int | None
    walk_minutes: int | None


class ChangeDetail(BaseModel):
    kind: Literal["detail"] = "detail"
    before: DetailDay
    after: DetailDay
    headline: str
    contact_time: dict
    rhythm: dict
    first_contact: dict
    cadence: dict
    amount: dict


def detail_day(d: date, today: date) -> DetailDay:
    if d == today:
        return DetailDay(date=d, title=f"오늘 · {month_day(d)}", name="오늘", short="오늘")
    return DetailDay(date=d, title=f"{month_day(d)}({WEEKDAY[d.weekday()]})", name=month_day(d),
                     short=f"{d.month}. {d.day}")


def _r(x, n):
    return round(x, n) if x is not None else None


def leaning(asym: float | None) -> str:
    if asym is None:
        return "기록이 모자랐"
    if abs(asym) < sentences.OBSERVATION_ASYMMETRY_MIN:
        return "두 발이 비슷했"
    return "왼발을 더 오래 디뎠" if asym > 0 else "오른발을 더 오래 디뎠"


@router.get("/api/participants/{participant_id}/change/detail")
def change_detail(
    participant: AuthorizedParticipant, conn: Conn,
    on: date | None = Query(None, alias="date"),
    before: date | None = None,
    after: date | None = None,
) -> ChangeDetail:
    """API-16 두 날 견주기 (S-04c). 기본: 이후 = 오늘, 이전 = 어제."""
    today = comparison_day(conn, participant, on)
    after_day = after or today
    if after_day <= date.min or after_day > today or (before is not None and before >= after_day):
        raise AccessError(422, "invalid_date_range", "비교 날짜를 확인해 주세요.")
    before_day = before or after_day - timedelta(days=1)
    m = metrics_by_day(conn, participant, [before_day, after_day])
    a = amounts(conn, participant, [before_day, after_day])
    b, f = m.get(before_day) or {}, m.get(after_day) or {}
    ready = is_comparable(m.get(before_day)) and is_comparable(m.get(after_day))

    def status(metric) -> Status:
        if not ready or b.get(metric) is None or f.get(metric) is None:
            return "collecting"
        return "changed" if sentences.direction(metric, f[metric], b[metric]) else "similar"

    bd, ad = detail_day(before_day, today), detail_day(after_day, today)
    first = next((mid for metric, mid in METRIC_IDS.items() if status(metric) == "changed"), None)
    has_comparison = any(status(metric) != "collecting" for metric in METRIC_IDS)
    headline = (f"{with_and(bd.name)} {HEADLINE_SUBJECT[first]} 달라졌어요." if first
                else f"{with_and(bd.name)} 걸음이 비슷해요." if has_comparison
                else "두 날을 비교하려면 걸음을 더 모아야 해요.")

    def spm_to_interval(spm):
        return _r(60 / spm, 2) if spm else None

    return ChangeDetail(
        before=bd, after=ad, headline=sentences.safe(headline),
        contact_time={
            "status": status("contact_asymmetry_percent"),
            "description": sentences.safe(
                f"그날은 {leaning(b.get('contact_asymmetry_percent'))}고, "
                f"{with_topic(ad.name)} {leaning(f.get('contact_asymmetry_percent'))}어요."),
            "before": ContactSide(left_sec=_r(b.get("stance_left_sec"), 2), right_sec=_r(b.get("stance_right_sec"), 2),
                                  asymmetry_percent=_r(abs(b["contact_asymmetry_percent"]), 0)
                                  if b.get("contact_asymmetry_percent") is not None else None),
            "after": ContactSide(left_sec=_r(f.get("stance_left_sec"), 2), right_sec=_r(f.get("stance_right_sec"), 2),
                                 asymmetry_percent=_r(abs(f["contact_asymmetry_percent"]), 0)
                                 if f.get("contact_asymmetry_percent") is not None else None),
        },
        rhythm={
            "status": status("step_interval_variation_percent"),
            "description": RHYTHM_DESCRIPTION,
            "before": RhythmSide(average_sec=spm_to_interval(b.get("steps_per_minute")),
                                 variation_percent=_r(b.get("step_interval_variation_percent"), 0)),
            "after": RhythmSide(average_sec=spm_to_interval(f.get("steps_per_minute")),
                                variation_percent=_r(f.get("step_interval_variation_percent"), 0)),
        },
        first_contact={
            "status": status("heel_strike_percent"),
            "before": {"heel_percent": _r(b.get("heel_strike_percent"), 0)},
            "after": {"heel_percent": _r(f.get("heel_strike_percent"), 0)},
        },
        cadence={
            "status": status("steps_per_minute"),
            "before": {"steps_per_minute": _r(b.get("steps_per_minute"), 0)},
            "after": {"steps_per_minute": _r(f.get("steps_per_minute"), 0)},
        },
        amount={
            "before": Amount(steps=a.get(before_day, {}).get("steps"), walk_minutes=a.get(before_day, {}).get("walk_minutes")),
            "after": Amount(steps=a.get(after_day, {}).get("steps"), walk_minutes=a.get(after_day, {}).get("walk_minutes")),
        },
    )
