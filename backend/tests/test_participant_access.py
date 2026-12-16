"""Phase 2 security boundaries. Auth HTTP is mocked; integration uses a disposable DB only."""
import base64
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

from app import auth, participant_lifecycle
from app.db import get_conn
from app.main import app


ISSUER = "https://fixture.supabase.co/auth/v1"
SUBJECT = uuid4()
SESSION = uuid4()


def token(**overrides):
    claims = {
        "iss": ISSUER, "sub": str(SUBJECT), "session_id": str(SESSION),
        "exp": int(time.time()) + 60, "aud": "authenticated", "role": "authenticated",
        "is_anonymous": False,
    } | overrides
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return f"test.{payload}.test"


@pytest.fixture
def auth_service(monkeypatch):
    monkeypatch.setattr(auth, "settings", replace(
        auth.settings, supabase_url=ISSUER.removesuffix("/auth/v1"),
        supabase_publishable_key="sb_publishable_fixture",
    ))

    def verify(url, *, headers, timeout, follow_redirects, trust_env):
        assert url == f"{ISSUER}/user"
        assert headers["Authorization"].startswith("Bearer ")
        assert timeout == 3 and not follow_redirects and not trust_env
        return httpx.Response(200, json={"id": str(SUBJECT), "is_anonymous": False})

    monkeypatch.setattr(auth.httpx, "get", verify)


@pytest.mark.parametrize("overrides", [
    {"exp": 1}, {"exp": True}, {"iss": "https://other.supabase.co/auth/v1"},
    {"aud": "anon"}, {"role": "service_role"}, {"sub": "bad"}, {"is_anonymous": "false"},
])
def test_invalid_claims_never_reach_auth(auth_service, monkeypatch, overrides):
    def unexpected(*args, **kwargs):
        pytest.fail("Invalid claims reached the authentication service")
    monkeypatch.setattr(auth.httpx, "get", unexpected)
    with pytest.raises(auth.AccessError) as exc:
        auth.verify_access_token(token(**overrides))
    assert exc.value.status == 401


def test_auth_must_accept_token_and_subject(auth_service, monkeypatch):
    assert auth.verify_access_token(token()).subject == SUBJECT
    for status, body, expected in [
        (403, {}, 401), (429, {}, 503), (500, {}, 503),
        (200, {"id": str(uuid4()), "is_anonymous": False}, 401),
        (200, {"id": str(SUBJECT)}, 503),
    ]:
        monkeypatch.setattr(auth.httpx, "get", lambda *a, **kw: httpx.Response(status, json=body))
        with pytest.raises(auth.AccessError) as exc:
            auth.verify_access_token(token())
        assert exc.value.status == expected


def test_auth_timeout_fails_closed(auth_service, monkeypatch):
    def timeout(*args, **kwargs):
        raise httpx.ConnectTimeout("test timeout")
    monkeypatch.setattr(auth.httpx, "get", timeout)
    with pytest.raises(auth.AccessError) as exc:
        auth.verify_access_token(token())
    assert exc.value.status == 503


def test_missing_auth_configuration_fails_closed(auth_service, monkeypatch):
    monkeypatch.setattr(auth, "settings", replace(auth.settings, supabase_publishable_key=""))
    with pytest.raises(auth.AccessError) as exc:
        auth.verify_access_token(token())
    assert exc.value.status == 503


def test_all_participant_routes_require_bearer_without_opening_db():
    def unexpected():
        pytest.fail("An unauthenticated request accessed the database")

    app.dependency_overrides[get_conn] = unexpected
    try:
        with TestClient(app) as client:
            count = 0
            for path, methods in app.openapi()["paths"].items():
                if not path.startswith("/api/participants/"):
                    continue
                for method in methods:
                    reply = client.request(method, path.replace("{participant_id}", "P01"))
                    assert reply.status_code == 401, (method, path, reply.status_code)
                    assert reply.headers["www-authenticate"] == "Bearer"
                    count += 1
            assert count == 33  # +1: records/deletion-challenge (2026-12-14), +4: analysis/days·compare·compare/summary·daily, +2: ai-analysis/runs·ai-analysis
            assert client.get("/api/config").status_code == 200
    finally:
        app.dependency_overrides.pop(get_conn)


def test_local_participant_authorization_and_legacy_gate(auth_service, monkeypatch):
    dsn = os.getenv("ALLWAYS_PHASE2_TEST_DSN")
    if not dsn:
        pytest.skip("Requires a disposable Phase 2 PostgreSQL")
    opts = conninfo_to_dict(dsn)
    assert opts.get("host") == "127.0.0.1" and opts.get("dbname") == "allways_phase2"
    expired_participant_session = uuid4()
    with psycopg.connect(dsn, row_factory=dict_row) as setup:
        assert setup.execute("SELECT marker FROM allways_private.test_fixture").fetchone() == {
            "marker": "disposable_phase2"
        }
        setup.execute("INSERT INTO auth.sessions(id,user_id) VALUES (%s,%s)", (SESSION, SUBJECT))
        setup.execute("INSERT INTO auth.sessions(id,user_id) VALUES (%s,%s)", (expired_participant_session, SUBJECT))
        setup.execute("INSERT INTO allways_private.approved_operators(auth_user_id) VALUES (%s)", (SUBJECT,))
        with pytest.raises(psycopg.errors.CheckViolation):
            with setup.transaction():
                setup.execute(
                    """INSERT INTO participants(pseudonym, participant_type, source, expires_at)
                       VALUES ('V03','visitor','measured',now()+interval '168 hours')"""
                )
        setup.execute(
            """INSERT INTO participants(pseudonym) VALUES ('P01'), ('P02');
               INSERT INTO participants(pseudonym, participant_type, source, consent_at, consent_version, created_at, expires_at)
               VALUES ('V01','visitor','measured',now(),'v1',now(),now()+interval '168 hours'),
                      ('V02','visitor','measured',now()-interval '8 days','v1',now()-interval '8 days',now()-interval '1 day');
               INSERT INTO participants(pseudonym, participant_type, source, expires_at)
               VALUES ('D01','fixture','demo',now()+interval '168 hours'),
                      ('S01','fixture','simulated',now()+interval '168 hours');"""
        )
        for pseudonym, subject, session in [
            ("P01", SUBJECT, None), ("P02", uuid4(), None), ("V01", SUBJECT, SESSION),
            ("V02", SUBJECT, expired_participant_session), ("D01", SUBJECT, None), ("S01", uuid4(), None),
        ]:
            setup.execute(
                """INSERT INTO allways_private.participant_access(participant_id, auth_user_id, auth_session_id)
                   SELECT participant_id, %s, %s FROM participants WHERE pseudonym = %s""",
                (subject, session, pseudonym),
            )

    def local_connection():
        runtime_dsn = os.getenv("ALLWAYS_RUNTIME_TEST_DSN", dsn)
        runtime_opts = conninfo_to_dict(runtime_dsn)
        assert (runtime_opts.get("host"), runtime_opts.get("port"), runtime_opts.get("dbname")) == (
            opts.get("host"), opts.get("port"), opts.get("dbname"),
        )
        with psycopg.connect(runtime_dsn, row_factory=dict_row) as conn:
            yield conn

    app.dependency_overrides[get_conn] = local_connection
    try:
        with TestClient(app) as client:
            headers = {"Authorization": f"Bearer {token()}"}
            get = lambda p: client.get(f"/api/participants/{p}/context", headers=headers)
            issued = get("P01")
            assert issued.status_code == 200
            assert issued.json() == {"pseudonym": "P01", "participant_type": "tester", "source": "measured", "expires_at": None, "display_id": "P01"}
            assert issued.headers["cache-control"] == "no-store"
            assert get("D01").json()["source"] == "demo"
            for pseudonym in ("P02", "S01", "V01", "P99"):
                assert get(pseudonym).status_code == 404
            prefix = "/api/participants/P01"
            defaults = {"share_steps": False, "share_walk_days": False, "share_different_days": False}
            share_path = prefix + "/share-settings"
            family_path = prefix + "/family/week"
            assert client.get(share_path, headers=headers).json() == defaults
            assert client.get("/api/participants/P02/family/week", headers=headers).status_code == 404
            enabled = dict.fromkeys(defaults, True)
            assert client.put(share_path, headers=headers, json={"share_steps": True}).status_code == 422
            for _ in range(2):
                assert client.put(share_path, headers=headers, json=enabled).json() == enabled
            preview = client.get(family_path, headers=headers)
            assert preview.headers["cache-control"] == "no-store"
            assert preview.json()["walked_by_day"] == [False] * 8
            assert preview.json()["different_days"] == 0
            assert client.put(share_path, headers=headers, json=defaults).json() == defaults
            assert set(client.get(family_path, headers=headers).json()) == {"date_from", "date_to"}
            assert client.get(prefix + "/walks/summary", headers=headers).json()["estimated_walk_ms"] is None
            export = client.get(prefix + "/walks/export.csv?date=2000-01-01", headers=headers)
            assert export.status_code == 200 and export.text == "contact_at,side,stance_ms,stride_ms,strike_type\r\n"
            assert export.headers["cache-control"] == "no-store"
            assert get("P01").status_code == 200

            from app import demo_runs
            from dataclasses import replace
            monkeypatch.setattr(demo_runs,"settings",replace(demo_runs.settings,demo_asset_ids=frozenset({"local-test"})))
            run = {"client_run_id":str(uuid4()),"demo_asset_id":"local-test","dashboard_version":"test"}
            assert client.post("/api/demo-runs",json=run).status_code == 401
            assert client.post("/api/demo-runs",headers=headers,json=run | {"demo_asset_id":"unknown"}).status_code == 422
            initial = client.post("/api/demo-runs",headers=headers,json=run)
            assert initial.status_code == 201, initial.text
            repeat = client.post("/api/demo-runs",headers=headers,json=run)
            assert repeat.status_code == 200 and repeat.json() == initial.json()
            assert client.post("/api/demo-runs",headers=headers,json=run | {"dashboard_version":"updated"}).status_code == 409
            assert get(initial.json()["pseudonym"]).json()["source"] == "demo"
            assert datetime.fromisoformat(initial.json()["expires_at"]) - datetime.fromisoformat(initial.json()["started_at"]) == timedelta(hours=168)

            sync_path = "/api/participants/P01/sync"
            now = datetime.now(timezone.utc).isoformat()
            session = {"client_session_id":str(uuid4()),"device_type":"insole",
                       "measurement_context":"daily_walk","dashboard_version":"test",
                       "started_at":now,"devices":[{"side":"L","sample_rate_hz":50}]}
            one_step = {"side":"L","step_no":1,"contact_at":now,"stride_ms":1000,"stance_ms":600,"is_valid":True}
            event_id = str(uuid4())
            batch = {"batch_id":str(uuid4()),"trigger_type":"auto","session":session,
                     "steps":[one_step],"events":[{"client_event_id":event_id,"event_type":"gap",
                                                   "occurred_at":now,"side":"L","detail":{"gap_ms":120}}]}
            def send(body):
                return client.post(sync_path,headers=headers,json=body)
            with ThreadPoolExecutor(max_workers=2) as pool:
                a,b = pool.map(send,(batch,batch))
            assert a.status_code == b.status_code == 200, (a.text,b.text)
            assert sorted([a.json()["duplicate"], b.json()["duplicate"]]) == [False,True]
            assert send(batch | {"trigger_type":"manual"}).status_code == 409
            same_step = send(batch | {"batch_id":str(uuid4())})
            assert same_step.json()["steps_skipped"] == 1
            assert same_step.json()["events_skipped"] == 1
            local_time = datetime.fromisoformat(now).astimezone(timezone(timedelta(hours=9)))
            hourly_path = "/api/participants/P01/walks/hourly"
            hourly = client.get(hourly_path,headers=headers,params={"date":local_time.date().isoformat()})
            assert hourly.status_code == 200, hourly.text
            hours = hourly.json()["hours"]
            assert len(hours) == 24
            assert hours[local_time.hour] == {"hour":local_time.hour,"steps":1,"estimated_walk_ms":1000}
            assert sum(h["steps"] for h in hours) == 1
            today_path="/api/participants/P01/walks/today"
            today=client.get(today_path,headers=headers,params={"date":local_time.date().isoformat()})
            assert today.status_code == 200,today.text
            today_data=today.json()
            assert today_data["steps"] == 1 and today_data["contact_left_sec"] == 0.6
            assert today_data["contact_right_sec"] is None and today_data["pressure_left_heel"] is None
            assert today_data["comparison"]["baseline_date"] is None
            assert client.get(today_path.replace("P01","P02"),headers=headers).status_code == 404
            assert client.get(today_path,headers=headers,params={"date":"2025-01-01"}).json() is None
            missing = hours[(local_time.hour+1)%24]
            assert missing["steps"] == 0 and missing["estimated_walk_ms"] is None
            assert client.get(hourly_path.replace("P01","P02"),headers=headers).status_code == 404
            date_query = {"date": local_time.date().isoformat()}
            progress = "/api/participants/P01/analysis-progress"
            assert client.get(progress,headers=headers,params=date_query).json() == {
                "left_steps":1,"right_steps":0,"required_steps":20,
            }
            assert client.get(progress.replace("P01","P02"),headers=headers,params=date_query).status_code == 404
            week_path="/api/participants/P01/walks/week"
            week=client.get(week_path,headers=headers,params=date_query)
            assert week.status_code == 200 and len(week.json()) == 7
            for day in week.json():
                assert day["walked"] == day["is_today"] == (day["date"] == date_query["date"])
            boundary=client.get(week_path,headers=headers,params={"date":"2026-01-01"}).json()
            assert boundary[0]["date"] == "2025-12-29" and boundary[-1]["date"] == "2026-01-04"
            assert not any(d["walked"] for d in boundary)
            rolled_back_id = str(uuid4())
            conflicting = batch | {"batch_id":rolled_back_id,"steps":[
                one_step | {"step_no":2},one_step | {"stride_ms":1200},
            ]}
            assert send(conflicting).status_code == 409
            with psycopg.connect(dsn) as local:
                assert local.execute("SELECT sum(valid_count) FROM hourly_agg").fetchone() == (1,)
                assert local.execute("SELECT count(*) FROM events WHERE client_event_id=%s",(event_id,)).fetchone() == (1,)
                assert not local.execute("SELECT 1 FROM sync_batches WHERE batch_id=%s",(rolled_back_id,)).fetchone()
            closed = batch | {"batch_id":str(uuid4()),"trigger_type":"manual","steps":[],
                              "session":session | {"ended_at":now}}
            assert send(closed).status_code == 200
            assert send(closed).json()["duplicate"] is True
            assert send(batch | {"batch_id":str(uuid4())}).status_code == 409
            assert send(batch | {"source":"demo"}).status_code == 422
            assert send(batch | {"steps":[one_step | {"contact_at":1}]}).status_code == 422

            from app import change_notices
            from dataclasses import replace
            monkeypatch.setattr(change_notices,"settings",replace(change_notices.settings,change_notice_secret="local-fixture-signing-key-0123456789"))
            evaluate_path = prefix + "/change/evaluate"
            notice_path = prefix + "/change-notices"
            check = {"client_session_id":session["client_session_id"],"checkpoint_step_count":100}
            assert client.post(evaluate_path,headers=headers,json=check).status_code == 409
            assert client.post(evaluate_path,headers=headers,json=check | {"checkpoint_step_count":21}).status_code == 422
            assert client.post(notice_path,headers=headers,json={"notice_ref":"forged","shown_at":now}).status_code == 422
            game_session = session | {"client_session_id":str(uuid4()), "measurement_context":"game",
                                      "device_type":"clip", "ended_at":now, "devices":[]}
            game_batch = {"batch_id":str(uuid4()), "trigger_type":"manual", "session":game_session,
                          "steps":[], "events":[]}
            assert send(game_batch).status_code == 200
            game_path = prefix + "/game-results"
            final = {"client_result_id":str(uuid4()), "client_session_id":game_session["client_session_id"],
                     "game":"drum", "input_mode":"imu", "ended_at":now, "success_count":1, "attempt_count":2}
            def save_final(body):
                return client.post(game_path, headers=headers, json=body)
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(save_final, (final, final)))
            assert sorted(r.status_code for r in results) == [200, 201], [r.text for r in results]
            assert save_final(final | {"success_count":2}).status_code == 409
            assert save_final(final | {"input_mode":"keyboard"}).status_code == 422
            assert save_final(final | {"game":"fishing"}).status_code == 422
            assert save_final(final | {"client_session_id":session["client_session_id"]}).status_code == 404
            assert client.get(game_path, headers=headers).json()[0]["client_result_id"] == final["client_result_id"]
            assert client.get(game_path, headers=headers, params={"game":"bike"}).json() == []
            assert client.get(game_path.replace("P01","D01"), headers=headers).json() == []
            assert client.get(game_path.replace("P01","P02"), headers=headers).status_code == 404
            summary = client.get(prefix + "/walks/summary", headers=headers, params=date_query).json()
            assert summary["steps"] == 1 and summary["estimated_walk_ms"] == 1000 and summary["notices"] == []
            export = client.get(prefix + "/walks/export.csv", headers=headers, params=date_query)
            assert export.status_code == 200 and len(export.text.splitlines()) == 2
            assert export.text.splitlines()[1].endswith(",L,600,1000,")

            outings = prefix + "/outings"
            outing_id = str(uuid4())
            started = {"client_outing_id":outing_id,"started_at":now}
            assert client.post(outings,headers=headers,json=started).status_code == 201
            assert client.post(outings,headers=headers,json=started).json()["duplicate"]
            outing = outings + "/" + outing_id
            assert client.get(outing,headers=headers).json()["state"] == "out"
            assert client.get(outing.replace("P01","P02"),headers=headers).status_code == 404
            assert client.patch(outing,headers=headers,json={"arrived_at":now}).status_code == 409
            assert client.patch(outing,headers=headers,json={"heading_home_at":now}).json()["state"] == "heading_home"
            assert client.patch(outing,headers=headers,json={"suggestion_response":"approved","responded_at":now}).status_code == 409
            for _ in range(2):
                arrived = client.patch(outing,headers=headers,json={"arrived_at":now})
                assert arrived.json()["state"] == "arrived" and arrived.json()["steps"] == 1
            calibration_id = str(uuid4())
            calibration = {"client_calibration_id":calibration_id, "posture":"standing","calibrated_at":now,
                           "channels":[{"side":side,"channel":channel,"r_ohm":3300,"g_zero_us":1.0}
                                       for side in ("L","R") for channel in ("H","M1","M5")],
                           "checks":[{"client_check_id":str(uuid4()),"check_type":"heel","result":"pass","checked_at":now}]}
            calibration_path="/api/participants/P01/calibrations"
            assert client.post(calibration_path,headers=headers,json=calibration).status_code == 201
            assert client.post(calibration_path,headers=headers,json=calibration).json()["duplicate"]
            assert client.get(calibration_path+"/latest",headers=headers).json()["checks"][0]["result"] == "pass"
            for per_side in (39,40):
                baseline_session = session | {"client_session_id":str(uuid4()),"measurement_context":"baseline",
                                              "client_calibration_id":calibration_id,"ended_at":now}
                steps = [one_step | {"side":side,"step_no":n,"peak_h_us":5,"peak_m1_us":4,"peak_m5_us":3}
                         for side in ("L","R") for n in range(per_side)]
                uploaded=send(batch | {"batch_id":str(uuid4()),"session":baseline_session,"steps":steps,"events":[]})
                assert uploaded.status_code == 200,uploaded.text
                body={"client_baseline_id":str(uuid4()),"client_session_id":baseline_session["client_session_id"],
                      "client_calibration_id":calibration_id,"name":"baseline test"}
                baseline_path="/api/participants/P01/my-walks"
                saved=client.post(baseline_path,headers=headers,json=body)
                if per_side == 39:
                    assert saved.status_code == 422,saved.text
                else:
                    assert saved.status_code == 201,saved.text
                    assert saved.json()["baseline"]["steps_left"] == 40
                    again=client.post(baseline_path,headers=headers,json=body)
                    assert again.status_code == 200 and again.json()["duplicate"]
                    assert again.json()["baseline"]["created_at"] == saved.json()["baseline"]["created_at"]
                    assert client.get(baseline_path+"/current",headers=headers).json()["is_active"]
            with psycopg.connect(dsn) as local:
                assert local.execute("SELECT sum(valid_count) FROM hourly_agg").fetchone() == (1,)

            for day_num, stride in ((23,1000),(24,1000),(25,1000),(26,1250)):
                at=f"2026-11-{day_num:02}T10:00:00+09:00"
                historical=session | {"client_session_id":str(uuid4()),"started_at":at,"ended_at":at}
                hist_steps=[one_step | {"side":side,"step_no":n,"stride_ms":stride,
                                         "contact_at":at,"strike_type":"heel"}
                            for side in ("L","R") for n in range(40)]
                historical_batch=batch | {"batch_id":str(uuid4()),"session":historical,"steps":hist_steps,"events":[]}
                assert send(historical_batch).status_code == 200
            date_query={"date":"2026-11-26"}
            rich=client.get(today_path,headers=headers,params=date_query)
            assert rich.status_code == 200 and rich.json()["comparison"]["baseline_date"] == "2026-11-23",rich.text
            assert rich.json()["steps_per_minute"] == 96
            change_path="/api/participants/P01/change"
            comparison=client.get(change_path,headers=headers,params=date_query)
            assert comparison.status_code == 200 and comparison.json()["kind"] == "changed",comparison.text
            assert comparison.json()["compare_date_iso"] == "2026-11-25"
            listing=client.get(change_path+"/days",headers=headers,params=date_query).json()
            assert [x["date"] for x in listing] == ["2026-11-25","2026-11-24","2026-11-23"]
            assert all(x["comparable"] for x in listing)
            details=client.get(change_path+"/detail",headers=headers,params=date_query)
            assert details.status_code == 200 and details.json()["cadence"]["status"] == "changed",details.text
            missing=client.get(change_path,headers=headers,params=date_query | {"compare_date":"2026-11-20"})
            assert missing.json()["kind"] == "empty"

            # Use synthetic, uploaded walking data to exercise real v5.2 aggregates.
            wall_time = datetime.now(timezone.utc)
            for days_back in (3,2,1,0):
                stamp = (wall_time-timedelta(days=days_back)).isoformat()
                run_session = session | {"client_session_id":str(uuid4()),"started_at":stamp}
                walk = [
                    {"side":side,"step_no":i,"contact_at":stamp,"is_valid":True,
                     "stance_ms":600,"stride_ms":800 if days_back==0 else 1000}
                    for i in range(61) for side in ("L","R")
                ]
                upload = send({"batch_id":str(uuid4()),"trigger_type":"manual","session":run_session,
                               "steps":walk,"events":[]})
                assert upload.status_code == 200, upload.text
            evaluated = client.post(evaluate_path,headers=headers,json={
                "client_session_id":run_session["client_session_id"],"checkpoint_step_count":100})
            assert evaluated.status_code == 200, evaluated.text
            assert evaluated.json()["status"] == "changed", evaluated.text
            receipt = next(n["notice_ref"] for n in evaluated.json()["notices"] if n["metric"]=="cadence")
            display = {"notice_ref":receipt,"shown_at":datetime.now(timezone.utc).isoformat()}
            assert client.post(notice_path.replace("P01","D01"),headers=headers,json=display).status_code == 404
            with ThreadPoolExecutor(max_workers=2) as pool:
                replies = list(pool.map(lambda _:client.post(notice_path,headers=headers,json=display),range(2)))
            assert [reply.status_code for reply in replies] == [204,204], [reply.text for reply in replies]
            with psycopg.connect(dsn) as local:
                assert local.execute("SELECT count(*) FROM change_notices WHERE metric='cadence'").fetchone() == (1,)
                assert local.execute("SELECT count(*) FROM events WHERE event_type='change_notice'").fetchone() == (1,)
            return_id = str(uuid4())
            assert client.post(outings,headers=headers,json=started | {"client_outing_id":return_id}).status_code == 201
            returning = f"{outings}/{return_id}"
            headed = client.patch(returning,headers=headers,json={"heading_home_at":datetime.now(timezone.utc).isoformat()})
            assert headed.status_code == 200 and headed.json()["suggestion_reason"] == "change_notice",headed.text
            opt_out = {"suggestion_response":"opt_out","responded_at":datetime.now(timezone.utc).isoformat()}
            for _ in range(2):
                decision = client.patch(returning,headers=headers,json=opt_out)
                assert decision.status_code == 200 and decision.json()["suggestion_response"] == "opt_out"
            assert client.patch(returning,headers=headers,json=opt_out | {"suggestion_response":"approved"}).status_code == 409
            with psycopg.connect(dsn) as local:
                assert local.execute("SELECT count(*) FROM events WHERE event_type='suggestion_response'").fetchone() == (1,)


            monkeypatch.setattr(auth.httpx, "get", lambda *a, **kw: httpx.Response(
                200, json={"id": str(SUBJECT), "is_anonymous": True},
            ))
            headers["Authorization"] = f"Bearer {token(is_anonymous=True)}"
            assert get("V01").status_code == 200
            headers["Authorization"] = f"Bearer {token(is_anonymous=True, session_id=str(expired_participant_session))}"
            assert get("V02").status_code == 404
            headers["Authorization"] = f"Bearer {token(is_anonymous=True)}"
            assert get("P01").status_code == 404
            assert get("D01").status_code == 404
            headers["Authorization"] = f"Bearer {token(is_anonymous=True, session_id=str(uuid4()))}"
            assert get("V01").status_code == 401
            headers["Authorization"] = f"Bearer {token(is_anonymous=True)}"
            with psycopg.connect(dsn) as local:
                local.execute(
                    """UPDATE allways_private.participant_access SET revoked_at=now()
                       WHERE participant_id=(SELECT participant_id FROM participants WHERE pseudonym='V01')"""
                )
            assert get("V01").status_code == 404
            with psycopg.connect(dsn) as local:
                local.execute("DELETE FROM participants WHERE pseudonym='V01'")
            assert get("V01").status_code == 404
            reply = client.post("/api/participants/V01/sync", headers=headers, json={})
            assert reply.status_code == 404
            with psycopg.connect(dsn) as local:
                assert local.execute("SELECT count(*) FROM participants WHERE pseudonym='V01'").fetchone() == (0,)

            visitor, visitor_session = uuid4(), uuid4()
            with psycopg.connect(dsn) as local:
                local.execute("INSERT INTO auth.sessions(id,user_id) VALUES (%s,%s)", (visitor_session, visitor))
            monkeypatch.setattr(participant_lifecycle, "settings",
                                replace(participant_lifecycle.settings, consent_version="demo-v1"))
            monkeypatch.setattr(auth.httpx, "get", lambda *a, **kw: httpx.Response(200, json={
                "id": str(visitor), "is_anonymous": True, "created_at": datetime.now(timezone.utc).isoformat(),
            }))
            headers["Authorization"] = f"Bearer {token(is_anonymous=True, sub=str(visitor), session_id=str(visitor_session))}"
            registration = {"registration_id": str(uuid4()), "consent_accepted": True, "consent_version": "demo-v1"}
            def register(body):
                return client.post("/api/participants", headers=headers, json=body)
            assert register({"registration_id": registration["registration_id"]}).status_code == 422
            assert register(registration | {"consent_accepted": False}).status_code == 422
            assert register(registration | {"source": "demo"}).status_code == 422
            assert register(registration | {"participant_type": "tester"}).status_code == 422
            with ThreadPoolExecutor(max_workers=2) as pool:
                first, second = pool.map(register, (registration, registration))
            assert sorted([first.status_code, second.status_code]) == [200, 201]
            assert first.json() == second.json()
            pseudonym = first.json()["pseudonym"]
            assert get(pseudonym).status_code == 200
            denied = client.request("DELETE", f"/api/participants/{pseudonym}/records",
                                    headers=headers, json={"confirmed": False})
            assert denied.status_code == 422
            # 2026-12-14: confirmed=true alone never deletes; a one-time challenge is required.
            removed = client.request("DELETE", f"/api/participants/{pseudonym}/records",
                                     headers=headers, json={"confirmed": True})
            assert removed.status_code == 422
            assert get(pseudonym).status_code == 200
            assert client.request("DELETE", "/api/participants/P01/records", headers=headers,
                                  json={"confirmed": True, "challenge": "x"}).status_code == 404
            assert client.request("DELETE", f"/api/participants/{pseudonym}/records", headers=headers,
                                  json={"confirmed": True, "reauthenticated": True}).status_code == 422
            assert client.request("DELETE", f"/api/participants/{pseudonym}/records", headers=headers,
                                  json={"confirmed": True, "challenge": "forged"}).status_code in (422, 503)

            def admin_delete():
                with psycopg.connect(dsn) as local:
                    local.execute("DELETE FROM participants WHERE pseudonym=%s", (pseudonym,))

            with ThreadPoolExecutor(max_workers=2) as pool:
                deleting = pool.submit(admin_delete)
                retry = pool.submit(register, registration)
                deleting.result()
                assert retry.result().status_code in (200, 409)
            assert get(pseudonym).status_code == 404
            assert register(registration).status_code == 409
            assert register(registration | {"registration_id": str(uuid4())}).status_code == 409
            renewed_session = uuid4()
            with psycopg.connect(dsn) as local:
                local.execute("INSERT INTO auth.sessions(id,user_id) VALUES (%s,%s)", (renewed_session, visitor))
            original_header = headers["Authorization"]
            headers["Authorization"] = f"Bearer {token(is_anonymous=True, sub=str(visitor), session_id=str(renewed_session))}"
            assert register(registration | {"registration_id": str(uuid4())}).status_code == 409
            headers["Authorization"] = original_header
            with psycopg.connect(dsn) as local:
                local.execute("DELETE FROM auth.sessions WHERE id=%s", (visitor_session,))
            assert register(registration).status_code == 401

            # A collision at the mapping insert occurs after the public participant insert.
            # The failed request must leave no participant or admission record behind.
            fresh_subject = uuid4()
            with psycopg.connect(dsn) as local:
                local.execute("INSERT INTO auth.sessions(id,user_id) VALUES (%s,%s)", (visitor_session, fresh_subject))
                local.execute(
                    """INSERT INTO allways_private.participant_access(participant_id,auth_user_id,auth_session_id)
                       SELECT participant_id,%s,%s FROM participants WHERE pseudonym='V02'
                       ON CONFLICT (participant_id) DO UPDATE SET auth_session_id=excluded.auth_session_id""",
                    (visitor, visitor_session),
                )
            monkeypatch.setattr(auth.httpx, "get", lambda *a, **kw: httpx.Response(200, json={
                "id": str(fresh_subject), "is_anonymous": True, "created_at": datetime.now(timezone.utc).isoformat(),
            }))
            headers["Authorization"] = f"Bearer {token(is_anonymous=True, sub=str(fresh_subject), session_id=str(visitor_session))}"
            assert register(registration).status_code == 409
            with psycopg.connect(dsn) as local:
                assert local.execute("SELECT count(*) FROM participants WHERE participant_type='visitor'").fetchone() == (1,)
                assert local.execute("SELECT count(*) FROM allways_private.visitor_admissions").fetchone() == (1,)
                for role in ("anon", "authenticated"):
                    with pytest.raises(psycopg.errors.InsufficientPrivilege):
                        with local.transaction():
                            local.execute(psycopg.sql.SQL("SET LOCAL ROLE {}").format(psycopg.sql.Identifier(role)))
                            local.execute("SELECT count(*) FROM allways_private.participant_access")
                local.execute("UPDATE allways_private.visitor_admissions SET retain_until=now()-interval '1 second'")
                local.execute("SELECT public.purge_expired_participants()")
                assert local.execute("SELECT count(*) FROM allways_private.visitor_admissions").fetchone() == (0,)
                local.execute("UPDATE auth.sessions SET user_id=%s WHERE id=%s",(visitor,visitor_session))
            # An unexpired, newly minted token for the old account is still ineligible
            # after the independently expiring admission record has been purged.
            monkeypatch.setattr(auth.httpx, "get", lambda *a, **kw: httpx.Response(200, json={
                "id": str(visitor), "is_anonymous": True,
                "created_at": (datetime.now(timezone.utc)-timedelta(hours=169)).isoformat(),
            }))
            headers["Authorization"] = f"Bearer {token(is_anonymous=True, sub=str(visitor), session_id=str(visitor_session))}"
            replay = register(registration | {"registration_id": str(uuid4())})
            assert replay.status_code == 403
            assert replay.json()["error"]["code"] == "fresh_session_required"
    finally:
        app.dependency_overrides.pop(get_conn)
