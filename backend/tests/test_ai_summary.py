"""AI 요약 (FR-AD-504~506, NFR-TS-019·020, NFR-DE-004). OpenAI 클라이언트는 가짜라 네트워크를 쓰지 않습니다."""
import json
import logging
import time
from dataclasses import replace
from types import SimpleNamespace

import psycopg
import pytest
from psycopg.rows import dict_row

from app import ai_summary, sentences
from test_analysis import DAY_A, DAY_B, DAY_C, compare, db, register, seeded  # noqa: F401  (fixture 포함)


class FakeClient:
    """chat.completions.create 만 흉내냅니다. reply는 문자열, (요청 인자) → 문자열 함수, 또는 순서대로 쓸 목록
    (목록의 Exception은 던집니다)."""

    def __init__(self, reply="", delay=0.0, error=None):
        self.reply, self.delay, self.error, self.calls = reply, delay, error, []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

    def create(self, **kwargs):
        self.calls.append(kwargs)
        time.sleep(self.delay)
        if self.error:
            raise self.error
        reply = self.reply
        if isinstance(reply, list):
            reply = reply.pop(0)
        if isinstance(reply, Exception):
            raise reply
        text = reply(kwargs) if callable(reply) else reply
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=text))],
            usage=SimpleNamespace(prompt_tokens=211, completion_tokens=57,
                                  completion_tokens_details=SimpleNamespace(reasoning_tokens=13)))


@pytest.fixture
def llm(monkeypatch):
    """가짜 키·모델을 켜고 가짜 클라이언트를 끼웁니다."""
    def install(fake, timeout_sec=5, **ai_rules):
        rules = {**ai_summary.settings.rules, "ai": {**ai_summary.settings.rules["ai"], "timeout_sec": timeout_sec, **ai_rules}}
        monkeypatch.setattr(ai_summary, "settings", replace(
            ai_summary.settings, openai_api_key="test-key", openai_model="test-model", rules=rules))
        monkeypatch.setattr(ai_summary, "_client", lambda key, timeout: fake)
        return fake
    return install


def label(day):
    return f"{day.month}월 {day.day}일"


GOOD_COMPARE = f"{label(DAY_A)}보다 {label(DAY_B)}에 3분, 300걸음 덜 걸었어요.\n내일도 편하게 걸어 보세요."


def rows(dsn, pseudonym):
    """이 참여자의 저장된 요약 (일회용 DB는 시험 사이에 비우지 않으므로 참여자로 거릅니다)."""
    with psycopg.connect(dsn, row_factory=dict_row) as conn:
        return conn.execute(
            "SELECT a.kind, a.source, a.fallback_reason, a.summary_text, a.model, a.latency_ms "
            "FROM public.ai_summaries a JOIN public.participants p USING (participant_id) "
            "WHERE p.pseudonym=%s ORDER BY a.summary_id", (pseudonym,)).fetchall()


def get_summary(seeded, a=DAY_A, b=DAY_B):
    client, _, operator, pseudonym = seeded
    reply = client.get(f"/api/participants/{pseudonym}/analysis/compare/summary", headers=operator,
                       params={"date_a": a.isoformat(), "date_b": b.isoformat()})
    assert reply.status_code == 200, reply.text
    return reply.json()


def stored(db, seeded):
    return rows(db[3], seeded[3])


# ---------------------------------------------------------------- 분리: 숫자 카드는 AI를 부르지 않음
def test_compare_card_never_calls_ai_and_has_no_summary(seeded, llm):
    fake = llm(FakeClient(GOOD_COMPARE))
    client, _, operator, pseudonym = seeded
    body = compare(client, operator, pseudonym, DAY_A, DAY_B).json()
    assert "summary" not in body and fake.calls == []
    assert "compare/summary" in json.dumps(client.get("/openapi.json").json()["paths"][
        "/api/participants/{participant_id}/analysis/compare"]["get"]["description"])


# ---------------------------------------------------------------- 정상 · 캐시 · 보낸 내용
def test_normal_llm_summary_is_saved_and_payload_has_only_aggregates(seeded, db, llm):
    fake = llm(FakeClient(GOOD_COMPARE))
    summary = get_summary(seeded)
    assert set(summary) == {"text_lines", "source", "prompt_version", "created_at"}
    assert summary["source"] == "llm" and summary["text_lines"] == GOOD_COMPARE.split("\n")
    assert summary["prompt_version"] == "2026-12-14.1"
    saved = stored(db, seeded)
    assert [(r["kind"], r["source"], r["fallback_reason"], r["model"]) for r in saved] == [
        ("compare", "llm", None, "test-model")]

    call = fake.calls[0]
    assert len(fake.calls) == 1 and call["model"] == "test-model" and call["store"] is False
    assert call["max_completion_tokens"] == 600 and "reasoning_effort" not in call  # config 값 (추론 강도는 비어 있으면 안 보냄)
    sent = json.dumps(call, ensure_ascii=False)
    assert seeded[3] not in sent and "participant" not in sent and "session" not in sent
    facts = json.loads(call["messages"][1]["content"])
    assert set(facts) == {"kind", "days", "diff"} and facts["kind"] == "compare"
    day_a, day_b = facts["days"]
    assert set(day_a) == {"label", "steps", "walk_minutes", "heel_strike_pct",
                          "stance_left_sec", "stance_right_sec", "beat_interval_sec"}
    # 화면 표시용 값: 날짜 "12월 3일", 걸음·분·뒤꿈치 %는 정수, 초는 소수 둘째 자리 (손 계산은 test_analysis)
    assert day_a == {"label": label(DAY_A), "steps": 700, "walk_minutes": 6, "heel_strike_pct": 74,
                     "stance_left_sec": 0.61, "stance_right_sec": 0.65, "beat_interval_sec": 0.51}
    assert day_b == {"label": label(DAY_B), "steps": 400, "walk_minutes": 3, "heel_strike_pct": 50,
                     "stance_left_sec": 0.7, "stance_right_sec": 0.6, "beat_interval_sec": 0.5}
    assert facts["diff"] == {"steps": 300, "walk_minutes": 3, "heel_strike_pct": 24}


def test_same_input_second_time_does_not_call_the_client(seeded, db, llm):
    fake = llm(FakeClient(GOOD_COMPARE))
    first = get_summary(seeded)
    started = time.monotonic()
    second = get_summary(seeded)
    assert len(fake.calls) == 1 and second == first and len(stored(db, seeded)) == 1
    assert time.monotonic() - started < 1


def test_reasoning_effort_is_sent_only_when_configured(seeded, llm):
    fake = llm(FakeClient(GOOD_COMPARE), reasoning_effort="low", max_completion_tokens=321)
    get_summary(seeded)
    assert fake.calls[0]["reasoning_effort"] == "low" and fake.calls[0]["max_completion_tokens"] == 321


# ---------------------------------------------------------------- 검증 → 규칙 문장
def test_number_mismatch_falls_back_to_template_and_is_cached(seeded, db, llm):
    fake = llm(FakeClient(GOOD_COMPARE.replace("300걸음", "301걸음")))
    summary = get_summary(seeded)
    assert summary["source"] == "template"
    assert summary["text_lines"] == [f"{label(DAY_A)}보다 {label(DAY_B)}이 3분, 300걸음 덜 걸었어요.",
                                     sentences.SUMMARY_TOMORROW]
    assert [(r["source"], r["fallback_reason"]) for r in stored(db, seeded)] == [("template", "number_mismatch")]
    assert get_summary(seeded)["text_lines"] == summary["text_lines"] and len(fake.calls) == 1


@pytest.mark.parametrize("word", ["근력", "낙상", "평가", "교정"])
def test_banned_word_falls_back_to_template(seeded, db, llm, word):
    llm(FakeClient(GOOD_COMPARE.replace("내일도 편하게", f"{word}을 위해 내일도 편하게")))
    assert get_summary(seeded)["source"] == "template"
    assert [r["fallback_reason"] for r in stored(db, seeded)] == ["banned_word"]


def test_wrong_date_falls_back(seeded, db, llm):
    llm(FakeClient(GOOD_COMPARE.replace(label(DAY_A), "1월 2일")))
    assert get_summary(seeded)["source"] == "template"
    assert stored(db, seeded)[0]["fallback_reason"] == "number_mismatch"


@pytest.mark.parametrize("text", ["한 줄만 있어요.", "일 줄이에요.\n이 줄이에요.\n삼 줄이에요.",
                                  "가" * 121 + "\n내일도 걸어 보세요."])
def test_line_count_and_length_violations_are_saved_as_format(seeded, db, llm, text):
    llm(FakeClient(text))
    assert get_summary(seeded)["source"] == "template"
    assert [(r["source"], r["fallback_reason"]) for r in stored(db, seeded)] == [("template", "format")]


# ---------------------------------------------------------------- 일시적 실패는 저장하지 않음
def test_timeout_returns_template_in_time_and_is_not_saved(seeded, db, llm):
    llm(FakeClient(GOOD_COMPARE, delay=1.0), timeout_sec=0.2)
    started = time.monotonic()
    summary = get_summary(seeded)
    assert time.monotonic() - started < 0.9
    assert summary["source"] == "template" and summary["text_lines"][1] == sentences.SUMMARY_TOMORROW
    assert stored(db, seeded) == []


def test_client_error_returns_template_and_is_not_saved(seeded, db, llm):
    llm(FakeClient(error=RuntimeError("secret-detail")))
    assert get_summary(seeded)["source"] == "template" and stored(db, seeded) == []


def test_no_key_means_disabled_template_without_calls(seeded, db, monkeypatch):
    def forbidden(*args):
        raise AssertionError("OpenAI must not be called without a key")
    monkeypatch.setattr(ai_summary, "_client", forbidden)  # conftest가 키를 비워 둠
    summary = get_summary(seeded)
    assert summary["source"] == "template" and len(summary["text_lines"]) == 2
    assert stored(db, seeded) == []


def test_key_without_model_is_disabled(monkeypatch):
    monkeypatch.setattr(ai_summary, "settings", replace(ai_summary.settings, openai_api_key="k", openai_model=""))
    assert not ai_summary.enabled()


def test_not_comparable_day_does_not_call_ai(seeded, db, llm):
    fake = llm(FakeClient(GOOD_COMPARE))
    summary = get_summary(seeded, DAY_A, DAY_C)  # C는 좌우 10걸음 (40 미만)
    assert summary["source"] == "template" and summary["text_lines"][0] == sentences.SUMMARY_COLLECTING
    assert fake.calls == [] and stored(db, seeded) == []


# ---------------------------------------------------------------- 서킷 브레이커
@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(ai_summary, "_clock", lambda: now[0])
    return now


def test_two_failures_open_the_breaker_until_cooldown_ends(seeded, db, llm, clock):
    fake = llm(FakeClient([RuntimeError("x"), RuntimeError("x"), RuntimeError("x"), GOOD_COMPARE]))
    assert [get_summary(seeded)["source"] for _ in range(2)] == ["template", "template"]
    assert len(fake.calls) == 2 and ai_summary.breaker_open()
    third = get_summary(seeded)  # 쿨다운 중: 클라이언트를 부르지 않고 바로 규칙 문장
    assert third["source"] == "template" and len(fake.calls) == 2
    clock[0] += 299
    get_summary(seeded)
    assert len(fake.calls) == 2  # 아직 쿨다운
    clock[0] += 2  # 300초 지남
    assert not ai_summary.breaker_open()
    assert get_summary(seeded)["source"] == "template" and len(fake.calls) == 3  # 다시 부름(이번엔 또 실패)
    assert ai_summary.breaker_open()  # 쿨다운 뒤 첫 실패 하나로 바로 다시 닫힘 방지
    clock[0] += 301
    assert get_summary(seeded)["source"] == "llm" and len(fake.calls) == 4  # 성공
    assert stored(db, seeded)[0]["source"] == "llm"  # 쿨다운 중 규칙 문장은 저장되지 않았음


def test_one_success_resets_the_failure_counter(seeded, llm, clock):
    fake = llm(FakeClient([RuntimeError("x"), GOOD_COMPARE, RuntimeError("x"), RuntimeError("x")]))
    get_summary(seeded, DAY_A, DAY_B)   # 실패 1
    get_summary(seeded, DAY_B, DAY_A)   # 성공(답을 받음) → 0
    get_summary(seeded, DAY_A, DAY_B)   # 실패 1 (연달아가 아님)
    assert not ai_summary.breaker_open()
    get_summary(seeded, DAY_A, DAY_B)   # 실패 2 → 열림
    assert ai_summary.breaker_open() and len(fake.calls) == 4


def test_validation_failure_is_not_a_call_failure(seeded, llm, clock):
    llm(FakeClient(GOOD_COMPARE.replace("300걸음", "301걸음")))
    for pair in ((DAY_A, DAY_B), (DAY_B, DAY_A)):
        get_summary(seeded, *pair)
    assert not ai_summary.breaker_open()  # 숫자 불일치는 답을 받은 것이라 카운트하지 않음


def test_fallback_counts_and_token_logs_have_no_content(seeded, llm, clock, caplog):
    caplog.set_level(logging.INFO, logger="allways.ai_summary")
    llm(FakeClient([GOOD_COMPARE.replace("300걸음", "301걸음"), RuntimeError("secret-detail")]))
    get_summary(seeded, DAY_A, DAY_B)
    get_summary(seeded, DAY_B, DAY_A)
    assert ai_summary._fallbacks["number_mismatch"] == 1 and ai_summary._fallbacks["error"] == 1
    text = "\n".join(record.getMessage() for record in caplog.records)
    assert "tokens_in=211" in text and "tokens_out=57" in text and "tokens_reasoning=13" in text
    assert "fallback_totals=" in text and "latency_ms=" in text
    for forbidden in ("301걸음", "secret-detail", "test-key", seeded[3], "시스템", "당신은"):
        assert forbidden not in text


# ---------------------------------------------------------------- daily: kind 하나당 AI 한 번
def test_daily_route_calls_ai_once_per_kind(seeded, db, llm):
    def reply(call):
        kind = json.loads(call["messages"][1]["content"])["kind"]
        if kind == "home":
            return f"{label(DAY_B)}에는 400걸음 걸었어요."
        return f"{label(DAY_B)}에는 400걸음, 3분 걸었어요.\n내일도 편하게 걸어 보세요."
    fake = llm(FakeClient(reply))
    client, _, operator, pseudonym = seeded
    url = f"/api/participants/{pseudonym}/analysis/daily"
    daily = client.get(url, headers=operator, params={"date": DAY_B.isoformat(), "kind": "daily"})
    assert daily.status_code == 200 and daily.headers["cache-control"] == "no-store"
    assert set(daily.json()) == {"text_lines", "source", "prompt_version", "created_at"}
    assert daily.json()["source"] == "llm" and len(daily.json()["text_lines"]) == 2
    assert len(fake.calls) == 1
    home = client.get(url, headers=operator, params={"date": DAY_B.isoformat(), "kind": "home"}).json()
    assert home["source"] == "llm" and len(home["text_lines"]) == 1 and len(fake.calls) == 2
    kinds = [json.loads(c["messages"][1]["content"])["kind"] for c in fake.calls]
    assert kinds == ["daily", "home"] and sorted(r["kind"] for r in stored(db, seeded)) == ["daily", "home"]
    facts = json.loads(fake.calls[0]["messages"][1]["content"])
    assert set(facts) == {"kind", "day"} and facts["day"]["steps"] == 400  # 과거 날짜라 평소 비교 문장 없음
    client.get(url, headers=operator, params={"date": DAY_B.isoformat(), "kind": "daily"})  # 캐시
    assert len(fake.calls) == 2


def test_daily_route_rules(seeded, llm):
    client, _, operator, pseudonym = seeded
    url = f"/api/participants/{pseudonym}/analysis/daily"
    llm(FakeClient(error=RuntimeError("x")))
    daily = client.get(url, headers=operator, params={"date": DAY_B.isoformat()}).json()  # kind 생략 = daily
    assert daily["text_lines"] == [f"{label(DAY_B)}에는 400걸음, 3분 걸었어요.", sentences.SUMMARY_TOMORROW]
    home = client.get(url, headers=operator, params={"date": DAY_B.isoformat(), "kind": "home"}).json()
    assert home["text_lines"] == [f"{label(DAY_B)}에는 400걸음, 3분 걸었어요."]
    nothing = client.get(url, headers=operator, params={"date": "2026-01-01"}).json()  # 기록 없는 날
    assert nothing["text_lines"][0] == sentences.SUMMARY_COLLECTING
    assert client.get(url, headers=operator, params={"date": "2999-01-01"}).status_code == 422
    assert client.get(url, headers=operator, params={"date": "bad"}).status_code == 422
    assert client.get(url, headers=operator, params={"kind": "other"}).status_code == 422
    assert client.get(url, headers=operator).status_code == 200  # 날짜 생략 = 오늘


# ---------------------------------------------------------------- 접근 제한
def test_visitor_403_and_other_pseudonym_404(seeded, db):
    client, person, _users, _dsn = db
    _, _, headers = person(True)
    visitor = register(client, headers, True)
    base = f"/api/participants/{visitor['pseudonym']}/analysis"
    for path in ("daily", "daily?kind=home", "compare/summary?date_a=2026-12-01&date_b=2026-12-02"):
        reply = client.get(f"{base}/{path}", headers=headers)
        assert reply.status_code == 403 and reply.json()["error"]["code"] == "analysis_unavailable", path
    _, _, other = person(False, approved=True)
    mine = seeded[3]
    for path in ("daily", "compare/summary?date_a=2026-12-01&date_b=2026-12-02"):
        assert client.get(f"/api/participants/{mine}/analysis/{path}", headers=other).status_code == 404


def test_summary_date_errors(seeded):
    client, _, operator, pseudonym = seeded
    base = f"/api/participants/{pseudonym}/analysis/compare/summary"
    assert client.get(base, headers=operator, params={"date_a": DAY_A.isoformat(), "date_b": DAY_A.isoformat()}).status_code == 422
    assert client.get(base, headers=operator, params={"date_a": DAY_A.isoformat(), "date_b": "2999-01-01"}).status_code == 422
    assert client.get(base, headers=operator, params={"date_a": DAY_A.isoformat()}).status_code == 422


# ---------------------------------------------------------------- 검증 함수 단위 시험 (DB 없이)
FACTS = {"kind": "compare", "days": [
    {"label": "12월 3일", "steps": 5000, "walk_minutes": 40, "heel_strike_pct": 71,
     "stance_left_sec": 0.62, "stance_right_sec": 0.6, "beat_interval_sec": 0.55},
    {"label": "12월 17일", "steps": 7712, "walk_minutes": 63, "heel_strike_pct": 72,
     "stance_left_sec": 0.6, "stance_right_sec": 0.6, "beat_interval_sec": 0.5}],
    "diff": {"steps": 2712, "walk_minutes": 23, "heel_strike_pct": 1}}
SECOND = "\n내일도 걸어 보세요."


@pytest.mark.parametrize("text,ok", [
    ("12월 3일보다 12월 17일이 23분, 2,712걸음 더 걸었어요." + SECOND, True),  # 입력의 diff 값
    ("뒤꿈치 착지는 71%에서 72%로 1%p 늘었어요." + SECOND, True),
    ("12월 3일 왼발은 0.62초, 박자는 0.55초였어요." + SECOND, True),            # 초는 입력 그대로
    ("12월 3일 박자는 0.7초였어요." + SECOND, False),                         # 입력에 없는 값(반올림·환산) → 불허
    ("12월 3일 왼발은 0.60초였어요." + SECOND, True),                          # 같은 값(0.6)의 표기만 다름
    ("좌우 차이는 0.02초예요." + SECOND, False),                               # 입력에 없는 차이값 → 불허
    ("뒤꿈치 착지는 70%였어요." + SECOND, False),
    ("12월 4일에는 걸었어요." + SECOND, False),
    ("2026년 12월 3일에는 걸었어요." + SECOND, False),
    ("5,0걸음 걸었어요." + SECOND, False),
])
def test_number_and_date_validation(text, ok):
    lines, reason = ai_summary.validate("compare", text, FACTS)
    assert (lines is not None) == ok, reason
    assert ok or reason == "number_mismatch"


def test_allowed_numbers_are_exactly_the_input_plus_dates():
    allowed = {str(n) for n in ai_summary.allowed_numbers(FACTS)}
    assert {"5000", "7712", "40", "63", "71", "72", "0.62", "0.6", "0.55", "0.5", "2712", "23", "1", "3", "17", "12"} == allowed


def test_templates_pass_their_own_checks():
    for lines in (sentences.summary_compare_lines(FACTS),
                  sentences.summary_daily_lines({"day": FACTS["days"][0], "usual_comparison": sentences.COMPARISON_MORE}),
                  sentences.summary_home_line({"day": FACTS["days"][0]})):
        text = " ".join(lines)
        assert sentences.is_allowed(text) and not any(w in text for w in ai_summary.EXTRA_BANNED)
        assert all(len(line) <= 120 for line in lines)
    ok, reason = ai_summary.validate("compare", "\n".join(sentences.summary_compare_lines(FACTS)), FACTS)
    assert ok and reason is None


def test_input_hash_is_stable_regardless_of_key_order():
    a = {"kind": "home", "day": {"steps": 1, "label": "12월 3일"}}
    b = {"day": {"label": "12월 3일", "steps": 1}, "kind": "home"}
    assert ai_summary.input_sha256(a) == ai_summary.input_sha256(b) and len(ai_summary.input_sha256(a)) == 64
