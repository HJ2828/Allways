"""S-04 AI분석 API: 날짜 목록·두 날 비교 (FR-AD-501, FR-UU-500·501·505~508).

실제 /sync로 올린 걸음을 로컬 PostgreSQL 집계 뷰에서 읽어 손으로 계산한 값과 견줍니다.
test_approved_20261214.py의 db fixture(일회용 DB, 인증 모의)를 그대로 씁니다. 로컬 DB가 없으면 skip됩니다.
"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest

from test_approved_20261214 import db, register  # noqa: F401  (db는 fixture)

SEOUL = ZoneInfo("Asia/Seoul")
TODAY = datetime.now(SEOUL).date()
DAY_A, DAY_B, DAY_C = TODAY - timedelta(days=10), TODAY - timedelta(days=3), TODAY - timedelta(days=1)


class Walker:
    """한 참여자의 한 세션에 시간대별 걸음 묶음을 올립니다. step_no는 발마다 이어서 매깁니다."""

    def __init__(self, client, headers, pseudonym):
        self.client, self.headers, self.path = client, headers, f"/api/participants/{pseudonym}/sync"
        self.session_id = str(uuid4())
        self.next_no = {"L": 0, "R": 0}
        self.started = datetime.combine(DAY_A - timedelta(days=2), datetime.min.time(), tzinfo=timezone.utc)

    def upload(self, day, hour, left, right):
        """left·right: [(stance_ms, stride_ms, strike_type, is_valid)] 걸음 목록"""
        steps = []
        for side, items, offset in (("L", left, 0), ("R", right, 5)):
            for index, (stance, stride, strike, valid) in enumerate(items):
                self.next_no[side] += 1
                at = datetime(day.year, day.month, day.day, hour, tzinfo=SEOUL) + timedelta(seconds=index * 10 + offset)
                steps.append({"side": side, "step_no": self.next_no[side], "contact_at": at.isoformat(),
                              "stance_ms": stance, "stride_ms": stride, "strike_type": strike, "is_valid": valid})
        body = {"batch_id": str(uuid4()), "trigger_type": "auto", "events": [], "steps": steps,
                "session": {"client_session_id": self.session_id, "device_type": "insole",
                            "measurement_context": "daily_walk", "dashboard_version": "test",
                            "started_at": self.started.isoformat(),
                            "devices": [{"side": "L", "sample_rate_hz": 50}, {"side": "R", "sample_rate_hz": 50}]}}
        reply = self.client.post(self.path, headers=self.headers, json=body)
        assert reply.status_code == 200, reply.text


def strikes(heel, other, other_type):
    return ["heel"] * heel + [other_type] * other


def steps_of(count, stance, stride, kinds):
    """kinds 앞쪽부터 착지 종류를 붙인 count개 걸음. stance가 (낮은 값, 높은 값)이면 번갈아 씁니다."""
    items = []
    for index in range(count):
        value = stance[index % 2] if isinstance(stance, tuple) else stance
        items.append((value, stride, kinds[index], True))
    return items


@pytest.fixture
def seeded(db):  # noqa: F811
    client, person, _users, _dsn = db
    _, _, operator = person(False, approved=True)
    participant = register(client, operator, False)
    walker = Walker(client, operator, participant["pseudonym"])
    # A날 9시: 왼발 300(지지 580/620 번갈아→평균 600ms, 뒤꿈치 240) · 오른발 300(지지 640, 뒤꿈치 180), 걸음 간격 1000ms
    walker.upload(DAY_A, 9,
                  steps_of(300, (580, 620), 1000, strikes(240, 60, "forefoot")),
                  steps_of(300, 640, 1000, strikes(180, 120, "unclear")))
    # A날 14시: 양발 50걸음씩, 지지 700ms, 간격 1200ms, 모두 뒤꿈치
    walker.upload(DAY_A, 14, steps_of(50, 700, 1200, ["heel"] * 50), steps_of(50, 700, 1200, ["heel"] * 50))
    # B날 9시: 왼발 200(지지 700, 뒤꿈치 100) · 오른발 200(지지 600, 뒤꿈치 100) + 무효 걸음 1개씩(세지 않아야 함)
    walker.upload(DAY_B, 9,
                  steps_of(200, 700, 1000, strikes(100, 100, "forefoot")) + [(9999, 5000, "heel", False)],
                  steps_of(200, 600, 1000, strikes(100, 100, "unclear")) + [(9999, 5000, "heel", False)])
    # C날 8시: 양발 10걸음씩(40 미만이라 비교할 수 없음)
    walker.upload(DAY_C, 8, steps_of(10, 600, 1000, ["heel"] * 10), steps_of(10, 600, 1000, ["heel"] * 10))
    return client, person, operator, participant["pseudonym"]


def compare(client, operator, pseudonym, a, b):
    return client.get(f"/api/participants/{pseudonym}/analysis/compare",
                      headers=operator, params={"date_a": a.isoformat(), "date_b": b.isoformat()})


def test_days_list_counts_only_days_with_steps_newest_first(seeded):
    client, _, operator, pseudonym = seeded
    reply = client.get(f"/api/participants/{pseudonym}/analysis/days", headers=operator)
    assert reply.status_code == 200 and reply.headers["cache-control"] == "no-store"
    assert reply.json()["days"] == [
        {"date": DAY_C.isoformat(), "steps": 20, "walk_minutes": 0},   # (10000+10000)/2ms = 0.17분 → 0
        {"date": DAY_B.isoformat(), "steps": 400, "walk_minutes": 3},  # 200000ms = 3.33분 → 3 (무효 걸음 제외)
        {"date": DAY_A.isoformat(), "steps": 700, "walk_minutes": 6},  # 300000 + 60000ms = 6.0분
    ]
    limited = client.get(f"/api/participants/{pseudonym}/analysis/days?limit=2", headers=operator)
    assert [d["date"] for d in limited.json()["days"]] == [DAY_C.isoformat(), DAY_B.isoformat()]
    for bad in (0, 61):
        assert client.get(f"/api/participants/{pseudonym}/analysis/days?limit={bad}", headers=operator).status_code == 422


def test_compare_totals_match_hand_calculation(seeded):
    client, _, operator, pseudonym = seeded
    reply = compare(client, operator, pseudonym, DAY_A, DAY_B)
    assert reply.status_code == 200, reply.text
    body = reply.json()
    assert reply.headers["cache-control"] == "no-store"
    assert set(body) == {"days", "hourly", "rhythm", "headlines", "ai_analysis"}  # AI 요약은 compare/summary에서 따로
    assert body["ai_analysis"] is None
    day_a, day_b = body["days"]
    # A: 700걸음(왼350·오350), 뒤꿈치 (240+180+100)/700 = 74.3%, 6.0분
    assert day_a == {"date": DAY_A.isoformat(), "steps": 700, "walk_minutes": 6, "heel_strike_pct": 74.3,
                     "strike_n": 700, "steps_left": 350, "steps_right": 350, "comparable": True}
    # B: 400걸음, 뒤꿈치 200/400 = 50.0%, 3.33분 → 3
    assert day_b == {"date": DAY_B.isoformat(), "steps": 400, "walk_minutes": 3, "heel_strike_pct": 50.0,
                     "strike_n": 400, "steps_left": 200, "steps_right": 200, "comparable": True}


def test_compare_hourly_amounts(seeded):
    client, _, operator, pseudonym = seeded
    hourly = compare(client, operator, pseudonym, DAY_A, DAY_B).json()["hourly"]
    assert [row["hour"] for row in hourly] == list(range(24))
    assert hourly[9] == {"hour": 9, "a": {"steps": 600, "walk_minutes": 5.0},   # (300000+300000)/2 = 300000ms
                         "b": {"steps": 400, "walk_minutes": 3.3}}              # 400000/2 = 200000ms = 3.33분
    assert hourly[14] == {"hour": 14, "a": {"steps": 100, "walk_minutes": 1.0},  # (60000+60000)/2 = 60000ms
                          "b": {"steps": 0, "walk_minutes": None}}
    # 걸음 없는 시간은 걸음 0 · 걸은 분 null
    assert hourly[0] == {"hour": 0, "a": {"steps": 0, "walk_minutes": None}, "b": {"steps": 0, "walk_minutes": None}}
    assert all(row["a"]["walk_minutes"] is None for row in hourly if row["hour"] not in (9, 14))


def test_compare_rhythm_by_hour(seeded):
    client, _, operator, pseudonym = seeded
    rhythm = compare(client, operator, pseudonym, DAY_A, DAY_B).json()["rhythm"]
    assert [row["hour"] for row in rhythm] == list(range(24))
    # 지지 시간 = 발별 합 ÷ 개수, 박자 간격 = 두 발 간격 합 ÷ 개수 ÷ 2 (600000 ÷ 600 ÷ 2 = 500ms)
    assert rhythm[9]["a"] == {"stance_left_sec": 0.6, "stance_right_sec": 0.64, "beat_interval_sec": 0.5}
    assert rhythm[9]["b"] == {"stance_left_sec": 0.7, "stance_right_sec": 0.6, "beat_interval_sec": 0.5}
    # 14시: 120000 ÷ 100 ÷ 2 = 600ms
    assert rhythm[14]["a"] == {"stance_left_sec": 0.7, "stance_right_sec": 0.7, "beat_interval_sec": 0.6}
    # 걸음 없는 시간은 전부 null
    empty = {"stance_left_sec": None, "stance_right_sec": None, "beat_interval_sec": None}
    assert rhythm[14]["b"] == empty and rhythm[0] == {"hour": 0, "a": empty, "b": empty}


def test_headlines(seeded):
    client, _, operator, pseudonym = seeded
    label = lambda d: f"{d.month}월 {d.day}일"  # noqa: E731
    a, b = label(DAY_A), label(DAY_B)
    headlines = compare(client, operator, pseudonym, DAY_A, DAY_B).json()["headlines"]
    assert headlines["amount"] == f"{a}보다 {b}이 3분, 300걸음 덜 걸었어요."
    assert headlines["strike"] == f"{a}보다 {b}에는 뒤꿈치부터 딛는 걸음이 줄었어요."  # 74.3% → 50.0% (기준 20%p)
    # 지지 차이 (왼-오)/평균: A −5.4% → B +15.4%. 5%p 이상 왼발 쪽으로 커짐
    assert headlines["rhythm"] == f"{a}보다 {b}이 왼발로 디디는 시간이 더 길어졌어요."
    # 순서를 바꾸면 방향도 바뀜
    back = compare(client, operator, pseudonym, DAY_B, DAY_A).json()["headlines"]
    assert back["amount"] == f"{b}보다 {a}이 3분, 300걸음 더 걸었어요."
    assert back["strike"] == f"{b}보다 {a}에는 뒤꿈치부터 딛는 걸음이 늘었어요."
    assert back["rhythm"] == f"{b}보다 {a}이 오른발로 디디는 시간이 더 길어졌어요."


def test_not_comparable_day_collects(seeded):
    client, _, operator, pseudonym = seeded
    body = compare(client, operator, pseudonym, DAY_A, DAY_C).json()
    assert [day["comparable"] for day in body["days"]] == [True, False]
    assert body["headlines"] == {k: "걸음을 모으고 있어요" for k in ("amount", "strike", "rhythm")}
    # 기록이 없는 날도 두 날 모양은 그대로
    nothing = compare(client, operator, pseudonym, DAY_A, TODAY - timedelta(days=30)).json()
    assert nothing["days"][1] == {"date": (TODAY - timedelta(days=30)).isoformat(), "steps": 0, "walk_minutes": None,
                                  "heel_strike_pct": None, "strike_n": 0, "steps_left": 0, "steps_right": 0,
                                  "comparable": False}
    assert nothing["headlines"]["amount"] == "걸음을 모으고 있어요"


def test_input_and_access_errors(seeded, db):  # noqa: F811
    client, person, operator, pseudonym = seeded
    base = f"/api/participants/{pseudonym}/analysis/compare"
    # 같은 날 · 미래 · 형식 오류 · 빠진 값은 422
    assert compare(client, operator, pseudonym, DAY_A, DAY_A).status_code == 422
    assert compare(client, operator, pseudonym, DAY_A, TODAY + timedelta(days=1)).status_code == 422
    assert compare(client, operator, pseudonym, TODAY + timedelta(days=1), DAY_A).status_code == 422
    assert client.get(base, headers=operator, params={"date_a": "2026-13-40", "date_b": DAY_A.isoformat()}).status_code == 422
    assert client.get(base, headers=operator, params={"date_a": DAY_A.isoformat()}).status_code == 422
    # 오늘은 고를 수 있음
    assert compare(client, operator, pseudonym, DAY_A, TODAY).status_code == 200
    # 남의 가명 ID는 404
    _, _, other = person(False, approved=True)
    assert compare(client, other, pseudonym, DAY_A, DAY_B).status_code == 404
    assert client.get(f"/api/participants/{pseudonym}/analysis/days", headers=other).status_code == 404
    # 로그인 없이는 401
    assert client.get(f"/api/participants/{pseudonym}/analysis/days").status_code == 401


def test_visitor_is_forbidden(db):  # noqa: F811
    client, person, _users, _dsn = db
    _, _, visitor_headers = person(True)
    visitor = register(client, visitor_headers, True)
    for path in ("days", "compare?date_a=2026-12-01&date_b=2026-12-02"):
        reply = client.get(f"/api/participants/{visitor['pseudonym']}/analysis/{path}", headers=visitor_headers)
        assert reply.status_code == 403, reply.text
        assert reply.json()["error"]["code"] == "analysis_unavailable"
