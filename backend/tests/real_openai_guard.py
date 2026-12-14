"""실제 OpenAI 수동 확인(manual_real_openai.py)의 비용 안전장치.

- 호출 상한(ALLWAYS_REAL_OPENAI_MAX_CALLS)이 없거나 0이면 실행을 거부합니다.
- 실행 전에 예정 호출 수를 세어 상한을 넘으면 거부하고, 실행 중에도 상한을 넘는 호출은 SDK에 보내지 않습니다.
- 끝나면 실제 호출 수·토큰 합계·예상 비용을 보여 줍니다.
이 모듈은 네트워크를 쓰지 않습니다 (시험은 가짜 클라이언트만 사용).
"""
import threading
import time

ENV_MAX_CALLS = "ALLWAYS_REAL_OPENAI_MAX_CALLS"
# 공식 가격 페이지(developers.openai.com/api/docs/pricing)에서 확인한 gpt-5.6-luna Standard 단가, 100만 토큰당 USD
PRICE_INPUT_PER_M = 0.20
PRICE_OUTPUT_PER_M = 1.20


class GuardError(RuntimeError):
    """승인되지 않았거나 상한을 넘는 실제 호출."""


def read_max_calls(environ) -> int:
    raw = str(environ.get(ENV_MAX_CALLS, "")).strip()
    if not raw.isdigit() or int(raw) <= 0:
        raise GuardError(f"{ENV_MAX_CALLS}에 1 이상의 정수(승인받은 최대 호출 수)를 넣어야 실행됩니다. 현재 값: {raw or '없음'}")
    return int(raw)


def check_plan(planned: int, max_calls: int) -> None:
    if planned > max_calls:
        raise GuardError(f"예정 호출 {planned}건이 승인된 상한 {max_calls}건을 넘어 실행을 거부합니다.")


def capped_recorder(original, calls: list, max_calls: int):
    """original(kind, facts)을 감싸 호출을 기록하고, 상한을 넘는 호출은 original을 부르지 않고 GuardError를 냅니다.
    기록은 호출을 시작할 때 자리를 만들고 끝나면 같은 자리를 채웁니다 (늦게 끝나도 섞이지 않음)."""
    lock = threading.Lock()

    def recorded(kind, facts):
        with lock:
            if len(calls) >= max_calls:
                raise GuardError(f"승인된 호출 상한 {max_calls}건에 도달해 더 부르지 않습니다.")
            record = {"kind": kind, "ms": None, "facts": facts}
            calls.append(record)
        started = time.monotonic()
        try:
            text, tokens = original(kind, facts)
        except Exception as error:  # 메시지에는 키 일부가 섞일 수 있어 종류와 상태 코드만 남김
            record.update(ms=int((time.monotonic() - started) * 1000), error=type(error).__name__,
                          status=getattr(error, "status_code", None))
            raise
        record.update(ms=int((time.monotonic() - started) * 1000), tokens=tokens)
        return text, tokens

    return recorded


def summarize(calls: list) -> dict:
    tokens = [call.get("tokens") or {} for call in calls]
    input_tokens = sum(t.get("input") or 0 for t in tokens)
    output_tokens = sum(t.get("output") or 0 for t in tokens)
    return {
        "calls": len(calls),
        "unanswered": sum(1 for call in calls if not call.get("tokens")),  # 시간 초과·오류: 토큰을 알 수 없어 비용에 빠짐
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "reasoning_tokens": sum(t.get("reasoning") or 0 for t in tokens),
        "estimated_cost_usd": round(input_tokens * PRICE_INPUT_PER_M / 1e6 + output_tokens * PRICE_OUTPUT_PER_M / 1e6, 6),
    }


def format_summary(summary: dict) -> str:
    text = (f"[실제 OpenAI 확인] 실제 호출 {summary['calls']}건 | 입력 {summary['input_tokens']:,}토큰 | "
            f"출력 {summary['output_tokens']:,}토큰(추론 {summary['reasoning_tokens']:,}) | "
            f"예상 비용 ${summary['estimated_cost_usd']:.4f} (입력 ${PRICE_INPUT_PER_M}/출력 ${PRICE_OUTPUT_PER_M} per 1M 토큰 기준)")
    if summary["unanswered"]:
        text += f" | 응답 못 받은 {summary['unanswered']}건은 토큰을 알 수 없어 비용에 포함되지 않음"
    return text
