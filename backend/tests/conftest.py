"""모든 테스트에서 실제 OpenAI를 부르지 않게 막습니다. backend/.env에 키가 있어도 테스트는 네트워크를 쓰지 않습니다.
AI 요약을 시험하는 테스트(test_ai_summary.py)만 가짜 클라이언트와 가짜 키를 직접 끼웁니다."""
import os
from dataclasses import replace

import pytest


def ai_summary_reset():
    from app import ai_summary
    ai_summary.reset_breaker()


@pytest.fixture(autouse=True)
def no_real_openai(monkeypatch):
    if os.getenv("ALLWAYS_REAL_OPENAI") == "1":  # manual_real_openai.py만 이 값으로 실행합니다 (러너 참고)
        ai_summary_reset()
        return
    from app import ai_summary
    monkeypatch.setattr(ai_summary, "settings", replace(ai_summary.settings, openai_api_key="", openai_model=""))
    ai_summary.reset_breaker()  # 서킷 브레이커 상태는 프로세스 메모리라 시험마다 비웁니다
