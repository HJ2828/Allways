-- ALLWays v5.5 (2026-12-14) · AI 분석 (FR-AD-402·403·504~506, NFR-AN-003)
-- 테이블 3개 추가. 기존 테이블·컬럼은 바꾸지 않는다.
-- 로컬 PostgreSQL에서 검증한 뒤, 원격 Supabase 적용은 별도 승인 후 마이그레이션 소유자가 실행한다.
BEGIN;

CREATE TABLE public.ai_summaries (
    summary_id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    participant_id  bigint       NOT NULL REFERENCES public.participants ON DELETE CASCADE,
    kind            varchar(10)  NOT NULL CHECK (kind IN ('compare','daily','home')),
    date_a          date         NOT NULL,
    date_b          date         NULL,
    input_sha256    char(64)     NOT NULL CHECK (input_sha256 ~ '^[0-9a-f]{64}$'),
    prompt_version  varchar(20)  NOT NULL,
    model           varchar(40)  NOT NULL,
    source          varchar(10)  NOT NULL CHECK (source IN ('llm','template')),
    fallback_reason varchar(30)  NULL CHECK (fallback_reason IN ('number_mismatch','banned_word','format','timeout','error','disabled')),
    summary_text    varchar(500) NOT NULL CHECK (length(btrim(summary_text)) > 0),
    latency_ms      integer      NULL CHECK (latency_ms >= 0),
    created_at      timestamptz  NOT NULL DEFAULT now(),
    CHECK ((kind = 'compare') = (date_b IS NOT NULL)),
    CHECK ((source = 'template') = (fallback_reason IS NOT NULL))
);
-- date_b가 NULL인 하루·홈 요약도 중복을 막기 위해 COALESCE로 유일 인덱스를 만든다.
CREATE UNIQUE INDEX uq_ai_summary_input ON public.ai_summaries
    (participant_id, kind, date_a, COALESCE(date_b, date '0001-01-01'), input_sha256, prompt_version);
COMMENT ON TABLE public.ai_summaries IS 'AI 요약 1건 (FR-AD-504~506). 외부 AI에는 집계값만 보냄 (NFR-DE-004)';

CREATE TABLE public.ai_analysis_runs (
    run_id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_run_id       uuid         NOT NULL UNIQUE,
    participant_id      bigint       NOT NULL REFERENCES public.participants ON DELETE CASCADE,
    local_date          date         NOT NULL,
    source_csv_sha256   char(64)     NOT NULL CHECK (source_csv_sha256 ~ '^[0-9a-f]{64}$'),
    model_a_version     varchar(40)  NOT NULL,
    model_b_version     varchar(40)  NOT NULL,
    event_method_left   varchar(10)  NOT NULL CHECK (event_method_left IN ('model','rule')),
    event_method_right  varchar(10)  NOT NULL CHECK (event_method_right IN ('model','rule')),
    rule_steps_left     integer      NOT NULL CHECK (rule_steps_left >= 0),
    rule_steps_right    integer      NOT NULL CHECK (rule_steps_right >= 0),
    model_steps_left    integer      NOT NULL CHECK (model_steps_left >= 0),
    model_steps_right   integer      NOT NULL CHECK (model_steps_right >= 0),
    walking_share       real         NULL CHECK (walking_share BETWEEN 0 AND 1),
    warnings            jsonb        NULL,
    analyzed_at         timestamptz  NOT NULL,
    created_at          timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT uq_ai_run_input UNIQUE (participant_id, local_date, source_csv_sha256, model_a_version, model_b_version)
);
COMMENT ON TABLE public.ai_analysis_runs IS '보행 AI 모델 하루 분석 1회 (FR-AD-402·403). steps와 섞지 않음';

CREATE TABLE public.ai_analysis_metrics (
    run_id       bigint           NOT NULL REFERENCES public.ai_analysis_runs ON DELETE CASCADE,
    metric       varchar(30)      NOT NULL,
    side         char(1)          NOT NULL CHECK (side IN ('L','R','B')),
    n            integer          NOT NULL CHECK (n >= 0),
    sum_value    double precision NOT NULL,
    sumsq_value  double precision NOT NULL CHECK (sumsq_value >= 0),
    CONSTRAINT pk_ai_analysis_metrics PRIMARY KEY (run_id, metric, side),
    CHECK (n <> 0 OR (sum_value = 0 AND sumsq_value = 0))
);
COMMENT ON TABLE public.ai_analysis_metrics IS 'AI 분석 지표별 개수·합·제곱합 (NFR-AN-002)';

-- 체험자 기록은 만들지 않는다 (FR-UU-407). v5.2의 같은 트리거 함수를 쓴다.
CREATE TRIGGER visitor_no_ai_summaries BEFORE INSERT OR UPDATE ON public.ai_summaries
    FOR EACH ROW EXECUTE FUNCTION public.reject_visitor_analytics();
CREATE TRIGGER visitor_no_ai_runs BEFORE INSERT OR UPDATE ON public.ai_analysis_runs
    FOR EACH ROW EXECUTE FUNCTION public.reject_visitor_analytics();

ALTER TABLE public.ai_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_analysis_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_analysis_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_summaries, public.ai_analysis_runs, public.ai_analysis_metrics FROM PUBLIC, anon, authenticated;

-- 런타임 역할: 읽기·쓰기만. 수정·삭제는 참여자 삭제 연쇄로만 일어난다.
DO $$
DECLARE relation regclass;
BEGIN
  IF to_regrole('allways_api') IS NOT NULL THEN
    GRANT SELECT, INSERT ON public.ai_summaries, public.ai_analysis_runs, public.ai_analysis_metrics TO allways_api;
    FOREACH relation IN ARRAY ARRAY['public.ai_summaries','public.ai_analysis_runs','public.ai_analysis_metrics']::regclass[]
    LOOP
      EXECUTE format('CREATE POLICY allways_api_read ON %s FOR SELECT TO allways_api USING (true)', relation);
      EXECUTE format('CREATE POLICY allways_api_insert ON %s FOR INSERT TO allways_api WITH CHECK (true)', relation);
    END LOOP;
  END IF;
END $$;

COMMIT;
