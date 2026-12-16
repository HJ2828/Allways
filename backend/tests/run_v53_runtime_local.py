import os
import json
import socket
from pathlib import Path
import subprocess
import sys
import time
from uuid import uuid4
from urllib.error import HTTPError
from urllib.request import urlopen
import psycopg
from psycopg import sql

name = "allways-v53-" + uuid4().hex[:12]
password = uuid4().hex
subprocess.run(["docker","run","--name",name,"--rm","-d","-p","127.0.0.1::5432",
                "-e","POSTGRES_PASSWORD="+password,"-e","POSTGRES_DB=allways_phase2","postgres:17"],
               check=True,capture_output=True)
try:
    port = subprocess.check_output(["docker","port",name,"5432/tcp"],text=True).strip()
    assert port.startswith("127.0.0.1:")
    dsn=f"host=127.0.0.1 port={port.split(':')[-1]} dbname=allways_phase2 user=postgres password={password} connect_timeout=2"
    for _ in range(50):
        try:
            conn=psycopg.connect(dsn,autocommit=True)
            break
        except psycopg.OperationalError:
            time.sleep(.4)
    else:
        raise SystemExit("Local database unavailable")
    with conn:
        assert conn.execute("select current_database()").fetchone() == ("allways_phase2",)
        conn.execute("""CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
            CREATE SCHEMA auth; CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz,
            private_fixture text);""")
        for file in ("schema/insole_supabase_install_v5_2.sql","schema/insole_v52_to_v53.sql",
                     "verification/verify_insole_v53.sql","schema/rollback_insole_v53_empty.sql",
                     "schema/insole_v52_to_v53.sql","verification/verify_insole_v53.sql"):
            conn.execute((Path("supabase")/file).read_text(encoding="utf-8-sig"))
            print("Executed locally:",file,flush=True)
            if file == "schema/insole_supabase_install_v5_2.sql":
                verifier = Path("supabase/verification/verify_insole_v53.sql").read_text(encoding="utf-8")
                rows = verifier.split("WITH entries AS (",1)[1].split("INTO public_signature FROM entries;",1)[0]
                query = ("WITH entries AS (" + rows + "FROM entries").replace(
                    "AND f.prokind IN ('f','p','w')",
                    "AND f.prokind IN ('f','p','w') AND f.proname <> 'purge_expired_participants'",
                )
                with conn.transaction():
                    conn.execute("SET LOCAL search_path=pg_catalog")
                    observed = conn.execute(query).fetchone()[0]
                assert observed == "3a21232b2f611df294d8ce3e56318afe"
                print("Local v5.2 catalog matches the captured read-only remote signature (except versioned purge)")
        role_sql = Path("supabase/schema/insole_v53_runtime_role.sql").read_text(encoding="utf-8-sig")
        try:
            conn.execute(role_sql)
        except psycopg.errors.RaiseException as error:
            assert "PUBLIC DDL privileges" in error.diag.message_primary
            conn.execute("ROLLBACK")
        else:
            raise AssertionError("PUBLIC TEMP should prevent role provisioning")
        assert conn.execute("SELECT to_regrole('allways_api') IS NULL").fetchone() == (True,)
        print("Role provisioning stopped on PUBLIC TEMP; no partial role remained")
        conn.execute("REVOKE TEMPORARY ON DATABASE allways_phase2 FROM PUBLIC")
        conn.execute(role_sql)
        login_password=uuid4().hex
        conn.execute(sql.SQL("CREATE ROLE allways_local_login LOGIN INHERIT NOBYPASSRLS PASSWORD {}")
                     .format(sql.Literal(login_password)))
        conn.execute("GRANT allways_api TO allways_local_login WITH INHERIT TRUE, SET FALSE")
        conn.execute("SET allways.runtime_login='allways_local_login'")
        conn.execute(Path("supabase/verification/verify_insole_v53_runtime.sql").read_text(encoding="utf-8"))
        conn.execute(Path("supabase/schema/insole_v53_today_read_role.sql").read_text(encoding="utf-8"))
        conn.execute("SET allways.phase4_today='on'")
        conn.execute(Path("supabase/verification/verify_insole_v53_runtime.sql").read_text(encoding="utf-8"))
        conn.execute(Path("supabase/schema/insole_v53_reports_role.sql").read_text(encoding="utf-8"))
        conn.execute("SET allways.phase4_reports='on'")
        conn.execute(Path("supabase/verification/verify_insole_v53_runtime.sql").read_text(encoding="utf-8"))
        # v5.4 (2026-12-14): record deletion function only. Local verification before any remote approval.
        conn.execute(Path("supabase/schema/insole_v53_to_v54_record_deletion.sql").read_text(encoding="utf-8"))
        print("Executed locally: schema/insole_v53_to_v54_record_deletion.sql")
        # v5.5 (2026-12-14): AI analysis tables. Local verification only; remote apply needs separate approval.
        conn.execute(Path("supabase/schema/insole_v54_to_v55_ai.sql").read_text(encoding="utf-8"))
        print("Executed locally: schema/insole_v54_to_v55_ai.sql")
        conn.execute("CREATE TABLE allways_private.test_fixture(marker text); INSERT INTO allways_private.test_fixture VALUES('disposable_phase2');")
        conn.execute(Path("supabase/schema/insole_v53_purge_role.sql").read_text(encoding="utf-8"))
        scheduler_password=uuid4().hex
        conn.execute(sql.SQL("CREATE ROLE allways_local_scheduler LOGIN PASSWORD {}")
                     .format(sql.Literal(scheduler_password)))
        conn.execute("GRANT allways_purge TO allways_local_scheduler WITH INHERIT TRUE, SET FALSE")
        conn.execute("SET allways.purge_login='allways_local_scheduler'; SET allways.scheduler='external'")
        conn.execute(Path("supabase/verification/verify_insole_v53_operations.sql").read_text(encoding="utf-8"))
        conn.execute("""INSERT INTO public.participants(pseudonym,participant_type,source,created_at,expires_at)
                        VALUES ('DOPS','fixture','demo',now()-interval '169 hours',now()-interval '1 hour'),
                               ('SOPS','fixture','simulated',now(),now()+interval '168 hours')""")
        scheduler_dsn=f"host=127.0.0.1 port={port.split(':')[-1]} dbname=allways_phase2 user=allways_local_scheduler password={scheduler_password}"
        with psycopg.connect(scheduler_dsn) as scheduler:
            assert scheduler.execute("SELECT current_user").fetchone() == ("allways_local_scheduler",)
            assert scheduler.execute("SELECT public.purge_expired_participants()").fetchone() == (1,)
        assert conn.execute("SELECT pseudonym FROM public.participants ORDER BY pseudonym").fetchall() == [("SOPS",)]
        print("Runtime and operations SQL verified; isolated purge removed only expired synthetic data")
    runtime_dsn=f"host=127.0.0.1 port={port.split(':')[-1]} dbname=allways_phase2 user=allways_local_login password={login_password}"
    with psycopg.connect(runtime_dsn,autocommit=True) as runtime:
        assert runtime.execute("select current_user").fetchone() == ("allways_local_login",)
        for statement in (
            "CREATE TABLE public.runtime_should_fail(x int)",
            "CREATE TEMP TABLE runtime_should_fail(x int)",
            "SET row_security=off; SELECT * FROM public.participants",
            "SELECT private_fixture FROM auth.sessions",
            "SELECT id,user_id,not_after FROM auth.sessions",
            "DELETE FROM public.share_settings",
            "UPDATE public.share_settings SET participant_id=0",
            "DELETE FROM public.change_notices",
            "SELECT public.purge_expired_participants()",
            "INSERT INTO allways_private.approved_operators VALUES(gen_random_uuid())",
            "CREATE TABLE allways_private.runtime_should_fail(x int)",
            "TRUNCATE public.participants CASCADE",
            "UPDATE allways_private.participant_access SET revoked_at=now()",
            "DELETE FROM public.participants",
            "SET ROLE postgres",
            "SET ROLE allways_api",
        ):
            try:
                runtime.execute(statement)
            except psycopg.errors.InsufficientPrivilege:
                pass
            else:
                raise AssertionError("Unexpected runtime permission: "+statement)
        print("Runtime login denied DDL/TEMP, RLS off, private Auth column, unused table, purge and approval write")
    env=os.environ.copy()
    env["ALLWAYS_PHASE2_TEST_DSN"]=dsn
    env["ALLWAYS_RUNTIME_TEST_DSN"]=runtime_dsn
    env["DATABASE_URL"]=runtime_dsn
    env.pop("TEST_DATABASE_URL",None)
    env.pop("ALLWAYS_REAL_OPENAI",None)  # 일반 시험은 실제 OpenAI 플래그를 물려받지 않음 (수동 확인 하위 프로세스에만 따로 넣음)
    result=subprocess.run([sys.executable,"-m","pytest","-q","-p","no:cacheprovider","tests/test_participant_access.py","tests/test_sentences.py","tests/test_health.py","tests/test_visitor_freshness.py","tests/test_change_decision.py","tests/test_approved_20261214.py","tests/test_ai_schema_v55.py","tests/test_ai_analysis.py","tests/test_analysis.py","tests/test_ai_summary.py","tests/test_real_openai_guard.py"],env=env)
    if result.returncode == 0:
        with psycopg.connect(dsn,autocommit=True) as owner:
            try:
                owner.execute(Path("supabase/schema/rollback_insole_v53_empty.sql").read_text(encoding="utf-8-sig"))
            except psycopg.errors.RaiseException as error:
                assert "rollback refused" in error.diag.message_primary
                owner.execute("ROLLBACK")
            else:
                raise AssertionError("Nonempty access data must block rollback")
            assert owner.execute("SELECT count(*) FROM allways_private.participant_access").fetchone()[0] > 0
        print("Nonempty v5.3 rollback refused and mappings preserved")
        # v5.5 롤백 정상 경로: 일회용 DB라 pytest가 끝난 뒤(다른 시험에 영향 없음) 표를 비우고 롤백 → 다시 적용 → 스키마 시험을 다시 돈다
        with psycopg.connect(dsn,autocommit=True) as owner:
            owner.execute("TRUNCATE public.ai_analysis_metrics, public.ai_analysis_runs, public.ai_summaries")
            owner.execute(Path("supabase/schema/rollback_insole_v55_ai.sql").read_text(encoding="utf-8-sig"))
            gone=owner.execute("SELECT to_regclass('public.ai_summaries'),to_regclass('public.ai_analysis_runs'),to_regclass('public.ai_analysis_metrics')").fetchone()
            assert gone==(None,None,None),gone
            owner.execute(Path("supabase/schema/insole_v54_to_v55_ai.sql").read_text(encoding="utf-8-sig"))
            back=owner.execute("SELECT to_regclass('public.ai_summaries') IS NOT NULL AND to_regclass('public.ai_analysis_runs') IS NOT NULL AND to_regclass('public.ai_analysis_metrics') IS NOT NULL").fetchone()
            assert back==(True,),back
        print("Empty v5.5 rollback dropped the 3 tables and v5.5 re-applied cleanly")
        again=subprocess.run([sys.executable,"-m","pytest","-q","-p","no:cacheprovider","tests/test_ai_schema_v55.py"],env=env)
        assert again.returncode==0,"v5.5 schema tests failed after re-apply"
        if os.environ.get("ALLWAYS_REAL_OPENAI")=="1":  # 수동: backend/.env의 키·모델로 실제 OpenAI를 부르는 확인 (비용 발생)
            real=subprocess.run([sys.executable,"-m","pytest","-q","-s","-p","no:cacheprovider","tests/manual_real_openai.py"],env={**env,"ALLWAYS_REAL_OPENAI":"1"})
            assert real.returncode==0,"manual real OpenAI check failed"
        env["SUPABASE_URL"] = ""
        env["SUPABASE_PUBLISHABLE_KEY"] = ""
        with socket.socket() as listener:
            listener.bind(("127.0.0.1",0))
            http_port = listener.getsockname()[1]
        server = subprocess.Popen(
            [sys.executable,"-m","uvicorn","app.main:app","--host","127.0.0.1","--port",str(http_port)],
            env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        base = f"http://127.0.0.1:{http_port}"
        try:
            for _ in range(50):
                try:
                    with urlopen(base+"/api/health",timeout=1) as response:
                        assert response.status==200 and json.load(response)["ok"]
                    break
                except OSError:
                    if server.poll() is not None:
                        raise
                    time.sleep(.2)
            else:
                raise RuntimeError("isolated app failed health check")
            for endpoint in ("/api/config","/docs"):
                with urlopen(base+endpoint,timeout=3) as response:
                    assert response.status==200
            for endpoint in ("/api/participants/P01/context","/api/participants/P01/my-walks/current"):
                try:
                    urlopen(base+endpoint,timeout=3)
                except HTTPError as error:
                    assert error.code==401
                else:
                    raise RuntimeError("unauthenticated endpoint accepted")
            print("Isolated HTTP /api/health=200 ok=true /api/config=200 /docs=200; missing-Bearer participant routes=401")
        finally:
            server.terminate()
            server.wait(timeout=8)
finally:
    subprocess.run(["docker","stop","-t","2",name],check=True,capture_output=True)
    print("Disposable database removed")
raise SystemExit(result.returncode)
