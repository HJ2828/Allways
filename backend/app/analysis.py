"""S-04 AI분석 화면: 날짜 목록과 두 날 비교 (FR-AD-501, FR-UU-500·501·505~508).

- 모든 값은 v5.2 집계(daily_metrics · hourly_agg · hourly_walk_time)에서 읽습니다. 이 집계는 이미 일상 걷기
  (measurement_context='daily_walk')만 모으므로 여기서 다시 거르지 않습니다.
- 체험자(visitor)는 403 analysis_unavailable (FR-UU-407: 체험자 분석 기록은 만들지 않음).
- AI 요약은 이 응답에 넣지 않고 analysis/compare/summary, analysis/daily가 따로 돌려줍니다 (FR-AD-505, NFR-TS-020: 숫자 카드가 AI 때문에 늦어지지 않게).
  ai_analysis(보행 AI 모델)는 compare 응답에서 두 날짜의 최근 실행 요약(a, b)입니다. 둘 다 없으면 null (ai_analysis.py).
"""
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from fastapi import Query, Response
from pydantic import BaseModel

from . import ai_analysis, ai_summary, sentences
from .auth import AccessError
from .config import settings
from .db import Conn
from .participant_access import AuthorizedParticipant, router
from .today_walk import today_walk


# ---------------------------------------------------------------- 응답 형식 (JSON 이름은 snake_case)
class WalkedDay(BaseModel):
    date: date
    steps: int
    walk_minutes: int | None


class WalkedDays(BaseModel):
    days: list[WalkedDay]


class CompareDay(BaseModel):
    date: date
    steps: int
    walk_minutes: int | None
    heel_strike_pct: float | None
    strike_n: int
    steps_left: int
    steps_right: int
    comparable: bool  # 좌우 각 40걸음 이상 (config.json change.comparable_steps_per_side)


class HourAmount(BaseModel):
    steps: int
    walk_minutes: float | None  # 관측 없음은 null (소수 첫째 자리)


class HourlyRow(BaseModel):
    hour: int
    a: HourAmount
    b: HourAmount


class HourRhythm(BaseModel):
    stance_left_sec: float | None
    stance_right_sec: float | None
    beat_interval_sec: float | None  # 왼발·오른발이 번갈아 닿는 간격


class RhythmRow(BaseModel):
    hour: int
    a: HourRhythm
    b: HourRhythm


class Headlines(BaseModel):
    amount: str
    strike: str
    rhythm: str


class Compare(BaseModel):
    """숫자 카드용 응답. AI 요약은 포함하지 않습니다 (요약은 별도 요청: analysis/compare/summary)."""
    days: list[CompareDay]
    hourly: list[HourlyRow]
    rhythm: list[RhythmRow]
    headlines: Headlines
    ai_analysis: dict | None = None  # 보행 AI 모델 하루 분석: {"a": 요약|null, "b": 요약|null}, 둘 다 없으면 null


# ---------------------------------------------------------------- 도우미
def seoul_today(conn: Conn) -> date:
    return conn.execute("SELECT (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date AS day").fetchone()["day"]


def round_to(value, places: int) -> float | None:
    """사사오입(0.5는 올림). 값이 없으면 None."""
    if value is None:
        return None
    return float(Decimal(str(value)).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP))


def require_member(participant) -> None:
    if participant.participant_type == "visitor":
        raise AccessError(403, "analysis_unavailable", "이 기능은 사용할 수 없어요.")


# ---------------------------------------------------------------- 날짜 목록
@router.get("/api/participants/{participant_id}/analysis/days")
def analysis_days(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    limit: Annotated[int, Query(ge=1, le=60)] = 30,
) -> WalkedDays:
    """오늘(서울)부터 거꾸로, 걸음이 있는 날만."""
    require_member(participant)
    rows = conn.execute(
        """SELECT local_date AS date, (steps_left + steps_right)::int AS steps,
                  round(estimated_walk_ms::numeric / 60000)::int AS walk_minutes
           FROM public.daily_metrics
           WHERE participant_id=%s AND source=%s AND steps_left + steps_right > 0 AND local_date <= %s
           ORDER BY local_date DESC LIMIT %s""",
        (participant.participant_id, participant.source, seoul_today(conn), limit),
    ).fetchall()
    response.headers["Cache-Control"] = "no-store"
    return WalkedDays(days=[WalkedDay.model_validate(row) for row in rows])


# ---------------------------------------------------------------- 두 날 비교
def day_rows(conn: Conn, participant, dates: list[date]) -> dict[date, dict]:
    rows = conn.execute(
        """SELECT local_date, steps_left::int, steps_right::int, strike_n::int, heel_strike_pct,
                  estimated_walk_ms, stance_asym_pct, stance_l_ms, stance_r_ms, stride_n, stride_sum_ms
           FROM public.daily_metrics WHERE participant_id=%s AND source=%s AND local_date = ANY(%s)""",
        (participant.participant_id, participant.source, dates),
    ).fetchall()
    return {row["local_date"]: row for row in rows}


def hour_rows(conn: Conn, participant, dates: list[date]) -> dict[tuple[date, int], dict]:
    """(날짜, 시) → 걸음·지지 시간·걸음 간격 합. 걸은 시간은 hourly_walk_time(양발 중복 보정)에서 가져옵니다."""
    rows = conn.execute(
        """WITH agg AS (
               SELECT h.local_date, h.hour_of_day::int AS hour,
                      sum(h.valid_count)::int AS steps,
                      sum(h.stance_n) FILTER (WHERE h.side='L') AS stance_left_n,
                      sum(h.stance_sum_ms) FILTER (WHERE h.side='L') AS stance_left_ms,
                      sum(h.stance_n) FILTER (WHERE h.side='R') AS stance_right_n,
                      sum(h.stance_sum_ms) FILTER (WHERE h.side='R') AS stance_right_ms,
                      sum(h.stride_n) AS stride_n, sum(h.stride_total_ms) AS stride_total_ms
               FROM public.hourly_agg h JOIN public.sessions s USING (session_id)
               WHERE s.participant_id=%s AND s.source=%s AND s.measurement_context='daily_walk'
                 AND h.local_date = ANY(%s)
               GROUP BY h.local_date, h.hour_of_day
           ), walk AS (
               SELECT local_date, hour_of_day::int AS hour, sum(estimated_walk_ms) AS walk_ms
               FROM public.hourly_walk_time WHERE participant_id=%s AND source=%s AND local_date = ANY(%s)
               GROUP BY local_date, hour_of_day
           )
           SELECT * FROM agg FULL JOIN walk USING (local_date, hour)""",
        (participant.participant_id, participant.source, dates) * 2,
    ).fetchall()
    return {(row["local_date"], row["hour"]): row for row in rows}


def per(total, count, divisor: float) -> float | None:
    return None if not count else float(total) / float(count) / divisor / 1000


def check_compare_dates(conn: Conn, date_a: date, date_b: date) -> None:
    if date_a == date_b:
        raise AccessError(422, "same_dates", "서로 다른 두 날을 골라 주세요.")
    today = seoul_today(conn)
    if date_a > today or date_b > today:
        raise AccessError(422, "future_date", "오늘까지의 날짜를 골라 주세요.")


@router.get("/api/participants/{participant_id}/analysis/compare",
            description="숫자 카드용입니다. AI 요약은 포함하지 않으며 별도 요청(analysis/compare/summary)으로 받습니다.")
def analysis_compare(
    participant: AuthorizedParticipant, conn: Conn, response: Response, date_a: date, date_b: date,
) -> Compare:
    require_member(participant)
    check_compare_dates(conn, date_a, date_b)
    dates = [date_a, date_b]
    metrics = day_rows(conn, participant, dates)
    minimum = settings.rules["change"]["comparable_steps_per_side"]
    days = []
    for day in dates:
        row = metrics.get(day) or {}
        left, right = row.get("steps_left") or 0, row.get("steps_right") or 0
        walk_ms = row.get("estimated_walk_ms")
        days.append(CompareDay(
            date=day, steps=left + right,
            walk_minutes=None if walk_ms is None else int(Decimal(str(walk_ms / 60000)).quantize(Decimal(1), ROUND_HALF_UP)),
            heel_strike_pct=round_to(row.get("heel_strike_pct"), 1),
            strike_n=row.get("strike_n") or 0, steps_left=left, steps_right=right,
            comparable=left >= minimum and right >= minimum,
        ))

    hours = hour_rows(conn, participant, dates)
    hourly, rhythm = [], []
    for hour in range(24):
        amounts, beats = [], []
        for day in dates:
            row = hours.get((day, hour)) or {}
            walk_ms = row.get("walk_ms")
            amounts.append(HourAmount(
                steps=row.get("steps") or 0,
                walk_minutes=None if walk_ms is None else round_to(walk_ms / 60000, 1),
            ))
            beats.append(HourRhythm(
                stance_left_sec=round_to(per(row.get("stance_left_ms") or 0, row.get("stance_left_n"), 1), 2),
                stance_right_sec=round_to(per(row.get("stance_right_ms") or 0, row.get("stance_right_n"), 1), 2),
                # 같은 시간 두 발 stride 합 ÷ stride 개수 ÷ 2 (두 발이 번갈아 닿는 간격)
                beat_interval_sec=round_to(per(row.get("stride_total_ms") or 0, row.get("stride_n"), 2), 2),
            ))
        hourly.append(HourlyRow(hour=hour, a=amounts[0], b=amounts[1]))
        rhythm.append(RhythmRow(hour=hour, a=beats[0], b=beats[1]))

    first, second = days
    label_a, label_b = sentences.day_label(date_a), sentences.day_label(date_b)
    if first.comparable and second.comparable and None not in (first.walk_minutes, second.walk_minutes):
        amount = sentences.amount_headline(label_a, label_b, second.walk_minutes - first.walk_minutes,
                                           second.steps - first.steps)
    else:
        amount = sentences.safe(sentences.ANALYSIS_COLLECTING)
    if first.comparable and second.comparable and None not in (first.heel_strike_pct, second.heel_strike_pct):
        strike = sentences.strike_headline(label_a, label_b, first.heel_strike_pct, second.heel_strike_pct)
    else:
        strike = sentences.safe(sentences.ANALYSIS_COLLECTING)
    asym_a = (metrics.get(date_a) or {}).get("stance_asym_pct")
    asym_b = (metrics.get(date_b) or {}).get("stance_asym_pct")
    if first.comparable and second.comparable and asym_a is not None and asym_b is not None:
        rhythm_text = sentences.rhythm_headline(label_a, label_b, float(asym_a), float(asym_b))
    else:
        rhythm_text = sentences.safe(sentences.ANALYSIS_COLLECTING)

    ai = ai_analysis.summaries_for(conn, participant, dates)
    ai_block = None if ai[date_a] is None and ai[date_b] is None else {
        "a": ai[date_a] and ai[date_a].model_dump(mode="json"), "b": ai[date_b] and ai[date_b].model_dump(mode="json")}
    response.headers["Cache-Control"] = "no-store"
    return Compare(days=days, hourly=hourly, rhythm=rhythm,
                   headlines=Headlines(amount=amount, strike=strike, rhythm=rhythm_text), ai_analysis=ai_block)


@router.get("/api/participants/{participant_id}/analysis/compare/summary")
def analysis_compare_summary(
    participant: AuthorizedParticipant, conn: Conn, response: Response, date_a: date, date_b: date,
) -> ai_summary.AiSummary:
    """두 날 AI 요약 2줄. 숫자 카드(analysis/compare)와 따로 불러, AI가 늦어도 카드는 먼저 보입니다."""
    require_member(participant)
    check_compare_dates(conn, date_a, date_b)
    metrics = day_rows(conn, participant, [date_a, date_b])
    minimum = settings.rules["change"]["comparable_steps_per_side"]
    comparable = all((metrics.get(d) or {}).get("steps_left", 0) >= minimum
                     and (metrics.get(d) or {}).get("steps_right", 0) >= minimum for d in (date_a, date_b))
    facts = None
    if comparable:  # 두 날 모두 비교할 만큼 걸음이 모였을 때만 AI에 집계값을 보냅니다
        first, second = (day_facts(d, metrics[d]) for d in (date_a, date_b))
        facts = {"days": [first, second], "diff": compare_diff(first, second)}
    summary, = ai_summary.summaries_for(
        conn, participant.participant_id, [ai_summary.Request("compare", date_a, date_b, facts)])
    response.headers["Cache-Control"] = "no-store"
    return summary


# ---------------------------------------------------------------- AI 요약에 보내는 집계값 · 하루 요약 · 홈 말풍선
def whole(value) -> int | None:
    return None if value is None else int(Decimal(str(value)).quantize(Decimal(1), ROUND_HALF_UP))


def day_facts(day: date, row: dict) -> dict:
    """AI에 보내는 하루 집계값을 화면에 보이는 모양으로 미리 맞춥니다 (AI가 반올림하지 않게).
    날짜 "12월 3일" · 걸음 수/걸은 분/뒤꿈치 착지 %는 정수 · 디딘 시간/박자 간격은 초(소수 둘째 자리)."""
    walk_ms = row.get("estimated_walk_ms")
    return {
        "label": sentences.day_label(day),
        "steps": (row.get("steps_left") or 0) + (row.get("steps_right") or 0),
        "walk_minutes": None if walk_ms is None else whole(walk_ms / 60000),
        "heel_strike_pct": whole(row.get("heel_strike_pct")),
        "stance_left_sec": None if row.get("stance_l_ms") is None else round_to(row["stance_l_ms"] / 1000, 2),
        "stance_right_sec": None if row.get("stance_r_ms") is None else round_to(row["stance_r_ms"] / 1000, 2),
        "beat_interval_sec": round_to(per(row.get("stride_sum_ms") or 0, row.get("stride_n"), 2), 2),
    }


def compare_diff(first: dict, second: dict) -> dict:
    """앞 날(date_a)보다 뒤 날(date_b)이 어떤지: 차이(절댓값)와 방향(up·down·same). 방향은 서버가 정하고 AI는 따르기만 합니다.
    값은 화면 값끼리 뺀 것이라 허용 숫자 집합과 같습니다."""
    def item(key):
        a, b = first.get(key), second.get(key)
        if a is None or b is None:
            return {"value": None, "direction": None}
        return {"value": abs(b - a), "direction": "up" if b > a else "down" if b < a else "same"}
    return {"steps": item("steps"), "walk_minutes": item("walk_minutes"), "heel_strike_pct": item("heel_strike_pct")}


@router.get("/api/participants/{participant_id}/analysis/daily")
def analysis_daily(
    participant: AuthorizedParticipant, conn: Conn, response: Response,
    local_date: Annotated[date | None, Query(alias="date")] = None,
    kind: Annotated[Literal["daily", "home"], Query()] = "daily",
) -> ai_summary.AiSummary:
    """kind=daily: 하루 요약 2줄 (S-08 오늘의 AI리포트), kind=home: 홈 말풍선 1줄 (S-03a). 한 번 부르면 AI도 한 번만 부릅니다."""
    require_member(participant)
    today = seoul_today(conn)
    day = local_date or today
    if day > today:
        raise AccessError(422, "future_date", "오늘까지의 날짜를 골라 주세요.")
    row = day_rows(conn, participant, [day]).get(day) or {}
    minimum = settings.rules["change"]["comparable_steps_per_side"]
    facts = None
    if (row.get("steps_left") or 0) >= minimum and (row.get("steps_right") or 0) >= minimum:
        facts = {"day": day_facts(day, row)}
        if kind == "home":  # 홈 말풍선 입력은 날짜·걸음 수·걸은 분만 (디딘 시간·박자 간격·비율 제외)
            facts["day"] = {key: facts["day"][key] for key in ("label", "steps", "walk_minutes")}
        elif day == today:  # 평소와 비교 문장은 "오늘은 …" 꼴이라 오늘 날짜일 때만 넣습니다
            walk = today_walk(participant, conn, response, day)
            if walk and walk.comparison.message != sentences.COMPARISON_COLLECTING:
                facts["usual_comparison"] = walk.comparison.message
    summary, = ai_summary.summaries_for(
        conn, participant.participant_id, [ai_summary.Request(kind, day, None, facts)])
    response.headers["Cache-Control"] = "no-store"
    return summary
