"""수동 확인: backend/.env의 OPENAI_API_KEY·OPENAI_MODEL로 실제 OpenAI를 부릅니다 (비용 발생).
사용자 승인을 받은 뒤에만 돌립니다. ALLWAYS_REAL_OPENAI=1 과 ALLWAYS_REAL_OPENAI_MAX_CALLS=<승인된 최대 호출 수>가 모두 있어야 하고,
예정 호출 수가 상한을 넘으면 아무것도 부르지 않고 거부합니다 (real_openai_guard.py). 결과는 ALLWAYS_G_OUT 파일에 JSON으로 씁니다 (키는 쓰지 않음).
파일 이름이 test_로 시작하지 않아 평소 pytest에는 잡히지 않습니다."""
import json
import os
import time
from datetime import timedelta
from dataclasses import replace
from pathlib import Path

import pytest

import real_openai_guard as guard
from app import ai_summary
from test_analysis import TODAY, Walker, db, register, steps_of, strikes  # noqa: F401


# 비교 5쌍: (경우, A날 명세, B날 명세). 명세 = (왼발 걸음, 오른발 걸음, 걸음 간격 ms, 발당 뒤꿈치 비율)
CASES = [
    ("걸음이 늘어난 날", (100, 100, 1000, 0.5), (140, 140, 1000, 0.5)),
    ("걸음이 줄어든 날", (140, 140, 1000, 0.5), (90, 90, 1000, 0.5)),
    ("걸음이 같은 날", (110, 110, 1000, 0.5), (110, 110, 1000, 0.5)),
    ("먼저 닿는 곳 비율이 낮아진 날", (100, 100, 1000, 0.8), (100, 100, 1000, 0.5)),
    ("걷는 시간만 다른 날", (150, 150, 800, 0.5), (150, 150, 1600, 0.5)),
]


def upload_day(walker, day, spec):
    left, right, stride, heel_ratio = spec
    sides = []
    for count in (left, right):
        heel = round(count * heel_ratio)
        sides.append(steps_of(count, 600, stride, strikes(heel, count - heel, "forefoot")))
    walker.upload(day, 9, *sides)


def seed(client, operator, pseudonym):
    """날짜 10개(쌍마다 2개)를 올립니다. 반환: [(경우, A날, B날)]"""
    walker = Walker(client, operator, pseudonym)
    walker.started = walker.started - timedelta(days=20)
    pairs = []
    for index, (name, spec_a, spec_b) in enumerate(CASES):
        day_a, day_b = TODAY - timedelta(days=20 - 2 * index), TODAY - timedelta(days=19 - 2 * index)
        upload_day(walker, day_a, spec_a)
        upload_day(walker, day_b, spec_b)
        pairs.append((name, day_a, day_b))
    return pairs


def planned_calls() -> int:
    """이 확인이 부를 예정 호출 수: 비교 5쌍 + 하루 3 + 홈 3 (같은 입력을 다시 부르는 캐시 확인은 호출이 아님)."""
    return len(CASES) + 3 + 3


@pytest.fixture(autouse=True)
def approved_budget():
    """DB를 만들기 전에(autouse가 먼저 실행됨) 승인된 상한을 확인합니다. 없거나 모자라면 여기서 중단."""
    try:
        max_calls = guard.read_max_calls(os.environ)
        guard.check_plan(planned_calls(), max_calls)
    except guard.GuardError as error:
        pytest.fail(f"실행 거부: {error}", pytrace=False)
    return max_calls


def test_real_openai_report(approved_budget, db):  # noqa: F811
    assert ai_summary.enabled(), "backend/.env의 OPENAI_API_KEY·OPENAI_MODEL이 필요합니다"
    if os.getenv("ALLWAYS_G_EFFORT"):  # config.json은 건드리지 않고 이 실행에서만 추론 강도를 바꿔 봅니다
        rules = {**ai_summary.settings.rules, "ai": {**ai_summary.ai_rules(), "reasoning_effort": os.environ["ALLWAYS_G_EFFORT"]}}
        ai_summary.settings = replace(ai_summary.settings, rules=rules)
    client, person, _users, _dsn = db
    _, _, operator = person(False, approved=True)
    pseudonym = register(client, operator, False)["pseudonym"]
    pairs = seed(client, operator, pseudonym)

    calls = []
    original = ai_summary.ask_llm

    recorded = guard.capped_recorder(original, calls, approved_budget)
    ai_summary.ask_llm = recorded
    rejected = []  # 수동 확인 파일에만 거절된 원문을 남김 (서버 로그에는 남기지 않음)
    original_validate = ai_summary.validate

    def spying_validate(kind, text, facts):
        lines, reason = original_validate(kind, text, facts)
        if reason:
            rejected.append({"kind": kind, "reason": reason, "text": text})
        return lines, reason

    ai_summary.validate = spying_validate
    base = f"/api/participants/{pseudonym}/analysis"
    plan = [("compare", {"date_a": a.isoformat(), "date_b": b.isoformat()}) for _, a, b in pairs]
    plan += [("daily", {"date": b.isoformat(), "kind": "daily"}) for _, _, b in pairs[:3]]
    plan += [("home", {"date": b.isoformat(), "kind": "home"}) for _, _, b in pairs[:3]]
    assert len(plan) == planned_calls()
    results = []
    try:
        for kind, params in plan:
            path = "compare/summary" if kind == "compare" else "daily"
            before, n_before = dict(ai_summary._fallbacks), len(calls)
            started = time.monotonic()
            reply = client.get(f"{base}/{path}", headers=operator, params=params)
            wall = int((time.monotonic() - started) * 1000)
            body = reply.json() if reply.status_code == 200 else {}
            reasons = [k for k, v in ai_summary._fallbacks.items() if v > before.get(k, 0)]
            results.append({"case": pairs[len(results)][0] if kind == "compare" else None, "kind": kind, "http": reply.status_code, "wall_ms": wall, "source": body.get("source"),
                            "fallback_reason": reasons[0] if reasons else None, "ai_call": calls[n_before:],
                            "lines": body.get("text_lines")})
        # 같은 입력 한 번 더 → 캐시
        n_before = len(calls)
        first = next((i for i, r in enumerate(results[:5]) if r["source"] == "llm"), 0)
        started = time.monotonic()
        again = client.get(f"{base}/compare/summary", headers=operator, params=plan[first][1])
        cache = {"pair": first + 1, "wall_ms": int((time.monotonic() - started) * 1000), "ai_calls": len(calls) - n_before,
                 "same_text": again.json()["text_lines"] == results[first]["lines"], "source": again.json()["source"]}
        time.sleep(1)  # 시간 초과로 버려진 호출이 끝나도록 잠시 기다림
    finally:
        ai_summary.ask_llm = original
        ai_summary.validate = original_validate
        print("\n" + guard.format_summary(guard.summarize(calls)))  # 실제 호출 수·토큰·예상 비용
    out = {"model": ai_summary.settings.openai_model, "reasoning_effort": ai_summary.ai_rules().get("reasoning_effort"),
           "max_completion_tokens": ai_summary.ai_rules()["max_completion_tokens"], "results": results, "cache": cache,
           "fallback_totals": dict(ai_summary._fallbacks), "rejected": rejected,
           "summary": guard.summarize(calls)}
    Path(os.environ["ALLWAYS_G_OUT"]).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    assert all(r["http"] == 200 for r in results)
