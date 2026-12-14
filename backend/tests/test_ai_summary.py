"""AI 요약 (FR-AD-504~506, NFR-TS-019·020, NFR-DE-004). OpenAI 클라이언트는 가짜라 네트워크를 쓰지 않습니다."""
import json
import logging
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from dataclasses import replace
from types import SimpleNamespace

import psycopg
import pytest
from psycopg.rows import dict_row

from app import ai_summary, sentences
from test_analysis import DAY_A, DAY_B, DAY_C, TODAY, Walker, compare, db, register, seeded, steps_of  # noqa: F401  (fixture 포함)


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
    assert summary["prompt_version"] == ai_summary.ai_rules()["prompt_version"] == "2026-12-14.4"
    saved = stored(db, seeded)
    assert [(r["kind"], r["source"], r["fallback_reason"], r["model"]) for r in saved] == [
        ("compare", "llm", None, "test-model")]

    call = fake.calls[0]
    assert len(fake.calls) == 1 and call["model"] == "test-model" and call["store"] is False
    assert call["max_completion_tokens"] == ai_summary.ai_rules()["max_completion_tokens"] == 300  # config 값
    assert call["reasoning_effort"] == ai_summary.ai_rules()["reasoning_effort"] == "none"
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
    # 앞 날(A)보다 뒤 날(B)이 어떤지: 서버가 방향을 정함
    assert facts["diff"] == {"steps": {"value": 300, "direction": "down"}, "walk_minutes": {"value": 3, "direction": "down"},
                             "heel_strike_pct": {"value": 24, "direction": "down"}}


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


def test_reasoning_effort_is_omitted_when_empty(seeded, llm):
    fake = llm(FakeClient(GOOD_COMPARE), reasoning_effort=None)
    get_summary(seeded)
    assert "reasoning_effort" not in fake.calls[0]


# ---------------------------------------------------------------- 검증 → 규칙 문장
def test_number_mismatch_falls_back_to_template_and_is_cached(seeded, db, llm):
    fake = llm(FakeClient(GOOD_COMPARE.replace("300걸음", "301걸음")))
    summary = get_summary(seeded)
    assert summary["source"] == "template"
    # 걸음·시간·먼저 닿는 곳이 모두 줄어 3개가 달라졌으므로 앞의 2개만 씀
    assert summary["text_lines"] == [f"{label(DAY_A)}보다 {label(DAY_B)}에는 걸음 수가 300걸음 줄었고, 걷는 시간이 3분 줄었어요.",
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


# ---------------------------------------------------------------- A: 시간 초과는 HTTP 요청 자체를 끊음
@pytest.mark.parametrize("total", [0.2, 1, 5, 10])
def test_http_timeout_phases_never_add_up_past_the_total(total):
    t = ai_summary.http_timeout(total)
    assert t.pool + t.connect + t.write + t.read <= total + 1e-9 and t.read > 0


def test_http_timeout_for_five_seconds_is_pool_connect_write_read():
    t = ai_summary.http_timeout(5)
    assert (t.pool, t.connect, t.write, t.read) == pytest.approx((0.1, 0.6, 0.3, 4.0))


def test_sdk_request_is_cut_by_the_http_timeout_without_retry():
    """로컬 가짜 서버가 응답을 4초 늦춰도 SDK 요청은 제한(1초) 근처에서 끊기고, 재시도 없이 요청 1건만 갑니다."""
    import openai
    hits = []

    class Slow(BaseHTTPRequestHandler):
        def do_POST(self):
            hits.append(time.monotonic())
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            time.sleep(4)
            try:
                self.send_response(200)
                self.end_headers()
            except OSError:
                pass

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Slow)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        client = ai_summary.build_client("test-key", 1.0, base_url=f"http://127.0.0.1:{server.server_address[1]}/v1")
        started = time.monotonic()
        with pytest.raises(openai.APITimeoutError):
            client.chat.completions.create(model="m", messages=[{"role": "user", "content": "x"}])
        assert time.monotonic() - started < 1.6  # 읽기 상한 약 0.7초 + 연결·쓰기 여유
        time.sleep(0.3)
        assert len(hits) == 1  # max_retries=0
    finally:
        server.shutdown()
        server.server_close()


def test_late_result_after_timeout_is_not_saved_or_mixed_into_the_next_request(seeded, db, llm):
    late = GOOD_COMPARE.replace("내일도 편하게", "내일은 쉬어 가며")
    llm(FakeClient(late, delay=0.6), timeout_sec=0.2)
    first = get_summary(seeded)
    assert first["source"] == "template"
    time.sleep(0.8)  # 늦은 결과가 도착할 시간을 줌
    assert stored(db, seeded) == []  # 늦게 온 결과는 저장되지 않음
    llm(FakeClient(GOOD_COMPARE))  # 다음 요청
    second = get_summary(seeded)
    assert second["source"] == "llm" and second["text_lines"] == GOOD_COMPARE.split("\n")  # 늦은 문장이 섞이지 않음
    saved = stored(db, seeded)
    assert len(saved) == 1 and saved[0]["summary_text"] == GOOD_COMPARE
    assert ai_summary._fallbacks["timeout"] == 1 and not ai_summary.breaker_open()  # 늦은 완료가 상태를 바꾸지 않음


def test_prompt_rules_for_difference_and_line_layout():
    prompt = ai_summary.SYSTEM_PROMPT.format(lines_rule=ai_summary.LINES_RULE["compare"], max_chars=120)
    assert "빼서" not in prompt
    assert "차이는 diff에 있는 값만 씁니다. 그 밖의 차이·합·평균은 계산하지 않습니다." in prompt
    assert "2줄은 숫자 없는 내일 걷기 제안 한 문장만" in prompt and "수치는 모두 이 줄에" in prompt
    assert "수치 문장 1개와 숫자 없는 짧은 안내 1개" in ai_summary.LINES_RULE["home"]
    assert "수치는 모두 이 줄에" in ai_summary.LINES_RULE["daily"]


# ---------------------------------------------------------------- C: 검사 코드
def test_suggestion_line_with_a_number_is_format(seeded, db, llm):
    llm(FakeClient(GOOD_COMPARE.replace("내일도 편하게", "내일도 3분 동안 편하게")))  # 3은 입력에 있는 숫자지만 제안에는 쓰지 않음
    assert get_summary(seeded)["source"] == "template"
    assert [r["fallback_reason"] for r in stored(db, seeded)] == ["format"]


def test_home_only_the_last_sentence_is_checked_for_numbers():
    facts = {"kind": "home", "day": {"label": "12월 3일", "steps": 5000, "walk_minutes": 40}}
    ok, reason = ai_summary.validate("home", "12월 3일에는 5,000걸음, 40분 걸었어요. 오늘도 편하게 걸어 보세요.", facts)
    assert ok, reason
    for text in ("12월 3일에는 5,000걸음 걸었어요. 오늘도 40분 걸어 보세요.",    # 안내 문장에 숫자
                 "12월 3일에는 5,000걸음 걸었어요. 오늘도 12월 3일처럼 걸어 보세요."):
        assert ai_summary.validate("home", text, facts) == (None, "format")
    # 수치 문장이 여러 개여도 마지막 문장만 숫자 없으면 통과
    assert ai_summary.validate("home", "12월 3일에 5,000걸음을 걸었어요. 걸은 시간은 40분이에요. 오늘도 편하게 걸어 보세요.", facts)[0]


def test_home_suggestion_after_first_sentence_with_a_number_is_format():
    facts = {"kind": "home", "day": FACTS["days"][0]}
    ok, _ = ai_summary.validate("home", "12월 3일에는 5,000걸음 걸었어요. 오늘도 편하게 걸어 보세요.", facts)
    assert ok
    lines, reason = ai_summary.validate("home", "12월 3일에는 5,000걸음 걸었어요. 오늘도 40분 걸어 보세요.", facts)
    assert lines is None and reason == "format"


def test_stride_word_is_format_not_banned_word(seeded, db, llm):
    llm(FakeClient(GOOD_COMPARE.replace("덜 걸었어요", "덜 걸었고 보폭 간격은 0.5초예요")))
    assert get_summary(seeded)["source"] == "template"
    assert [r["fallback_reason"] for r in stored(db, seeded)] == ["format"]


def test_percent_without_p_is_format():
    wrong, reason = ai_summary.validate("compare", "뒤꿈치 착지가 1% 높았어요." + SECOND, FACTS)  # 1은 diff(%p)
    assert wrong is None and reason == "format"
    right, _ = ai_summary.validate("compare", "뒤꿈치 착지가 1%p 높았어요." + SECOND, FACTS)
    assert right
    lines, reason = ai_summary.validate("compare", "걷기 시간이 23% 늘었어요." + SECOND, FACTS)  # %는 뒤꿈치 비율에만
    assert lines is None and reason == "format"
    ok, _ = ai_summary.validate("compare", "뒤꿈치 착지는 72%예요." + SECOND, FACTS)  # 실제 비율은 %로 씀
    assert ok
    # diff와 같은 값이 실제 비율이기도 하면(애매하면) 막지 않음
    both = {"days": [{**FACTS["days"][0], "heel_strike_pct": 50}, {**FACTS["days"][1], "heel_strike_pct": 51}],
            "diff": {**FACTS["diff"], "heel_strike_pct": {"value": 1, "direction": "up"}}}
    assert ai_summary.validate("compare", "뒤꿈치 착지는 50%에서 51%였어요." + SECOND, both)[0]


def test_period_is_added_by_code_before_saving(seeded, db, llm):
    llm(FakeClient(GOOD_COMPARE.replace("걸었어요.", "걸었어요").replace("보세요.", "보세요")))
    summary = get_summary(seeded)
    assert summary["source"] == "llm" and all(line.endswith(".") for line in summary["text_lines"])
    assert stored(db, seeded)[0]["summary_text"] == GOOD_COMPARE


def test_period_added_line_must_still_fit_the_length_limit():
    line = "가" * 120  # 120자에 마침표를 붙이면 121자 → 길이 위반
    lines, reason = ai_summary.validate("compare", line + "\n내일도 걸어 보세요", FACTS)
    assert lines is None and reason == "format"


# ---------------------------------------------------------------- 3e: 입력에 없는 항목 · 방향 · 순서
def facts_with(**directions):
    """FACTS에서 항목별 방향만 바꾼 입력 (값은 그대로)."""
    diff = {key: {**item, "direction": directions.get(key, item["direction"])} for key, item in FACTS["diff"].items()}
    return {**FACTS, "diff": diff}


@pytest.mark.parametrize("phrase", ["기록이 없어요", "기록 없이", "측정되지 않았어요", "측정 안 됐어요", "데이터가 없어요"])
def test_saying_an_item_is_missing_is_format(phrase):
    text = f"12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 늘었고 박자 간격은 {phrase}." + SECOND
    assert ai_summary.validate("compare", text, FACTS) == (None, "format")
    assert ai_summary.validate("home", f"12월 3일에는 5,000걸음 걸었어요. 디딘 시간은 {phrase}.",
                               {"kind": "home", "day": FACTS["days"][0]}) == (None, "format")


def test_direction_words_must_follow_the_server_direction():
    up = "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 늘었어요." + SECOND
    down_text = "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 줄었어요." + SECOND
    assert ai_summary.validate("compare", up, FACTS)[0]                                   # up + 늘었 → 통과
    assert ai_summary.validate("compare", down_text, FACTS) == (None, "format")           # up인데 줄었
    for word in ("적었어요", "덜 걸었어요", "줄어들었어요"):
        text = f"12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 {word}." + SECOND
        assert ai_summary.validate("compare", text, FACTS) == (None, "format"), word
    down = facts_with(steps="down")
    assert ai_summary.validate("compare", down_text, down)[0]
    for word in ("많았어요", "늘었어요", "더 걸었어요"):
        text = f"12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 {word}." + SECOND
        assert ai_summary.validate("compare", text, down) == (None, "format"), word


def test_direction_check_does_not_block_other_items_in_the_same_sentence():
    down = facts_with(steps="down")  # 걸음은 줄고, 시간·먼저 닿는 곳은 up
    for text in ("12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 줄었고, 걷는 시간이 23분 늘었어요.",
                 "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 줄었고 먼저 닿는 곳이 1%p 늘었어요.",  # 쉼표 없이 이어도 절을 나눔
                 "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 줄었고, 나머지는 같았어요."):
        lines, reason = ai_summary.validate("compare", text + SECOND, down)
        assert lines, (text, reason)
    # 숫자 없이 "뒤꿈치부터 딛는 걸음"을 말하는 절은 걸음 수 절이 아님
    ok, reason = ai_summary.validate("compare", "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 줄었고, 뒤꿈치부터 딛는 걸음이 늘었어요." + SECOND, down)
    assert ok, reason
    # same이면 방향 검사는 하지 않음
    assert ai_summary.validate("compare", "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 늘었어요." + SECOND, facts_with(steps="same"))[0]


@pytest.mark.parametrize("text", [
    "앞 날짜보다 뒤 날짜에는 걸음 수가 2,712걸음 늘었어요.",
    "앞 12월 3일보다 뒤 12월 17일에는 걸음 수가 2,712걸음 늘었어요.",
    "12월 3일보다 뒤 날짜에는 걸음 수가 2,712걸음 늘었어요.",
])
def test_copying_the_prompt_example_instead_of_dates_is_format(text):
    assert ai_summary.validate("compare", text + SECOND, FACTS) == (None, "format")


def test_date_order_is_before_then_after():
    ok, reason = ai_summary.validate("compare", "12월 3일보다 12월 17일에는 걸음 수가 2,712걸음 늘었어요." + SECOND, FACTS)
    assert ok, reason
    reversed_text = "12월 17일은 12월 3일보다 걸음 수가 2,712걸음 늘었어요." + SECOND
    assert ai_summary.validate("compare", reversed_text, FACTS) == (None, "format")
    # 날짜를 하나만 쓰면 순서를 따지지 않음
    assert ai_summary.validate("compare", "12월 17일에는 걸음 수가 2,712걸음 늘었어요." + SECOND, FACTS)[0]


def test_server_decides_the_direction_from_date_a_to_date_b(seeded, llm):
    fake = llm(FakeClient(GOOD_COMPARE))
    get_summary(seeded, DAY_A, DAY_B)   # A(700걸음) → B(400걸음): down
    get_summary(seeded, DAY_B, DAY_A)   # 순서를 바꾸면 up. days도 [B, A] 순서
    first, second = (json.loads(call["messages"][1]["content"]) for call in fake.calls)
    assert [d["label"] for d in first["days"]] == [label(DAY_A), label(DAY_B)]
    assert [d["label"] for d in second["days"]] == [label(DAY_B), label(DAY_A)]
    assert {k: v["direction"] for k, v in first["diff"].items()} == {"steps": "down", "walk_minutes": "down", "heel_strike_pct": "down"}
    assert {k: v["direction"] for k, v in second["diff"].items()} == {"steps": "up", "walk_minutes": "up", "heel_strike_pct": "up"}
    assert first["diff"]["steps"]["value"] == second["diff"]["steps"]["value"] == 300  # 값은 절댓값


def test_prompt_has_the_direction_order_missing_item_and_two_item_rules():
    prompt = ai_summary.SYSTEM_PROMPT.format(lines_rule=ai_summary.LINES_RULE["compare"], max_chars=120)
    assert "입력에 없는 항목은 언급하지 않습니다. '기록이 없다', '측정되지 않았다'고 쓰지 않습니다." in prompt
    assert "{첫째 날짜}보다 {둘째 날짜}에는" in prompt and "label(예: 11월 3일)을 그대로" in prompt and "순서를 바꾸지 않고" in prompt
    assert "모두 같았어요" in prompt
    assert "up은 '늘었어요/많았어요', down은 '줄었어요/적었어요', same은 '같았어요'" in prompt
    assert "달라진) 항목만 최대 2개" in prompt and "'나머지는 같았어요'" in prompt


def item(value, direction):
    return {"value": value, "direction": direction}


def template_for(steps, minutes, heel):
    facts = {"days": FACTS["days"], "diff": {"steps": steps, "walk_minutes": minutes, "heel_strike_pct": heel}}
    lines = sentences.summary_compare_lines(facts)
    assert ai_summary.validate("compare", "\n".join(lines), facts) == (lines, None)  # 템플릿도 같은 검사를 통과
    return lines[0]


def test_compare_template_uses_the_same_directions_order_and_two_item_limit():
    same = item(0, "same")
    assert template_for(item(80, "up"), same, same) == "12월 3일보다 12월 17일에는 걸음 수가 80걸음 늘었고, 나머지는 같았어요."
    assert template_for(item(1200, "down"), item(2, "up"), same) == \
        "12월 3일보다 12월 17일에는 걸음 수가 1,200걸음 줄었고, 걷는 시간이 2분 늘었고, 나머지는 같았어요."
    assert template_for(same, same, item(30, "down")) == "12월 3일보다 12월 17일에는 먼저 닿는 곳이 30%p 줄었고, 나머지는 같았어요."
    assert template_for(item(80, "up"), item(2, "down"), same) == "12월 3일보다 12월 17일에는 걸음 수가 80걸음 늘었고, 걷는 시간이 2분 줄었고, 나머지는 같았어요."
    # 달라진 항목이 3개면 앞의 2개만 쓰고, "나머지는 같았어요"로 묶지 않음
    assert template_for(item(80, "up"), item(2, "down"), item(30, "down")) == \
        "12월 3일보다 12월 17일에는 걸음 수가 80걸음 늘었고, 걷는 시간이 2분 줄었어요."
    assert template_for(same, same, same) == "12월 3일과 12월 17일은 모두 같았어요."
    # 비교할 값이 없는 항목이 있으면 "나머지는 같았어요"로 묶지 않음
    assert template_for(item(80, "up"), item(None, None), same) == "12월 3일보다 12월 17일에는 걸음 수가 80걸음 늘었어요."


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
    home_facts = json.loads(fake.calls[1]["messages"][1]["content"])
    assert home_facts == {"kind": "home", "day": {"label": label(DAY_B), "steps": 400, "walk_minutes": 3}}  # 날짜·걸음·분만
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


# ---------------------------------------------------------------- 하루 호출 상한 · 오늘 요약 갱신 간격
def test_daily_call_limit_stops_calls_and_resets_next_day(seeded, db, llm, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="allways.ai_summary")
    def reply(call):  # 어느 두 날짜든 통과하는 숫자 없는 문장
        days = json.loads(call["messages"][1]["content"])["days"]
        return f"{days[0]['label']}보다 {days[1]['label']}에는 조금 달랐어요.\n내일도 편하게 걸어 보세요."
    fake = llm(FakeClient(reply), daily_call_limit=1)
    day = [TODAY]
    monkeypatch.setattr(ai_summary, "_seoul_today", lambda: day[0])
    assert get_summary(seeded, DAY_A, DAY_B)["source"] == "llm" and len(fake.calls) == 1
    over = get_summary(seeded, DAY_B, DAY_A)  # 상한 도달: SDK를 부르지 않고 규칙 문장
    assert over["source"] == "template" and len(fake.calls) == 1
    assert get_summary(seeded, DAY_B, DAY_A)["source"] == "template" and len(fake.calls) == 1
    assert len(stored(db, seeded)) == 1 and ai_summary._fallbacks["disabled"] == 2  # 규칙 문장은 저장하지 않음
    assert get_summary(seeded, DAY_A, DAY_B)["source"] == "llm" and len(fake.calls) == 1  # 저장본은 상한과 상관없이 씀
    reached = [r.getMessage() for r in caplog.records if "daily_call_limit" in r.getMessage()]
    assert reached == ["ai_summary daily_call_limit reached"]  # 도달 사실만, 하루에 한 번
    day[0] = TODAY + timedelta(days=1)  # 서울 날짜가 바뀌면 다시 센다
    assert get_summary(seeded, DAY_B, DAY_A)["source"] == "llm" and len(fake.calls) == 2


def test_daily_call_limit_default_is_300_and_breaker_open_does_not_count(monkeypatch):
    assert ai_summary.settings.rules["ai"]["daily_call_limit"] == 300
    monkeypatch.setattr(ai_summary, "settings", replace(ai_summary.settings, rules={
        **ai_summary.settings.rules, "ai": {**ai_summary.settings.rules["ai"], "daily_call_limit": 3}}))
    monkeypatch.setattr(ai_summary, "_seoul_today", lambda: TODAY)
    assert [ai_summary.reserve_call() for _ in range(5)] == [True, True, True, False, False]


def test_today_home_summary_refreshes_only_every_30_minutes(seeded, db, llm, monkeypatch):
    def reply(call):
        day = json.loads(call["messages"][1]["content"])["day"]
        return f"{day['label']}에는 {day['steps']}걸음 걸었어요."
    fake = llm(FakeClient(reply))
    assert ai_summary.settings.rules["ai"]["today_refresh_min"] == 30
    start, skew = datetime.now(timezone.utc), [timedelta(0)]
    monkeypatch.setattr(ai_summary, "_now", lambda: start + skew[0])
    monkeypatch.setattr(ai_summary, "_seoul_today", lambda: DAY_B)  # DAY_B를 "오늘"로 본다
    client, _, operator, pseudonym = seeded
    url = f"/api/participants/{pseudonym}/analysis/daily"

    def home():
        reply = client.get(url, headers=operator, params={"date": DAY_B.isoformat(), "kind": "home"})
        assert reply.status_code == 200, reply.text
        return reply.json()

    first = home()
    assert first["text_lines"] == [f"{label(DAY_B)}에는 400걸음 걸었어요."] and len(fake.calls) == 1
    Walker(client, operator, pseudonym).upload(DAY_B, 15, steps_of(40, 700, 1000, ["heel"] * 40),
                                               steps_of(40, 700, 1000, ["heel"] * 40))  # 걸음 수가 480으로 달라짐
    skew[0] = timedelta(minutes=29)
    again = home()  # 30분 안: 입력이 달라도 저장된 요약 그대로
    assert again["text_lines"] == first["text_lines"] and again["created_at"] == first["created_at"]
    assert len(fake.calls) == 1 and len(stored(db, seeded)) == 1
    skew[0] = timedelta(minutes=31)
    renewed = home()  # 30분 지남: 새로 만듦
    assert renewed["text_lines"] == [f"{label(DAY_B)}에는 480걸음 걸었어요."] and len(fake.calls) == 2
    assert len(stored(db, seeded)) == 2
    skew[0] = timedelta(minutes=45)
    assert home()["text_lines"] == renewed["text_lines"] and len(fake.calls) == 2  # 새 요약 기준으로 다시 30분


def test_today_daily_summary_uses_same_interval_and_past_dates_do_not(seeded, db, llm, monkeypatch):
    fake = llm(FakeClient(lambda call: (lambda d: f"{d['label']}에는 {d['steps']}걸음, {d['walk_minutes']}분 걸었어요.\n내일도 편하게 걸어 보세요.")(
        json.loads(call["messages"][1]["content"])["day"])))
    start, skew = datetime.now(timezone.utc), [timedelta(0)]
    monkeypatch.setattr(ai_summary, "_now", lambda: start + skew[0])
    today = [DAY_B]
    monkeypatch.setattr(ai_summary, "_seoul_today", lambda: today[0])
    client, _, operator, pseudonym = seeded
    url = f"/api/participants/{pseudonym}/analysis/daily"
    ask = lambda: client.get(url, headers=operator, params={"date": DAY_B.isoformat(), "kind": "daily"}).json()
    first = ask()
    Walker(client, operator, pseudonym).upload(DAY_B, 15, steps_of(40, 700, 1000, ["heel"] * 40),
                                               steps_of(40, 700, 1000, ["heel"] * 40))
    skew[0] = timedelta(minutes=10)
    assert ask()["created_at"] == first["created_at"] and len(fake.calls) == 1
    today[0] = TODAY  # DAY_B가 지난 날짜가 되면 갱신 간격 없이 입력(해시)이 같을 때만 저장본을 씁니다
    changed = ask()
    assert len(fake.calls) == 2 and changed["text_lines"][0].startswith(f"{label(DAY_B)}에는 480걸음")
    assert ask()["created_at"] == changed["created_at"] and len(fake.calls) == 2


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
    "diff": {"steps": {"value": 2712, "direction": "up"}, "walk_minutes": {"value": 23, "direction": "up"},
             "heel_strike_pct": {"value": 1, "direction": "up"}}}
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
        assert all(len(line) <= 120 and line.endswith(".") for line in lines)  # 마침표로 끝남
        assert "보폭" not in text
    assert not any(ch.isdigit() for ch in sentences.summary_compare_lines(FACTS)[-1])  # 제안 줄에 숫자 없음
    assert not any(ch.isdigit() for ch in sentences.summary_daily_lines({"day": FACTS["days"][0]})[-1])
    for kind in ("compare", "daily", "home"):
        assert all(line.endswith(".") for line in sentences.summary_collecting_lines(kind))
    ok, reason = ai_summary.validate("compare", "\n".join(sentences.summary_compare_lines(FACTS)), FACTS)
    assert ok and reason is None


def test_home_template_uses_only_date_steps_and_minutes():
    day = {"label": "12월 3일", "steps": 5000, "walk_minutes": 40}
    assert sentences.summary_home_line({"day": day}) == ["12월 3일에는 5,000걸음, 40분 걸었어요."]
    assert sentences.summary_home_line({"day": {**day, "walk_minutes": None}}) == ["12월 3일에는 5,000걸음 걸었어요."]


def test_input_hash_is_stable_regardless_of_key_order():
    a = {"kind": "home", "day": {"steps": 1, "label": "12월 3일"}}
    b = {"day": {"label": "12월 3일", "steps": 1}, "kind": "home"}
    assert ai_summary.input_sha256(a) == ai_summary.input_sha256(b) and len(ai_summary.input_sha256(a)) == 64
