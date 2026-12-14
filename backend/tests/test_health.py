"""GET /health: 배포 환경 상태 확인. DB를 부르지 않습니다 (기존 /api/health는 DB를 확인합니다)."""
from fastapi.testclient import TestClient

from app.db import get_conn
from app.main import app


def test_health_does_not_touch_the_database():
    def forbidden():
        raise AssertionError("/health must not open a database connection")

    app.dependency_overrides[get_conn] = forbidden
    try:
        reply = TestClient(app).get("/health")
    finally:
        app.dependency_overrides.clear()
    assert reply.status_code == 200 and reply.json() == {"ok": True}


def test_health_needs_no_login():
    reply = TestClient(app).get("/health")
    assert reply.status_code == 200 and "authorization" not in reply.request.headers
