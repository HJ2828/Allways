"""실제 OpenAI 수동 확인의 호출 상한 안전장치. 가짜 클라이언트만 쓰고 네트워크를 쓰지 않습니다."""
import os
import subprocess
import sys
from dataclasses import replace
from pathlib import Path

import pytest

import real_openai_guard as guard
from app import ai_summary
from manual_real_openai import CASES, planned_calls
from test_ai_summary import FakeClient

BACKEND = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("value", [None, "", " ", "0", "-3", "abc", "1.5", "11개"])
def test_missing_zero_or_invalid_cap_is_refused(value):
    environ = {} if value is None else {guard.ENV_MAX_CALLS: value}
    with pytest.raises(guard.GuardError, match="ALLWAYS_REAL_OPENAI_MAX_CALLS"):
        guard.read_max_calls(environ)


def test_valid_cap_is_read():
    assert guard.read_max_calls({guard.ENV_MAX_CALLS: "11"}) == 11
    assert guard.read_max_calls({guard.ENV_MAX_CALLS: " 12 "}) == 12


def test_planned_calls_is_counted_before_running_and_checked_against_the_cap():
    assert planned_calls() == len(CASES) + 3 + 3 == 11
    guard.check_plan(planned_calls(), 11)  # 같으면 통과
    with pytest.raises(guard.GuardError, match="11건이 승인된 상한 10건을 넘어"):
        guard.check_plan(planned_calls(), 10)


def test_recorder_stops_before_calling_the_sdk_once_the_cap_is_reached():
    sent = []

    def original(kind, facts):
        sent.append(kind)
        return "문장", {"input": 100, "output": 10, "reasoning": 0}

    calls = []
    recorded = guard.capped_recorder(original, calls, 2)
    recorded("compare", {"a": 1})
    recorded("daily", {"a": 2})
    with pytest.raises(guard.GuardError, match="상한 2건에 도달"):
        recorded("home", {"a": 3})
    assert sent == ["compare", "daily"] and len(calls) == 2  # 세 번째는 original(=SDK)에 가지 않음


def test_failed_calls_also_count_toward_the_cap_and_keep_only_error_kind():
    def original(kind, facts):
        raise TimeoutError("secret-detail sk-xxxx")

    calls = []
    recorded = guard.capped_recorder(original, calls, 1)
    with pytest.raises(TimeoutError):
        recorded("compare", {})
    with pytest.raises(guard.GuardError):
        recorded("compare", {})
    assert calls[0]["error"] == "TimeoutError" and "secret" not in str(calls[0])


def test_summary_totals_and_estimated_cost():
    calls = [{"tokens": {"input": 500, "output": 50, "reasoning": 0}}, {"tokens": {"input": 500, "output": 50, "reasoning": 7}},
             {"error": "APITimeoutError"}]  # 응답을 못 받은 호출
    summary = guard.summarize(calls)
    assert summary == {"calls": 3, "unanswered": 1, "input_tokens": 1000, "output_tokens": 100,
                       "reasoning_tokens": 7, "estimated_cost_usd": 0.00032}  # 1000×0.20/1e6 + 100×1.20/1e6
    text = guard.format_summary(summary)
    assert "실제 호출 3건" in text and "입력 1,000토큰" in text and "$0.0003" in text
    assert "입력 $0.2/출력 $1.2" in text and "응답 못 받은 1건" in text


def test_guarded_ask_llm_with_a_fake_client_never_goes_past_the_cap(monkeypatch):
    """ai_summary.ask_llm을 감싸도 가짜 클라이언트로만 나가고, 상한을 넘으면 클라이언트가 불리지 않습니다."""
    fake = FakeClient("12월 3일에는 5,000걸음 걸었어요. 가볍게 걸어 보세요.")
    monkeypatch.setattr(ai_summary, "settings", replace(ai_summary.settings, openai_api_key="test-key", openai_model="test-model"))
    monkeypatch.setattr(ai_summary, "_client", lambda key, timeout: fake)
    calls = []
    recorded = guard.capped_recorder(ai_summary.ask_llm, calls, 1)
    facts = {"kind": "home", "day": {"label": "12월 3일", "steps": 5000, "walk_minutes": 40}}
    text, tokens = recorded("home", facts)
    assert text.startswith("12월 3일") and tokens == {"input": 211, "output": 57, "reasoning": 13}
    with pytest.raises(guard.GuardError):
        recorded("home", facts)
    assert len(fake.calls) == 1
    assert guard.summarize(calls)["calls"] == 1 and guard.summarize(calls)["input_tokens"] == 211


@pytest.mark.parametrize("cap,message", [(None, "ALLWAYS_REAL_OPENAI_MAX_CALLS"), ("0", "ALLWAYS_REAL_OPENAI_MAX_CALLS"),
                                         ("5", "11건이 승인된 상한 5건을 넘어")])
def test_manual_check_refuses_to_run_without_enough_approval(cap, message):
    """수동 확인 파일을 하위 pytest로 돌리면, DB나 OpenAI에 닿기 전에 거부됩니다."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(("ALLWAYS_", "OPENAI_"))}
    env["ALLWAYS_REAL_OPENAI"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"  # 윈도우에서 하위 프로세스 출력이 깨지지 않게
    env["PYTHONUTF8"] = "1"
    if cap is not None:
        env[guard.ENV_MAX_CALLS] = cap
    run = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/manual_real_openai.py"],
                         cwd=BACKEND, env=env, capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert run.returncode != 0
    output = (run.stdout or "") + (run.stderr or "")
    assert "실행 거부" in output and message in output
