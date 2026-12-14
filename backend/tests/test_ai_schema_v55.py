"""v5.5 AI analysis tables (FR-AD-402·403·504~506). Disposable local PostgreSQL only; skipped otherwise.

Covers:
- the runtime role can INSERT/SELECT but not UPDATE/DELETE
- duplicate summaries are rejected (also when date_b is NULL)
- visitor (체험자) rows are rejected
- allways_private.delete_participant_records removes all three tables' rows together
- the v5.5 rollback refuses while any row exists
"""
import os
from pathlib import Path
from uuid import uuid4

import psycopg
import pytest
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

SHA_A = "a" * 64
SHA_B = "b" * 64
ROLLBACK = Path(__file__).resolve().parents[1] / "supabase" / "schema" / "rollback_insole_v55_ai.sql"


@pytest.fixture
def conns():
    dsn = os.getenv("ALLWAYS_PHASE2_TEST_DSN")
    if not dsn:
        pytest.skip("Requires a disposable Phase 2 PostgreSQL")
    opts = conninfo_to_dict(dsn)
    assert opts.get("host") == "127.0.0.1" and opts.get("dbname") == "allways_phase2"
    runtime_dsn = os.getenv("ALLWAYS_RUNTIME_TEST_DSN")
    if not runtime_dsn:
        pytest.skip("Requires the local runtime login")
    with psycopg.connect(dsn, autocommit=True, row_factory=dict_row) as owner:
        if owner.execute("SELECT to_regclass('public.ai_summaries') IS NULL AS missing").fetchone()["missing"]:
            pytest.skip("v5.5 is not applied to this database")
        with psycopg.connect(runtime_dsn, autocommit=True, row_factory=dict_row) as runtime:
            yield owner, runtime


def make_participant(owner, kind="tester"):
    """Fixture participant + access row. Returns (participant_id, auth_user_id)."""
    # 가명 형식: 시연자 P…, 체험자 V… (대문자·숫자, 최대 10자)
    pseudonym = ("V" if kind == "visitor" else "P") + uuid4().hex[:8].upper()
    if kind == "visitor":
        row = owner.execute(
            """INSERT INTO public.participants(pseudonym, participant_type, source, consent_at, consent_version, created_at, expires_at)
               VALUES (%s,'visitor','measured',now(),'v1',now(),now()+interval '168 hours') RETURNING participant_id""",
            (pseudonym,),
        ).fetchone()
    else:
        row = owner.execute(
            "INSERT INTO public.participants(pseudonym) VALUES (%s) RETURNING participant_id", (pseudonym,)
        ).fetchone()
    subject = uuid4()
    owner.execute(
        "INSERT INTO allways_private.participant_access(participant_id, auth_user_id) VALUES (%s,%s)",
        (row["participant_id"], subject),
    )
    return row["participant_id"], subject


def summary(runtime, participant, kind="daily", date_b=None, sha=SHA_A, version="p1"):
    return runtime.execute(
        """INSERT INTO public.ai_summaries(participant_id, kind, date_a, date_b, input_sha256, prompt_version,
                                           model, source, summary_text)
           VALUES (%s,%s,'2026-12-10',%s,%s,%s,'test-model','llm','오늘은 평소처럼 걸었어요.') RETURNING summary_id""",
        (participant, kind, date_b, sha, version),
    ).fetchone()["summary_id"]


def analysis_run(runtime, participant, sha=SHA_A):
    return runtime.execute(
        """INSERT INTO public.ai_analysis_runs(client_run_id, participant_id, local_date, source_csv_sha256,
               model_a_version, model_b_version, event_method_left, event_method_right,
               rule_steps_left, rule_steps_right, model_steps_left, model_steps_right, analyzed_at)
           VALUES (%s,%s,'2026-12-10',%s,'a1','b1','model','rule',10,11,10,12,now()) RETURNING run_id""",
        (uuid4(), participant, sha),
    ).fetchone()["run_id"]


def metric(runtime, run_id):
    runtime.execute(
        "INSERT INTO public.ai_analysis_metrics(run_id, metric, side, n, sum_value, sumsq_value) VALUES (%s,'stance_sec','L',3,1.8,1.1)",
        (run_id,),
    )


def count(owner, table, where, params):
    return owner.execute(f"SELECT count(*) AS n FROM public.{table} WHERE {where}", params).fetchone()["n"]


def test_runtime_role_can_insert_and_read_but_not_change_or_delete(conns):
    owner, runtime = conns
    participant, _ = make_participant(owner)
    summary_id = summary(runtime, participant)
    run_id = analysis_run(runtime, participant)
    metric(runtime, run_id)
    assert runtime.execute("SELECT count(*) AS n FROM public.ai_summaries WHERE summary_id=%s", (summary_id,)).fetchone()["n"] == 1
    assert runtime.execute("SELECT count(*) AS n FROM public.ai_analysis_runs WHERE run_id=%s", (run_id,)).fetchone()["n"] == 1
    assert runtime.execute("SELECT count(*) AS n FROM public.ai_analysis_metrics WHERE run_id=%s", (run_id,)).fetchone()["n"] == 1
    for statement in (
        "UPDATE public.ai_summaries SET summary_text='바꿈'",
        "DELETE FROM public.ai_summaries",
        "UPDATE public.ai_analysis_runs SET warnings='[]'",
        "DELETE FROM public.ai_analysis_runs",
        "UPDATE public.ai_analysis_metrics SET n=0",
        "DELETE FROM public.ai_analysis_metrics",
        "TRUNCATE public.ai_summaries",
    ):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            runtime.execute(statement)


def test_duplicate_summary_is_rejected_including_null_date_b(conns):
    owner, runtime = conns
    participant, _ = make_participant(owner)
    summary(runtime, participant, kind="daily", date_b=None)
    with pytest.raises(psycopg.errors.UniqueViolation):
        summary(runtime, participant, kind="daily", date_b=None)  # date_b NULL도 중복
    summary(runtime, participant, kind="daily", date_b=None, sha=SHA_B)  # 입력이 다르면 허용
    summary(runtime, participant, kind="daily", date_b=None, version="p2")  # 프롬프트 버전이 다르면 허용
    summary(runtime, participant, kind="compare", date_b="2026-12-09")
    with pytest.raises(psycopg.errors.UniqueViolation):
        summary(runtime, participant, kind="compare", date_b="2026-12-09")
    # kind와 date_b가 어긋나면 거부
    with pytest.raises(psycopg.errors.CheckViolation):
        summary(runtime, participant, kind="compare", date_b=None, sha="c" * 64)


def test_visitor_rows_are_rejected(conns):
    owner, runtime = conns
    visitor, _ = make_participant(owner, "visitor")
    with pytest.raises(psycopg.errors.RaiseException):
        summary(runtime, visitor)
    with pytest.raises(psycopg.errors.RaiseException):
        analysis_run(runtime, visitor)
    assert count(owner, "ai_summaries", "participant_id=%s", (visitor,)) == 0
    assert count(owner, "ai_analysis_runs", "participant_id=%s", (visitor,)) == 0


def test_deleting_participant_removes_all_three_tables(conns):
    owner, runtime = conns
    participant, subject = make_participant(owner)
    other, _ = make_participant(owner)
    summary(runtime, participant)
    run_id = analysis_run(runtime, participant)
    metric(runtime, run_id)
    summary(runtime, other)
    assert runtime.execute(
        "SELECT allways_private.delete_participant_records(%s,%s) AS ok", (participant, subject)
    ).fetchone()["ok"] is True
    assert count(owner, "ai_summaries", "participant_id=%s", (participant,)) == 0
    assert count(owner, "ai_analysis_runs", "participant_id=%s", (participant,)) == 0
    assert count(owner, "ai_analysis_metrics", "run_id=%s", (run_id,)) == 0
    assert count(owner, "ai_summaries", "participant_id=%s", (other,)) == 1  # 다른 참여자는 그대로


def test_rollback_is_refused_while_rows_exist(conns):
    owner, runtime = conns
    participant, _ = make_participant(owner)
    summary(runtime, participant)
    with pytest.raises(psycopg.errors.RaiseException) as raised:
        owner.execute(ROLLBACK.read_text(encoding="utf-8-sig"))
    assert "rollback refused" in raised.value.diag.message_primary
    owner.execute("ROLLBACK")  # 스크립트가 연 트랜잭션을 정리
    assert owner.execute("SELECT to_regclass('public.ai_summaries') IS NOT NULL AS present").fetchone()["present"]


def test_fallback_reason_values_and_source_pairing(conns):
    owner, runtime = conns
    participant, _ = make_participant(owner)
    insert = """INSERT INTO public.ai_summaries(participant_id, kind, date_a, input_sha256, prompt_version,
                                                  model, source, fallback_reason, summary_text)
                VALUES (%s,'home','2026-12-10',%s,'p1','m',%s,%s,'걸음을 모으고 있어요.')"""
    for index, reason in enumerate(("number_mismatch", "banned_word", "format", "timeout", "error", "disabled")):
        runtime.execute(insert, (participant, f"{index:x}" * 64, "template", reason))
    for source, reason in (("template", "other"), ("template", None), ("llm", "format")):
        with pytest.raises(psycopg.errors.CheckViolation):
            runtime.execute(insert, (participant, "f" * 64, source, reason))
