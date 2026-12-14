"""AI 요약 (FR-AD-504~506, NFR-TS-019·020, NFR-DE-004).

흐름: 집계값(facts) → 입력 해시 → 캐시(ai_summaries) 확인 → (없으면) OpenAI → 검증 → 규칙 문장 대체 → 저장.

- 바깥(OpenAI)으로 나가는 것은 집계값 딕셔너리(날짜·걸음 수·걸은 분·뒤꿈치 착지 %·좌우 디딘 초·박자 간격 초)뿐입니다.
  가명 ID·참여자 번호·원시값·기기 정보는 facts에 넣지 않고, 외부 호출 함수(ask_llm)는 facts 말고는 받지 않습니다.
  참여자 번호(DB 내부 번호)는 캐시를 읽고 쓸 때만 씁니다.
- 검증을 하나라도 못 넘으면 sentences.py의 규칙 문장으로 바꿉니다. 대체 이유는 fallback_reason에 남깁니다.
- 서킷 브레이커: timeout·error가 연달아 2번 나면 config.json ai.cooldown_sec 동안 AI를 부르지 않고 바로 규칙 문장
  (이유 disabled, 저장 안 함)을 줍니다. 성공(답을 받음) 1번이면 카운터를 0으로 돌립니다. 상태는 프로세스 메모리에만 둡니다.
- 일시적인 실패(disabled · timeout · error)는 저장하지 않습니다. 저장하면 같은 입력이 영영 규칙 문장으로 고정됩니다
  (런타임 역할은 UPDATE가 없고, 날짜가 지난 입력은 다시 바뀌지 않기 때문).
- 하루 호출 상한: config.json ai.daily_call_limit(서울 날짜 기준, 프로세스 메모리). 도달하면 AI를 부르지 않고 규칙 문장
  (이유 disabled, 저장 안 함)을 줍니다. 로그에는 상한에 도달했다는 사실만 남깁니다.
- 오늘 날짜의 home·daily 요약은 config.json ai.today_refresh_min 분 단위로만 새로 만듭니다. 그 안에 다시 요청하면
  마지막으로 저장된 오늘 요약을 그대로 줍니다. 지난 날짜는 입력이 같으면 저장된 요약을 씁니다.
- 로그에는 프롬프트·응답 전문이나 키를 남기지 않습니다. 길이·지연·대체 이유만 남깁니다.
"""
import hashlib
import json
import logging
import re
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from functools import lru_cache

from pydantic import BaseModel

from . import sentences
from .config import settings

log = logging.getLogger("allways.ai_summary")
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="ai-summary")

LINES = {"compare": 2, "daily": 2, "home": 1}
KST = timezone(timedelta(hours=9))  # 한국은 서머타임이 없어 고정 값으로 충분합니다
TODAY_KINDS = ("home", "daily")  # 오늘 날짜일 때 갱신 간격을 두는 종류
DEFAULT_DAILY_CALL_LIMIT = 300
DEFAULT_TODAY_REFRESH_MIN = 30
FAILURE_LIMIT = 2  # 연달아 이만큼 실패하면 쿨다운
# 일시적 실패는 저장하지 않는다 (위 설명). 저장하는 이유: number_mismatch · banned_word · format
TRANSIENT = ("disabled", "timeout", "error")
# sentences.FORBIDDEN_WORDS에 더해 의료·판단·평가 표현과 연령 명칭(AGENTS F8)을 막습니다.
# 지시문의 예시 표현을 날짜 대신 그대로 베낀 문장 ("앞 날짜보다", "앞 11월 3일보다 뒤 11월 4일에는") (이유 format)
LITERAL_ORDER = re.compile(r"(?:앞|뒤)\s*(?:날짜|\d{1,2}월)")
# 입력에 없는 항목을 "없다"고 말하는 표현 (이유 format)
MISSING_PHRASES = ("기록이 없", "기록 없", "측정되지", "측정 안", "데이터가 없")
DIRECTION_UP = ("많았", "늘었", "늘어", "더 걸")
DIRECTION_DOWN = ("적었", "줄었", "줄어", "덜 걸")
STEPS_CLAUSE = re.compile(r"걸음 수|\d[\d,]*\s*걸음")  # 걸음 수 이야기를 하는 절 ("뒤꿈치부터 딛는 걸음"은 제외)
CLAUSE_SPLIT = re.compile(r"[,.]|(?<=[았었였])(?:고|으며|며)(?=\s)")  # 절 나눔: 쉼표, 마침표, 과거형 뒤 연결어미
# 의료 금지어는 아니지만 쓰지 않기로 한 용어 (이유는 banned_word가 아니라 format)
BANNED_TERMS = ("보폭",)
EXTRA_BANNED = (
    "교정", "판단", "평가", "증상", "환자", "병원", "처방", "재활", "예방", "의심", "정상", "비정상",
    "나빠", "나쁜", "좋아졌", "좋아져", "악화", "개선", "노인", "시니어",
)

SYSTEM_PROMPT = """당신은 걸음 기록을 알려 주는 도우미입니다. 입력은 JSON 하나이고, 거기에 있는 집계값만 근거로 씁니다.
규칙
- 한국어 존댓말 "~요" 체로 씁니다.
- 줄 수: {lines_rule}
- 줄은 줄바꿈으로만 나눕니다. 번호·머리표·따옴표·이모지·마크다운을 쓰지 않습니다.
- 줄마다 {max_chars}자 이하로 씁니다.
- 입력에 있는 숫자와 날짜(label의 "월 일")만 씁니다. 새 숫자를 만들거나 반올림·환산하지 않습니다.
- 차이는 diff에 있는 값만 씁니다. 그 밖의 차이·합·평균은 계산하지 않습니다.
- 값이 null이면 그 값은 말하지 않습니다.
- 입력에 없는 항목은 언급하지 않습니다. '기록이 없다', '측정되지 않았다'고 쓰지 않습니다.
- 진단·질환·치료·위험·낙상·근력·교정 같은 의료 표현과, 좋다·나쁘다·정상·개선 같은 판단·평가 표현을 쓰지 않습니다.
- 사실을 담담하게 알려 주고, 마지막 줄은 부담 없는 걷기 제안이나 안내로 맺습니다.
- 마지막 줄(내일 제안·안내)에는 숫자를 쓰지 않습니다. 목표 걸음 수나 목표 시간을 제시하지 않습니다.
- 용어는 아래 말만 쓰고 다른 말로 바꾸지 않습니다.
  · 디딘 시간: 발이 바닥에 닿아 있는 시간(초). stance_left_sec은 왼발, stance_right_sec은 오른발입니다.
  · 박자 간격: 왼발과 오른발이 번갈아 닿는 간격(초). beat_interval_sec입니다. "보폭"이라는 말은 쓰지 않습니다.
  · 먼저 닿는 곳: 뒤꿈치가 먼저 닿은 비율(%). heel_strike_pct입니다.
- 비율끼리의 차이는 "%p"로 씁니다 (예: 6%p 높았어요). diff.heel_strike_pct가 이 차이입니다.
- 각 줄은 마침표(.)로 끝냅니다."""
LINES_RULE = {  # 줄 수·숫자 위치는 검사 코드가 다시 확인합니다
    "compare": ("정확히 2줄. 1줄은 두 날을 비교한 사실 문장으로, 수치는 모두 이 줄에 씁니다. 2줄은 숫자 없는 내일 걷기 제안 한 문장만 씁니다.\n"
                "- 문장은 \"{첫째 날짜}보다 {둘째 날짜}에는 …\" 순서로 고정합니다. 중괄호 자리에는 days의 첫째·둘째 항목의 label(예: 11월 3일)을 그대로 넣습니다. 순서를 바꾸지 않고, \"앞 날짜\"·\"뒤 날짜\" 같은 말은 쓰지 않습니다.\n"
                "- 달라진 항목이 하나도 없으면 \"{첫째 날짜}과 {둘째 날짜}은 모두 같았어요\"로 씁니다.\n"
                "- 방향은 diff의 direction 값대로 씁니다. up은 '늘었어요/많았어요', down은 '줄었어요/적었어요', same은 '같았어요'입니다. direction과 반대로 쓰지 않습니다.\n"
                "- 비교하는 항목은 diff에 있는 걸음 수·걷는 시간·먼저 닿는 곳뿐이며, 1줄에는 direction이 same이 아닌(달라진) 항목만 최대 2개 씁니다. same인 항목은 숫자 없이 '나머지는 같았어요'로 묶습니다."),
    "daily": "정확히 2줄. 1줄은 하루 요약 문장으로, 수치는 모두 이 줄에 씁니다. 2줄은 숫자 없는 내일 안내 한 문장만 씁니다.",
    "home": "정확히 1줄. 한 줄 안에 수치 문장 1개와 숫자 없는 짧은 안내 1개를 마침표로 나누어 씁니다 (홈 화면 말풍선).",
}


class AiSummary(BaseModel):
    text_lines: list[str]
    source: str  # 'llm' | 'template'
    prompt_version: str
    created_at: datetime


@dataclass
class Request:
    kind: str  # compare | daily | home
    date_a: date
    date_b: date | None
    facts: dict | None  # None이면 비교할 만큼 걸음이 모이지 않은 날 (AI를 부르지 않음)


# ---------------------------------------------------------------- 설정 · 입력 해시
def ai_rules() -> dict:
    return settings.rules["ai"]


def enabled() -> bool:
    return bool(settings.openai_api_key and settings.openai_model)


def canonical(facts: dict) -> str:
    return json.dumps(facts, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def input_sha256(facts: dict) -> str:
    return hashlib.sha256(canonical(facts).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- OpenAI 호출 (facts 말고는 받지 않음)
def http_timeout(total_sec: float):
    """단계별 상한의 합이 total_sec을 넘지 않게 나눕니다 (SDK에 숫자 하나를 주면 단계마다 그 값이 적용돼 합이 넘을 수 있음).
    풀 대기 → 연결 → 요청 쓰기 → 응답 읽기 순서로 진행되고, 비스트리밍 응답은 생성이 끝나야 오므로 읽기 상한이 곧 생성 대기 시간입니다."""
    from openai import Timeout
    # 5초 기준 pool 0.1 · connect 0.6 · write 0.3 · read 4.0 (다른 total은 같은 비율)
    return Timeout(pool=total_sec * 0.02, connect=total_sec * 0.12, write=total_sec * 0.06, read=total_sec * 0.8)


def build_client(api_key: str, timeout_sec: float, base_url: str | None = None):
    from openai import OpenAI  # 키가 없으면 불러오지 않음
    # 재시도 0: 실패하면 바로 규칙 문장. 시간 초과는 HTTP 요청 자체를 끊어 OpenAI 쪽에서 계속 돌지 않게 함
    return OpenAI(api_key=api_key, base_url=base_url, timeout=http_timeout(timeout_sec), max_retries=0)


@lru_cache(maxsize=2)
def _client(api_key: str, timeout: float):
    return build_client(api_key, timeout)


def ask_llm(kind: str, facts: dict) -> tuple[str, dict]:
    """(답 문장, 토큰 사용량). 사용량은 숫자만 남깁니다."""
    rules = ai_rules()
    system = SYSTEM_PROMPT.format(lines_rule=LINES_RULE[kind], max_chars=rules["max_chars"])
    options = {"max_completion_tokens": rules["max_completion_tokens"]}
    if rules.get("reasoning_effort"):  # 모델이 지원하는 값만 config.json에 둡니다 (비우면 보내지 않음)
        options["reasoning_effort"] = rules["reasoning_effort"]
    reply = _client(settings.openai_api_key, float(rules["timeout_sec"])).chat.completions.create(
        model=settings.openai_model, store=False, **options,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": canonical(facts)}],
    )
    usage = getattr(reply, "usage", None)
    details = getattr(usage, "completion_tokens_details", None)
    tokens = {"input": getattr(usage, "prompt_tokens", None), "output": getattr(usage, "completion_tokens", None),
              "reasoning": getattr(details, "reasoning_tokens", None)}
    return reply.choices[0].message.content or "", tokens


# ---------------------------------------------------------------- 서킷 브레이커 · 대체 횟수 (프로세스 메모리)
_lock = threading.Lock()
_breaker = {"failures": 0, "open_until": 0.0}
_fallbacks: Counter = Counter()
_daily_calls = {"date": None, "count": 0, "limit_logged": False}


def _clock() -> float:  # 시험에서 가짜 시계로 바꿉니다
    return time.monotonic()


def reset_breaker() -> None:
    with _lock:
        _breaker.update(failures=0, open_until=0.0)
        _fallbacks.clear()
        _daily_calls.update(date=None, count=0, limit_logged=False)


def _seoul_today() -> date:  # 시험에서 바꿉니다
    return _now().astimezone(KST).date()


def reserve_call() -> bool:
    """실제로 OpenAI를 부르기 직전에 호출. 서울 날짜 기준 하루 상한이 남아 있으면 1을 세고 True.
    상한에 도달하면 False (센 값은 늘리지 않고, 도달 사실은 하루에 한 번만 로그에 남깁니다)."""
    limit = int(ai_rules().get("daily_call_limit", DEFAULT_DAILY_CALL_LIMIT))
    today = _seoul_today()
    with _lock:
        if _daily_calls["date"] != today:
            _daily_calls.update(date=today, count=0, limit_logged=False)
        if _daily_calls["count"] >= limit:
            first = not _daily_calls["limit_logged"]
            _daily_calls["limit_logged"] = True
        else:
            _daily_calls["count"] += 1
            return True
    if first:
        log.warning("ai_summary daily_call_limit reached")
    return False


def breaker_open() -> bool:
    with _lock:
        return _clock() < _breaker["open_until"]


def _record_call(failed: bool) -> None:
    """AI에서 답을 받으면 성공, timeout·error면 실패. 검증에 걸린 것은 호출 자체는 성공입니다."""
    with _lock:
        if not failed:
            _breaker["failures"] = 0
            return
        _breaker["failures"] += 1
        if _breaker["failures"] >= FAILURE_LIMIT:
            _breaker["open_until"] = _clock() + float(ai_rules()["cooldown_sec"])


def _count_fallback(reason: str) -> None:
    with _lock:
        _fallbacks[reason] += 1
        totals = dict(sorted(_fallbacks.items()))
    log.info("ai_summary fallback_totals=%s", totals)  # 이유별 누적 횟수만


# ---------------------------------------------------------------- 검증
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")
DATE_TEXT = re.compile(r"(\d{1,2})\s*월\s*(\d{1,2})\s*일")


def _decimal(text) -> Decimal | None:
    try:
        return Decimal(str(text).replace(",", ""))
    except InvalidOperation:
        return None


def _numbers_in(value) -> set[Decimal]:
    if isinstance(value, bool):
        return set()
    if isinstance(value, (int, float)):
        return {Decimal(str(value))}
    if isinstance(value, dict):
        return set().union(*(_numbers_in(v) for v in value.values())) if value else set()
    if isinstance(value, list):
        return set().union(*(_numbers_in(v) for v in value)) if value else set()
    return set()


def allowed_dates(facts: dict) -> set[tuple[int, int]]:
    """입력의 날짜("12월 3일" 형식 label)."""
    days = facts.get("days") or [facts["day"]]
    return {(int(m), int(d)) for day in days for m, d in DATE_TEXT.findall(day["label"])}


def allowed_numbers(facts: dict) -> set[Decimal]:
    """허용 숫자 = 입력(facts)에 적힌 숫자 그대로 + 입력 날짜의 월·일. 차이값은 입력의 diff 필드에 미리 들어 있습니다."""
    allowed = _numbers_in(facts)
    for month, day in allowed_dates(facts):
        allowed |= {Decimal(month), Decimal(day)}
    return allowed


PERCENT = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*%(?!p)")  # "%p"가 아닌 "%"


def ensure_period(line: str) -> str:
    """마침표는 검사로 걸러 내지 않고 저장 전에 코드가 붙입니다."""
    return line if line.endswith((".", "!", "?")) else line + "."


def suggestion_part(kind: str, lines: list[str]) -> str:
    """내일 제안·안내 부분: 두 줄짜리는 마지막 줄, 홈 한 줄은 마지막 문장."""
    if kind != "home":
        return lines[-1]
    return lines[0].rstrip(".").rsplit(". ", 1)[-1] if ". " in lines[0] else ""


def steps_direction_conflict(line: str, direction: str | None) -> bool:
    """걸음 수를 말하는 절에 서버가 정한 방향과 반대되는 표현이 있으면 True. 다른 항목 절(예: 먼저 닿는 곳)은 보지 않습니다."""
    opposite = {"down": DIRECTION_UP, "up": DIRECTION_DOWN}.get(direction)
    if not opposite:
        return False
    return any(STEPS_CLAUSE.search(clause) and any(word in clause for word in opposite)
               for clause in CLAUSE_SPLIT.split(line))


def date_order_reversed(line: str, facts: dict) -> bool:
    """두 날짜가 다 나오는데 뒤 날짜가 앞 날짜보다 먼저 나오면 True ("앞 날짜보다 뒤 날짜가" 순서 고정)."""
    first, second = ((int(m), int(d)) for m, d in (DATE_TEXT.findall(day["label"])[0] for day in facts["days"]))
    seen = [(int(m), int(d)) for m, d in DATE_TEXT.findall(line)]
    return first in seen and second in seen and seen.index(first) > seen.index(second)


def heel_values(facts: dict) -> set[Decimal]:
    days = facts.get("days") or [facts["day"]]
    return {Decimal(str(d["heel_strike_pct"])) for d in days if d.get("heel_strike_pct") is not None}


def validate(kind: str, text: str, facts: dict) -> tuple[list[str] | None, str | None]:
    """(줄 목록, None) 또는 (None, 대체 이유). 형식·용어·숫자 위반은 'format', 의료·판단 표현은 'banned_word'."""
    lines = [ensure_period(line.strip()) for line in text.strip().splitlines() if line.strip()]
    if len(lines) != LINES[kind] or any(len(line) > ai_rules()["max_chars"] for line in lines):
        return None, "format"
    joined = " ".join(lines)
    if not sentences.is_allowed(joined) or any(word in joined for word in EXTRA_BANNED):
        return None, "banned_word"
    if any(term in joined for term in BANNED_TERMS + MISSING_PHRASES) or LITERAL_ORDER.search(joined):
        return None, "format"
    if {(int(m), int(d)) for m, d in DATE_TEXT.findall(joined)} - allowed_dates(facts):
        return None, "number_mismatch"
    allowed = allowed_numbers(facts)
    for token in NUMBER.findall(joined):
        number = _decimal(token)
        if number is None or number not in allowed:
            return None, "number_mismatch"
    if kind == "compare":
        if steps_direction_conflict(lines[0], facts["diff"]["steps"]["direction"]) or date_order_reversed(lines[0], facts):
            return None, "format"
    if NUMBER.search(suggestion_part(kind, lines)):  # 목표 걸음 수·시간 같은 숫자를 제안에 쓰지 못하게
        return None, "format"
    heel = heel_values(facts)
    for token in PERCENT.findall(joined):  # "%"는 뒤꿈치 착지 비율에만 씀. 차이는 "%p"
        if _decimal(token) not in heel:
            return None, "format"
    return lines, None


def template_lines(kind: str, facts: dict) -> list[str]:
    if kind == "compare":
        return sentences.summary_compare_lines(facts)
    return sentences.summary_daily_lines(facts) if kind == "daily" else sentences.summary_home_line(facts)


# ---------------------------------------------------------------- 캐시 읽기·쓰기 (참여자 번호는 여기서만 씀)
KEY = """participant_id=%s AND kind=%s AND date_a=%s AND date_b IS NOT DISTINCT FROM %s
         AND input_sha256=%s AND prompt_version=%s"""


def _read(conn, participant_id: int, request: Request, digest: str) -> AiSummary | None:
    row = conn.execute(
        f"SELECT summary_text, source, prompt_version, created_at FROM public.ai_summaries WHERE {KEY}",
        (participant_id, request.kind, request.date_a, request.date_b, digest, ai_rules()["prompt_version"]),
    ).fetchone()
    if not row:
        return None
    return AiSummary(text_lines=row["summary_text"].split("\n"), source=row["source"],
                     prompt_version=row["prompt_version"], created_at=row["created_at"])


def _write(conn, participant_id: int, request: Request, digest: str, lines: list[str], source: str,
           reason: str | None, latency_ms: int | None) -> None:
    conn.execute(
        """INSERT INTO public.ai_summaries (participant_id, kind, date_a, date_b, input_sha256, prompt_version,
                                            model, source, fallback_reason, summary_text, latency_ms)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
        (participant_id, request.kind, request.date_a, request.date_b, digest, ai_rules()["prompt_version"],
         (settings.openai_model or "none")[:40], source, reason, "\n".join(lines), latency_ms),
    )


def _recent_today(conn, participant_id: int, request: Request) -> AiSummary | None:
    """오늘 날짜의 home·daily: 마지막으로 저장된 요약이 갱신 간격 안이면 입력이 달라도 그대로 돌려줍니다."""
    if request.kind not in TODAY_KINDS or request.date_a != _seoul_today():
        return None
    row = conn.execute(
        """SELECT summary_text, source, prompt_version, created_at FROM public.ai_summaries
           WHERE participant_id=%s AND kind=%s AND date_a=%s AND date_b IS NOT DISTINCT FROM %s AND prompt_version=%s
           ORDER BY created_at DESC LIMIT 1""",
        (participant_id, request.kind, request.date_a, request.date_b, ai_rules()["prompt_version"]),
    ).fetchone()
    refresh = timedelta(minutes=float(ai_rules().get("today_refresh_min", DEFAULT_TODAY_REFRESH_MIN)))
    if not row or _now() - row["created_at"] >= refresh:
        return None
    return AiSummary(text_lines=row["summary_text"].split("\n"), source=row["source"],
                     prompt_version=row["prompt_version"], created_at=row["created_at"])


# ---------------------------------------------------------------- 진입점
def summaries_for(conn, participant_id: int, requests: list[Request]) -> list[AiSummary]:
    """요청마다 요약 하나. 캐시에 없는 것은 OpenAI를 한꺼번에 불러 제한 시간(timeout_sec) 안에 모읍니다."""
    rules = ai_rules()
    version = rules["prompt_version"]
    results: list[AiSummary | None] = [None] * len(requests)
    pending: list[tuple[int, str, object]] = []
    started = time.monotonic()

    for index, request in enumerate(requests):
        if request.facts is None:  # 걸음이 모자람: AI도 저장도 없음
            results[index] = AiSummary(text_lines=sentences.summary_collecting_lines(request.kind),
                                       source="template", prompt_version=version, created_at=_now())
            continue
        digest = input_sha256({"kind": request.kind, **request.facts})
        cached = _read(conn, participant_id, request, digest) or _recent_today(conn, participant_id, request)
        if cached:
            results[index] = cached
        elif enabled() and not breaker_open() and reserve_call():
            pending.append((index, digest, _pool.submit(ask_llm, request.kind, {"kind": request.kind, **request.facts})))
        else:
            _finish(conn, participant_id, requests[index], digest, results, index, None, "disabled", None)

    deadline = started + float(rules["timeout_sec"])
    for index, digest, future in pending:
        request, text, reason, tokens = requests[index], "", None, {}
        try:
            text, tokens = future.result(timeout=max(0.0, deadline - time.monotonic()))
        except FutureTimeout:
            future.cancel()  # 아직 시작 전이면 취소됨. 실행 중이면 위 HTTP 시간 제한이 요청을 끊고, 늦은 결과는 버립니다
            reason = "timeout"
        except Exception as error:  # noqa: BLE001  (OpenAI의 시간 초과도 여기로 옴. 메시지는 로그에 남기지 않음)
            reason = "timeout" if "Timeout" in type(error).__name__ else "error"
        _record_call(failed=reason is not None)
        latency = int((time.monotonic() - started) * 1000)
        lines = None
        if reason is None:
            lines, reason = validate(request.kind, text, {"kind": request.kind, **request.facts})
        log.info("ai_summary kind=%s source=%s reason=%s latency_ms=%d chars=%d tokens_in=%s tokens_out=%s tokens_reasoning=%s",
                 request.kind, "llm" if lines else "template", reason, latency, len(text),
                 tokens.get("input"), tokens.get("output"), tokens.get("reasoning"))
        _finish(conn, participant_id, request, digest, results, index, lines, reason, latency)
    return results  # type: ignore[return-value]


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _finish(conn, participant_id, request, digest, results, index, llm_lines, reason, latency) -> None:
    lines = llm_lines or template_lines(request.kind, request.facts)
    source = "llm" if llm_lines else "template"
    if reason:
        _count_fallback(reason)
    if reason in TRANSIENT:  # 저장하지 않고 이번 응답에만 씀
        results[index] = AiSummary(text_lines=lines, source=source,
                                   prompt_version=ai_rules()["prompt_version"], created_at=_now())
        return
    _write(conn, participant_id, request, digest, lines, source, reason, latency)
    # 동시에 같은 요청이 들어와 이미 저장돼 있으면 먼저 저장된 것을 돌려줍니다 (ON CONFLICT DO NOTHING 뒤 다시 읽기)
    results[index] = _read(conn, participant_id, request, digest) or AiSummary(
        text_lines=lines, source=source, prompt_version=ai_rules()["prompt_version"], created_at=_now())
