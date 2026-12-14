"""2026-12-14 approved changes. Auth HTTP is mocked; integration uses a disposable DB only.

Covers:
- FR-AD-801 two-step deletion (tester re-sign-in, visitor face-to-face operator confirmation)
- FR-AD-800 pseudonyms P01 / V+MMDD+NN with display form V1214-01
- NFR-TS-018 one phone, two participant contexts (operator insole + visitor clip)
- FR-AD-502 temporary usual through the evaluate API
"""
import base64
import json
import os
import time
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

from app import auth, change_notices, participant_lifecycle, record_deletion
from app.db import get_conn
from app.main import app

ISSUER = "https://fixture.supabase.co/auth/v1"
SEOUL = ZoneInfo("Asia/Seoul")


def token(sub, session, anonymous=False):
    claims = {"iss": ISSUER, "sub": str(sub), "session_id": str(session), "exp": int(time.time()) + 60,
              "aud": "authenticated", "role": "authenticated", "is_anonymous": anonymous}
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return f"test.{payload}.test"


def claims_of(header):
    payload = header.removeprefix("Bearer ").split(".")[1]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))


@pytest.fixture
def db(monkeypatch):
    dsn = os.getenv("ALLWAYS_PHASE2_TEST_DSN")
    if not dsn:
        pytest.skip("Requires a disposable Phase 2 PostgreSQL")
    opts = conninfo_to_dict(dsn)
    assert opts.get("host") == "127.0.0.1" and opts.get("dbname") == "allways_phase2"
    users = {}  # subject -> dict(anonymous, created_at, last_sign_in_at)

    def verify(url, *, headers, timeout, follow_redirects, trust_env):
        sub = claims_of(headers["Authorization"])["sub"]
        user = users[sub]
        body = {"id": sub, "is_anonymous": user["anonymous"]}
        for field in ("created_at", "last_sign_in_at"):
            if user.get(field) is not None:
                body[field] = user[field].isoformat().replace("+00:00", "Z")
        return httpx.Response(200, json=body)

    for module in (auth,):
        monkeypatch.setattr(module, "settings", replace(module.settings, supabase_url=ISSUER.removesuffix("/auth/v1"),
                                                        supabase_publishable_key="sb_publishable_fixture"))
    monkeypatch.setattr(auth.httpx, "get", verify)
    monkeypatch.setattr(record_deletion, "settings",
                        replace(record_deletion.settings, deletion_challenge_secret="local-deletion-secret-0123456789abcdef"))
    monkeypatch.setattr(participant_lifecycle, "settings",
                        replace(participant_lifecycle.settings, consent_version="demo-v1"))
    monkeypatch.setattr(change_notices, "settings",
                        replace(change_notices.settings, change_notice_secret="local-fixture-signing-key-0123456789"))

    def local_connection():
        with psycopg.connect(os.getenv("ALLWAYS_RUNTIME_TEST_DSN", dsn), row_factory=dict_row) as conn:
            yield conn

    def person(anonymous, *, approved=False, signed_in_ago=timedelta(minutes=1)):
        sub, session = uuid4(), uuid4()
        now = datetime.now(timezone.utc)
        users[str(sub)] = {"anonymous": anonymous, "created_at": now,
                           "last_sign_in_at": None if anonymous else now - signed_in_ago}
        with psycopg.connect(dsn) as owner:
            owner.execute("INSERT INTO auth.sessions(id,user_id) VALUES (%s,%s)", (session, sub))
            if approved:
                owner.execute("INSERT INTO allways_private.approved_operators(auth_user_id) VALUES (%s)", (sub,))
        return sub, session, {"Authorization": f"Bearer {token(sub, session, anonymous)}"}

    app.dependency_overrides[get_conn] = local_connection
    try:
        with TestClient(app) as client:
            yield client, person, users, dsn
    finally:
        app.dependency_overrides.clear()


def register(client, headers, anonymous):
    body = {"registration_id": str(uuid4())}
    if anonymous:
        body |= {"consent_accepted": True, "consent_version": "demo-v1"}
    reply = client.post("/api/participants", headers=headers, json=body)
    assert reply.status_code == 201, reply.text
    return reply.json()


def test_pseudonym_formats_and_same_phone_separation(db):
    client, person, users, dsn = db
    _, _, operator = person(False, approved=True)
    _, _, visitor = person(True)
    tester = register(client, operator, False)
    guest = register(client, visitor, True)
    assert tester["pseudonym"].startswith("P") and tester["pseudonym"][1:].isdigit() and len(tester["pseudonym"]) >= 3
    today = datetime.now(SEOUL).strftime("%m%d")
    assert guest["pseudonym"].startswith("V" + today) and guest["pseudonym"][1:].isdigit()
    assert guest["display_id"] == f"V{today}-{guest['pseudonym'][5:]}"
    second_headers = person(True)[2]
    second_visitor = register(client, second_headers, True)
    assert int(second_visitor["pseudonym"][5:]) == int(guest["pseudonym"][5:]) + 1

    # NFR-TS-018: same phone, two tokens, two sessions, two upload queues.
    now = datetime.now(timezone.utc).isoformat()
    def batch(device, context="daily_walk"):
        session = {"client_session_id": str(uuid4()), "device_type": device, "measurement_context": context,
                   "dashboard_version": "test", "started_at": now,
                   "devices": [{"side": "L", "sample_rate_hz": 50}]}
        return {"batch_id": str(uuid4()), "trigger_type": "auto", "session": session,
                "steps": [{"side": "L", "step_no": 1, "contact_at": now, "stride_ms": 1000, "stance_ms": 600,
                           "is_valid": True}], "events": []}
    p_path = f"/api/participants/{tester['pseudonym']}/sync"
    v_path = f"/api/participants/{guest['pseudonym']}/sync"
    insole, clip = batch("insole"), batch("clip")
    assert client.post(p_path, headers=operator, json=insole).status_code == 200
    assert client.post(v_path, headers=visitor, json=clip).status_code == 200
    # Cross-context writes and reads are refused.
    assert client.post(v_path, headers=operator, json=batch("clip")).status_code == 404
    assert client.post(p_path, headers=visitor, json=batch("insole")).status_code == 404
    assert client.get(f"/api/participants/{tester['pseudonym']}/context", headers=visitor).status_code == 404
    # Replaying one queue's batch into the other participant is refused as a conflict, not merged.
    assert client.post(v_path, headers=visitor, json=insole).status_code in (404, 409, 422)
    with psycopg.connect(dsn, row_factory=dict_row) as owner:
        rows = owner.execute(
            """SELECT p.pseudonym,s.device_type,count(st.*) AS steps FROM sessions s
               JOIN participants p USING(participant_id) LEFT JOIN steps st USING(session_id)
               WHERE p.pseudonym IN (%s,%s) GROUP BY 1,2 ORDER BY 1""",
            (tester["pseudonym"], guest["pseudonym"]),
        ).fetchall()
    assert {(r["pseudonym"], r["device_type"], r["steps"]) for r in rows} == {
        (tester["pseudonym"], "insole", 1), (guest["pseudonym"], "clip", 1)}

    # Deleting the visitor leaves the operator's data and queue untouched.
    deleted_number = int(guest["pseudonym"][5:])
    challenge = client.post(f"/api/participants/{guest['pseudonym']}/records/deletion-challenge",
                            headers=visitor | {"X-Operator-Authorization": operator["Authorization"]})
    assert challenge.status_code == 200, challenge.text
    gone = client.request("DELETE", f"/api/participants/{guest['pseudonym']}/records", headers=visitor,
                          json={"confirmed": True, "challenge": challenge.json()["challenge"]})
    assert gone.status_code == 200 and gone.json()["deleted"] is True, gone.text
    assert client.post(v_path, headers=visitor, json=batch("clip")).status_code == 404
    assert client.post(p_path, headers=operator, json=batch("insole")).status_code == 200
    # A deleted visitor's number is never reissued the same day (raw CSV names stay unique):
    # delete the highest-numbered visitor too, then register again.
    second_path = f"/api/participants/{second_visitor['pseudonym']}/records"
    issued = client.post(second_path + "/deletion-challenge",
                         headers=second_headers | {"X-Operator-Authorization": operator["Authorization"]})
    assert client.request("DELETE", second_path, headers=second_headers,
                          json={"confirmed": True, "challenge": issued.json()["challenge"]}).status_code == 200
    later = register(client, person(True)[2], True)
    assert int(later["pseudonym"][5:]) > max(deleted_number, int(second_visitor["pseudonym"][5:]))


def test_record_deletion_requires_fresh_confirmation(db):
    client, person, users, dsn = db
    sub, _, operator = person(False, approved=True, signed_in_ago=timedelta(minutes=30))
    tester = register(client, operator, False)
    path = f"/api/participants/{tester['pseudonym']}/records"
    stale = client.post(path + "/deletion-challenge", headers=operator)
    assert stale.status_code == 403 and stale.json()["error"]["code"] == "reauthentication_required"
    users[str(sub)]["last_sign_in_at"] = datetime.now(timezone.utc) - timedelta(seconds=10)
    issued = client.post(path + "/deletion-challenge", headers=operator)
    assert issued.status_code == 200 and issued.json()["expires_in_sec"] == 120
    challenge = issued.json()["challenge"]
    assert client.request("DELETE", path, headers=operator,
                          json={"confirmed": False, "challenge": challenge}).status_code == 422
    # A challenge for one participant cannot delete another.
    _, _, other = person(False, approved=True)
    other_p = register(client, other, False)
    assert client.request("DELETE", f"/api/participants/{other_p['pseudonym']}/records", headers=other,
                          json={"confirmed": True, "challenge": challenge}).status_code == 403
    done = client.request("DELETE", path, headers=operator, json={"confirmed": True, "challenge": challenge})
    assert done.status_code == 200, done.text
    assert "CSV" in done.json()["downloaded_csv_note"]
    assert client.get(f"/api/participants/{tester['pseudonym']}/context", headers=operator).status_code == 404
    assert client.request("DELETE", path, headers=operator,
                          json={"confirmed": True, "challenge": challenge}).status_code == 404
    with psycopg.connect(dsn) as owner:
        assert owner.execute("SELECT count(*) FROM participants WHERE pseudonym=%s",
                             (tester["pseudonym"],)).fetchone() == (0,)
        assert owner.execute("SELECT count(*) FROM participants WHERE pseudonym=%s",
                             (other_p["pseudonym"],)).fetchone() == (1,)

    # Visitor: own token alone is not enough; an approved operator with a fresh sign-in must confirm.
    _, _, visitor = person(True)
    guest = register(client, visitor, True)
    vpath = f"/api/participants/{guest['pseudonym']}/records/deletion-challenge"
    assert client.post(vpath, headers=visitor).status_code == 403
    _, _, unapproved = person(False, approved=False)
    assert client.post(vpath, headers=visitor | {"X-Operator-Authorization": unapproved["Authorization"]}).status_code == 403
    _, _, sleepy = person(False, approved=True, signed_in_ago=timedelta(hours=1))
    assert client.post(vpath, headers=visitor | {"X-Operator-Authorization": sleepy["Authorization"]}).status_code == 403


def test_temporary_usual_evaluates_only_difference_and_rhythm(db):
    client, person, users, dsn = db
    _, _, operator = person(False, approved=True)
    tester = register(client, operator, False)
    prefix = f"/api/participants/{tester['pseudonym']}"
    now = datetime.now(timezone.utc)
    # Active 내 걸음 through the real API: stance L=R=600ms, stride ~1000ms.
    with psycopg.connect(dsn) as owner:
        pid = owner.execute("SELECT participant_id FROM participants WHERE pseudonym=%s",
                            (tester["pseudonym"],)).fetchone()[0]
    stamp = (now - timedelta(hours=1)).isoformat()
    calibration_id = str(uuid4())
    calibration = {"client_calibration_id": calibration_id, "posture": "standing", "calibrated_at": stamp,
                   "channels": [{"side": side, "channel": ch, "r_ohm": 3300, "g_zero_us": 1.0}
                                for side in ("L", "R") for ch in ("H", "M1", "M5")],
                   "checks": []}
    assert client.post(prefix + "/calibrations", headers=operator, json=calibration).status_code == 201
    base_session = {"client_session_id": str(uuid4()), "device_type": "insole", "measurement_context": "baseline",
                    "client_calibration_id": calibration_id, "dashboard_version": "test", "started_at": stamp,
                    "ended_at": stamp, "devices": [{"side": "L", "sample_rate_hz": 50}, {"side": "R", "sample_rate_hz": 50}]}
    base_steps = [{"side": side, "step_no": n, "contact_at": stamp, "stride_ms": 990 + (n % 3) * 10,
                   "stance_ms": 600, "is_valid": True, "peak_h_us": 5, "peak_m1_us": 4, "peak_m5_us": 3}
                  for side in ("L", "R") for n in range(40)]
    up = client.post(prefix + "/sync", headers=operator, json={"batch_id": str(uuid4()), "trigger_type": "manual",
                                                               "session": base_session, "steps": base_steps, "events": []})
    assert up.status_code == 200, up.text
    made = client.post(prefix + "/my-walks", headers=operator, json={
        "client_baseline_id": str(uuid4()), "client_session_id": base_session["client_session_id"],
        "client_calibration_id": calibration_id, "name": "temp usual"})
    assert made.status_code == 201, made.text
    with psycopg.connect(dsn) as owner:
        bid = owner.execute("SELECT baseline_id FROM baselines WHERE participant_id=%s AND is_active", (pid,)).fetchone()[0]
    # Today's walk: right stance much longer (asymmetry ~ 28%), rhythm steady, cadence far off (would be a
    # notice in full mode, must stay silent in temporary mode).
    walk = str(uuid4())
    start = now - timedelta(minutes=30)
    steps = []
    for i in range(120):
        side = "L" if i % 2 == 0 else "R"
        steps.append({"side": side, "step_no": i // 2 + 1,
                      "contact_at": (start + timedelta(milliseconds=500 * i)).isoformat(),
                      "stride_ms": 1000 + (i % 3), "stance_ms": 600 if side == "L" else 800,
                      "is_valid": True, "strike_type": "heel"})
    session = {"client_session_id": walk, "device_type": "insole", "measurement_context": "daily_walk",
               "dashboard_version": "test", "started_at": start.isoformat(),
               "devices": [{"side": "L", "sample_rate_hz": 50}, {"side": "R", "sample_rate_hz": 50}]}
    up = client.post(prefix + "/sync", headers=operator,
                     json={"batch_id": str(uuid4()), "trigger_type": "auto", "session": session, "steps": steps, "events": []})
    assert up.status_code == 200, up.text
    result = client.post(prefix + "/change/evaluate", headers=operator,
                         json={"client_session_id": walk, "checkpoint_step_count": 120})
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["baseline_mode"] == "temporary"
    assert [n["metric"] for n in body["notices"]] == ["stance_asym_pct"]
    shown_at = datetime.now(timezone.utc).isoformat()
    saved = client.post(prefix + "/change-notices", headers=operator,
                        json={"notice_ref": body["notices"][0]["notice_ref"], "shown_at": shown_at})
    assert saved.status_code == 204, saved.text
    with psycopg.connect(dsn, row_factory=dict_row) as owner:
        row = owner.execute("SELECT * FROM change_notices WHERE participant_id=%s", (pid,)).fetchone()
    assert row["usual_day_count"] == 0 and row["usual_sd"] is None and row["baseline_id"] == bid
    assert row["usual_from"] is None and row["threshold_value"] == 5


def test_demo_run_can_build_three_day_usual(db, monkeypatch):
    """Approved item 3: the demo is re-created on D-1 and seeded with three past days through the API."""
    from app import demo_runs
    client, person, users, dsn = db
    monkeypatch.setattr(demo_runs, "settings", replace(demo_runs.settings, demo_asset_ids=frozenset({"booth-v1"})))
    _, _, operator = person(False, approved=True)
    register(client, operator, False)
    run = client.post("/api/demo-runs", headers=operator,
                      json={"client_run_id": str(uuid4()), "demo_asset_id": "booth-v1", "dashboard_version": "test"})
    assert run.status_code == 201, run.text
    demo = run.json()["pseudonym"]
    prefix = f"/api/participants/{demo}"
    wall = datetime.now(timezone.utc)
    for back in (3, 2, 1, 0):
        start = wall - timedelta(days=back, minutes=20)
        session = {"client_session_id": str(uuid4()), "device_type": "insole", "measurement_context": "daily_walk",
                   "dashboard_version": "test", "demo_asset_id": "booth-v1", "started_at": start.isoformat(),
                   "devices": [{"side": "L", "sample_rate_hz": 50}, {"side": "R", "sample_rate_hz": 50}]}
        steps = [{"side": "L" if i % 2 == 0 else "R", "step_no": i // 2 + 1,
                  "contact_at": (start + timedelta(milliseconds=500 * i)).isoformat(),
                  "stride_ms": (1000 if back else 800) + (i % 5) * 4, "stance_ms": 600 + (i % 3) * 5 + back,
                  "is_valid": True, "strike_type": "heel" if i % 4 else "forefoot"} for i in range(120)]
        sent = client.post(prefix + "/sync", headers=operator, json={
            "batch_id": str(uuid4()), "trigger_type": "manual", "session": session, "steps": steps, "events": []})
        assert sent.status_code == 200, sent.text
        if back == 0:
            today_session = session["client_session_id"]
    result = client.post(prefix + "/change/evaluate", headers=operator,
                         json={"client_session_id": today_session, "checkpoint_step_count": 120})
    assert result.status_code == 200, result.text
    assert result.json()["baseline_mode"] == "usual"
    assert "cadence" in [n["metric"] for n in result.json()["notices"]]


def test_binomial_heel_sd_and_temporary_rules():
    from math import isclose, sqrt
    from app.change_decision import Usual, binomial_usual, temporary_candidates
    heel = binomial_usual(Usual(60.0, 3.0, 3, "block"), 100)
    assert heel.unit == "binomial" and isclose(heel.sd, 100 * sqrt(0.6 * 0.4 / 100))
    assert binomial_usual(Usual(None, None, 3, "block"), 100).sd is None
    previous = {("stance_asym_pct", "B"): 9.0, ("cycle_cv", "B"): 3.5, ("cadence", "B"): 150.0}
    current = {("stance_asym_pct", "B"): 10.0, ("cycle_cv", "B"): 3.6, ("cadence", "B"): 150.0}
    baseline = {("stance_asym_pct", "B"): 2.0, ("cycle_cv", "B"): 1.0}
    picked = temporary_candidates(previous, current, baseline)
    assert [c.key for c in picked] == [("stance_asym_pct", "B"), ("cycle_cv", "B")]
    assert [c.threshold for c in picked] == [5, 2]
    # cadence never fires in temporary mode even with a huge change
    assert all(c.key[0] != "cadence" for c in picked)
    assert temporary_candidates(previous, current, baseline, shown=frozenset({("stance_asym_pct", "B")}),
                                remaining=1)[0].key == ("cycle_cv", "B")
