-- v5.5 되돌리기: AI 분석 테이블 3개를 지운다. 세 테이블이 모두 비어 있을 때만 지우고,
-- 하나라도 행이 있으면 거부한다 (rollback_insole_v53_empty.sql과 같은 방식). 저장된 분석·요약은 지우지 않는다.
BEGIN;
LOCK TABLE public.ai_summaries, public.ai_analysis_runs, public.ai_analysis_metrics IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
    IF EXISTS (SELECT FROM public.ai_summaries)
        OR EXISTS (SELECT FROM public.ai_analysis_runs)
        OR EXISTS (SELECT FROM public.ai_analysis_metrics)
    THEN RAISE EXCEPTION 'v5.5 AI analysis data exists; rollback refused'; END IF;
END $$;
DROP TABLE public.ai_analysis_metrics, public.ai_analysis_runs, public.ai_summaries;
COMMIT;
