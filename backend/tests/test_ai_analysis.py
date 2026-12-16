"""보행 AI 모델 하루 분석 업로드·조회 API (FR-AD-402·403, NFR-AN-003).

실제 /sync로 올린 걸음을 서버가 집계해 rule_steps를 채우는지, 중복·충돌·권한·연쇄 삭제를 일회용 로컬 DB에서 확인합니다.
test_approved_20261214.py의 db fixture(일회용 DB, 인증 모의)를 그대로 씁니다. 로컬 DB가 없으면 skip됩니다.
"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row

from test_approved_20261214 import db, register  # noqa: F401  (db는 fixture)

SEOUL = ZoneInfo("Asia/Seoul")
TODAY = datetime.now(SEOUL).date()
DAY = TODAY - timedelta(days=2)
OTHER_DAY = TODAY - timedelta(days=3)
SHA = "a" * 64


def metric(name, side, n, total, sumsq):
    return {"metric": name, "side": side, "n": n, "sum_value": total, "sumsq_value": sumsq}


def run_body(**changes):
    body = {
        "client_run_id": str(uuid4()), "local_date": DAY.isoformat(), "source_csv_sha256": SHA,
        "model_a_version": "rf_20261208", "model_b_version": "tcn_20261208",
        "event_method_left": "model", "event_method_right": "rule",
        "model_steps_left": 24, "model_steps_right": 23, "walking_share": 0.8,
        "warnings": ["왼발 M1 끊김"], "analyzed_at": datetime(2026, 12, 16, 11, 0, tzinfo=timezone.utc).isoformat(),
        "metrics": [
            metric("stance_ms", "L", 4, 2400.0, 1_450_000.0),    # 600, 600, 600, 600 근처
            metric("stance_ms", "R", 2, 1300.0, 850_000.0),
            metric("heel_strike", "B", 6, 5.0, 5.0),
        ],
    }
    return body | changes


def upload_steps(client, headers, pseudonym, day, left, right):
    """그날 한국 시각 정오부터 유효 걸음을 올립니다 (daily_walk). 걸음 수 = left + right."""
    steps = []
    for side, count in (("L", left), ("R", right)):
        for index in range(count):
            at = datetime(day.year, day.month, day.day, 12, tzinfo=SEOUL) + timedelta(seconds=index * 10 + (0 if side == "L" else 5))
            steps.append({"side": side, "step_no": index + 1, "contact_at": at.isoformat(), "stance_ms": 600,
                          "stride_ms": 1000, "strike_type": "heel", "is_valid": True})
    started = datetime(day.year, day.month, day.day, 3, tzinfo=timezone.utc)
    body = {"batch_id": str(uuid4()), "trigger_type": "auto", "events": [], "steps": steps,
            "session": {"client_session_id": str(uuid4()), "device_type": "insole", "measurement_context": "daily_walk",
                        "dashboard_version": "test", "started_at": started.isoformat(),
                        "devices": [{"side": "L", "sample_rate_hz": 100}, {"side": "R", "sample_rate_hz": 100}]}}
    reply = client.post(f"/api/participants/{pseudonym}/sync", headers=headers, json=body)
    assert reply.status_code == 200, reply.text


def make_tester(db_fixture):
    client, person, users, dsn = db_fixture
    _, _, headers = person(False, approved=True)
    return client, person, dsn, headers, register(client, headers, False)["pseudonym"]


def test_upload_fills_rule_steps_from_server_and_reads_back(db):
    client, _, dsn, headers, pseudonym = make_tester(db)
    upload_steps(client, headers, pseudonym, DAY, left=5, right=4)
    path = f"/api/participants/{pseudonym}/ai-analysis"
    assert client.get(path, params={"date": DAY.isoformat()}, headers=headers).json() is None

    body = run_body()
    reply = client.post(path + "/runs", headers=headers, json=body)
    assert reply.status_code == 200, reply.text
    assert reply.json() == {"client_run_id": body["client_run_id"], "duplicate": False,
                            "rule_steps_left": 5, "rule_steps_right": 4}   # 서버가 센 걸음 수

    summary = client.get(path, params={"date": DAY.isoformat()}, headers=headers).json()
    assert summary["rule_steps"] == 9 and summary["model_steps"] == 47
    assert (summary["rule_steps_left"], summary["rule_steps_right"], summary["model_steps_left"],
            summary["model_steps_right"]) == (5, 4, 24, 23)
    assert summary["event_method_left"] == "model" and summary["event_method_right"] == "rule"
    assert summary["model_a_version"] == "rf_20261208" and summary["walking_share"] == 0.8
    assert summary["warnings"] == ["왼발 M1 끊김"]
    means = {(m["metric"], m["side"]): (m["n"], m["mean"]) for m in summary["metrics"]}
    assert means == {("stance_ms", "L"): (4, 600.0), ("stance_ms", "R"): (2, 650.0), ("heel_strike", "B"): (6, 0.833)}
    assert client.get(path, params={"date": OTHER_DAY.isoformat()}, headers=headers).json() is None


def test_client_cannot_send_rule_steps_or_raw_values(db):
    client, _, _, headers, pseudonym = make_tester(db)
    path = f"/api/participants/{pseudonym}/ai-analysis/runs"
    for extra in ({"rule_steps_left": 99}, {"steps": [1, 2, 3]}, {"raw": [0.1]}, {"frames": []}):
        assert client.post(path, headers=headers, json=run_body(**extra)).status_code == 422


def test_duplicate_conflict_and_same_input(db):
    client, person, dsn, headers, pseudonym = make_tester(db)
    path = f"/api/participants/{pseudonym}/ai-analysis/runs"
    body = run_body()
    assert client.post(path, headers=headers, json=body).json()["duplicate"] is False
    again = client.post(path, headers=headers, json=body)
    assert again.status_code == 200 and again.json()["duplicate"] is True
    changed = body | {"model_steps_left": 25}
    assert client.post(path, headers=headers, json=changed).status_code == 409
    other_metrics = body | {"metrics": body["metrics"][:2]}
    assert client.post(path, headers=headers, json=other_metrics).status_code == 409
    # 같은 입력(날짜·CSV 해시·모델 버전)을 다른 client_run_id로 → 409
    assert client.post(path, headers=headers, json=body | {"client_run_id": str(uuid4())}).status_code == 409
    # 입력이 다르면 새 실행
    assert client.post(path, headers=headers, json=run_body(source_csv_sha256="b" * 64)).json()["duplicate"] is False
    with psycopg.connect(dsn) as owner:
        assert owner.execute("SELECT count(*) FROM ai_analysis_runs r JOIN participants p USING(participant_id)"
                             " WHERE p.pseudonym=%s", (pseudonym,)).fetchone() == (2,)
    # 다른 참여자가 남의 client_run_id를 쓰면 409 (존재 여부를 알려 주지 않음)
    _, _, other_headers = person(False, approved=True)
    other = register(client, other_headers, False)["pseudonym"]
    stolen = client.post(f"/api/participants/{other}/ai-analysis/runs", headers=other_headers, json=body)
    assert stolen.status_code == 409


def test_latest_run_of_the_day_wins(db):
    client, _, _, headers, pseudonym = make_tester(db)
    path = f"/api/participants/{pseudonym}/ai-analysis"
    old = run_body(analyzed_at="2026-12-16T01:00:00Z", model_steps_left=1, model_steps_right=1)
    new = run_body(source_csv_sha256="c" * 64, analyzed_at="2026-12-16T05:00:00Z", model_steps_left=30, model_steps_right=31)
    assert client.post(path + "/runs", headers=headers, json=new).status_code == 200
    assert client.post(path + "/runs", headers=headers, json=old).status_code == 200   # 늦게 올려도 분석 시각이 더 이른 쪽
    summary = client.get(path, params={"date": DAY.isoformat()}, headers=headers).json()
    assert summary["model_steps"] == 61


def test_invalid_values_are_rejected(db):
    client, _, _, headers, pseudonym = make_tester(db)
    path = f"/api/participants/{pseudonym}/ai-analysis/runs"
    cases = [
        run_body(metrics=[metric("raw_pressure", "L", 1, 1.0, 1.0)]),          # 모르는 지표
        run_body(metrics=[metric("stance_ms", "L", 2, 10.0, 1.0)]),             # 합² > n × 제곱합
        run_body(metrics=[metric("stance_ms", "L", 0, 5.0, 5.0)]),              # n=0인데 합이 0이 아님
        run_body(metrics=[metric("stance_ms", "L", 1, -1.0, 1.0)]),             # 음수
        run_body(metrics=[metric("heel_strike", "B", 3, 2.0, 3.0)]),            # 0/1이 아님
        run_body(metrics=[metric("stance_ms", "L", 1, 1.0, 1.0)] * 2),          # 같은 지표·발 중복
        run_body(local_date=(TODAY + timedelta(days=1)).isoformat()),           # 미래
        run_body(walking_share=1.5),
        run_body(model_steps_left=-1),
        run_body(event_method_left="app"),                                       # 서버는 model/rule만
        run_body(source_csv_sha256="XYZ"),
        run_body(analyzed_at="2026-12-16T10:00:00"),                             # 시간대 없음
    ]
    for case in cases:
        assert client.post(path, headers=headers, json=case).status_code == 422, case
    ok = run_body(metrics=[])  # 지표 없이도 걸음 수만 올릴 수 있음
    assert client.post(path, headers=headers, json=ok).status_code == 200


def test_auth_visitor_and_other_pseudonym(db):
    client, person, dsn, headers, pseudonym = make_tester(db)
    base = f"/api/participants/{pseudonym}/ai-analysis"
    assert client.post(base + "/runs", json=run_body()).status_code == 401           # 토큰 없음
    # 체험자: 403 (POST·GET 모두), 서버에 아무것도 남지 않음
    _, _, visitor_headers = person(True)
    visitor = register(client, visitor_headers, True)["pseudonym"]
    vbase = f"/api/participants/{visitor}/ai-analysis"
    reply = client.post(vbase + "/runs", headers=visitor_headers, json=run_body())
    assert reply.status_code == 403 and reply.json()["error"]["code"] == "ai_analysis_unavailable"
    assert client.get(vbase, params={"date": DAY.isoformat()}, headers=visitor_headers).status_code == 403
    # 남의 가명: 404
    _, _, other_headers = person(False, approved=True)
    other = register(client, other_headers, False)["pseudonym"]
    assert client.post(base + "/runs", headers=other_headers, json=run_body()).status_code == 404
    assert client.get(base, params={"date": DAY.isoformat()}, headers=other_headers).status_code == 404
    assert client.post(f"/api/participants/{other}/ai-analysis/runs", headers=headers, json=run_body()).status_code == 404
    with psycopg.connect(dsn) as owner:  # 이 시험의 세 참여자에게는 아무 실행도 남지 않음
        assert owner.execute("SELECT count(*) FROM ai_analysis_runs r JOIN participants p USING(participant_id)"
                             " WHERE p.pseudonym = ANY(%s)", ([pseudonym, visitor, other],)).fetchone()[0] == 0


def test_compare_includes_ai_analysis(db):
    client, _, _, headers, pseudonym = make_tester(db)
    upload_steps(client, headers, pseudonym, DAY, 3, 3)
    upload_steps(client, headers, pseudonym, OTHER_DAY, 2, 2)
    compare = f"/api/participants/{pseudonym}/analysis/compare"
    params = {"date_a": OTHER_DAY.isoformat(), "date_b": DAY.isoformat()}
    first = client.get(compare, params=params, headers=headers)
    assert first.status_code == 200 and first.json()["ai_analysis"] is None        # 아직 없음
    assert client.post(f"/api/participants/{pseudonym}/ai-analysis/runs", headers=headers, json=run_body()).status_code == 200
    block = client.get(compare, params=params, headers=headers).json()["ai_analysis"]
    assert block["a"] is None and block["b"]["rule_steps"] == 6 and block["b"]["model_steps"] == 47
    # 기존 필드는 그대로
    assert set(first.json()) == {"days", "hourly", "rhythm", "headlines", "ai_analysis"}


def test_deleting_participant_cascades_to_runs_and_metrics(db):
    client, person, dsn, headers, pseudonym = make_tester(db)
    _, _, other_headers = person(False, approved=True)
    other = register(client, other_headers, False)["pseudonym"]
    for who, hdr in ((pseudonym, headers), (other, other_headers)):
        assert client.post(f"/api/participants/{who}/ai-analysis/runs", headers=hdr, json=run_body()).status_code == 200

    def counts():
        with psycopg.connect(dsn, row_factory=dict_row) as owner:
            return {row["pseudonym"]: (row["runs"], row["metrics"]) for row in owner.execute(
                """SELECT p.pseudonym, count(DISTINCT r.run_id) AS runs, count(m.*) AS metrics
                   FROM participants p LEFT JOIN ai_analysis_runs r USING(participant_id)
                   LEFT JOIN ai_analysis_metrics m USING(run_id) WHERE p.pseudonym IN (%s,%s) GROUP BY 1""",
                (pseudonym, other)).fetchall()}

    assert counts() == {pseudonym: (1, 3), other: (1, 3)}
    path = f"/api/participants/{pseudonym}/records"
    challenge = client.post(path + "/deletion-challenge", headers=headers)
    assert challenge.status_code == 200, challenge.text
    done = client.request("DELETE", path, headers=headers, json={"confirmed": True, "challenge": challenge.json()["challenge"]})
    assert done.status_code == 200, done.text
    assert counts() == {other: (1, 3)}       # 삭제한 참여자의 실행·지표는 함께 사라지고 다른 참여자는 그대로
