BEGIN;
SET LOCAL search_path = public;
-- =====================================================================
-- LG AI 스마트 인솔 MVP · ERD v5.2 (원문 기반 / PostgreSQL)
-- 기준: 요구사항 정의서(기능 76 · 비기능 28), 유스케이스 명세서 v0.4,
--       인솔 하이파이 v3.2 데이터 형식, 클립 펌웨어 v0.1
-- ERDCloud: 가져오기(Import) → DBMS를 PostgreSQL로 선택 → 이 파일 내용 붙여 넣기
-- 원시값(ADC·IMU)은 DB에 두지 않는다(REQ-07.2). 녹화·라벨 기능은 제외한다.
-- 신규 설치용 DDL. 기존 데이터가 있는 DB에 그대로 실행하지 않는다.
-- 시각은 모두 UTC(timestamptz)로 저장하고, 시간별 집계의 날짜·시간 칸만 한국 시각이다.
-- ID는 ERDCloud 호환을 위해 BIGINT 유지. 실행용 파일에서 IDENTITY를 설정한다.
-- 출처와 참여자 식별은 participants에서 관리. demo/simulated는 별도 가명 ID.
-- hourly_agg는 세션별 캐시. 하루 집계는 source별 VIEW로 제공.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 사람
-- ---------------------------------------------------------------------
CREATE TABLE participants (
    participant_id   BIGINT GENERATED ALWAYS AS IDENTITY       NOT NULL,
    pseudonym        VARCHAR(10)  NOT NULL,
    participant_type VARCHAR(10)  NOT NULL DEFAULT 'tester',
    source           VARCHAR(10)  NOT NULL DEFAULT 'measured',
    consent_at       TIMESTAMPTZ  NULL,
    consent_version  VARCHAR(30)  NULL,
    expires_at       TIMESTAMPTZ  NULL,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT pk_participants PRIMARY KEY (participant_id),
    CONSTRAINT uq_participants_pseudonym UNIQUE (pseudonym),
    CONSTRAINT uq_participants_id_source UNIQUE (participant_id, source)
);

CREATE TABLE share_settings (
    participant_id      BIGINT      NOT NULL,
    share_steps         BOOLEAN     NOT NULL DEFAULT FALSE,
    share_walk_days     BOOLEAN     NOT NULL DEFAULT FALSE,
    share_change_notice BOOLEAN     NOT NULL DEFAULT FALSE,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT pk_share_settings PRIMARY KEY (participant_id)
);

-- ---------------------------------------------------------------------
-- 2. 기준값: 0점(보정)과 1점(내 걸음)
-- ---------------------------------------------------------------------
CREATE TABLE calibrations (
    calibration_id BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    client_calibration_id UUID NOT NULL UNIQUE,
    participant_id BIGINT      NOT NULL,
    posture        VARCHAR(10) NOT NULL DEFAULT 'standing',
    calibrated_at  TIMESTAMPTZ NOT NULL,
    imu_calibration JSONB NULL,
    CONSTRAINT pk_calibrations PRIMARY KEY (calibration_id),
    CONSTRAINT uq_calibration_owner UNIQUE (calibration_id, participant_id)
);

CREATE TABLE calibration_channels (
    calibration_id BIGINT      NOT NULL,
    side           CHAR(1)     NOT NULL,
    channel        VARCHAR(2)  NOT NULL,
    r_ohm          INTEGER     NOT NULL,
    g_zero_us      REAL        NOT NULL,
    g_stand_us     REAL        NULL,
    g_press_us     REAL        NULL,
    CONSTRAINT pk_calibration_channels PRIMARY KEY (calibration_id, side, channel)
);

CREATE TABLE calibration_checks (
    check_id       BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    client_check_id UUID NOT NULL UNIQUE,
    calibration_id BIGINT      NOT NULL,
    check_type     VARCHAR(10) NOT NULL,
    result         VARCHAR(10) NOT NULL,
    checked_at     TIMESTAMPTZ NOT NULL,
    CONSTRAINT pk_calibration_checks PRIMARY KEY (check_id)
);

CREATE TABLE baselines (
    baseline_id    BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    client_baseline_id UUID NOT NULL UNIQUE,
    participant_id BIGINT      NOT NULL,
    calibration_id BIGINT      NOT NULL,
    session_id     BIGINT      NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL,
    is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
    name           VARCHAR(40) NOT NULL DEFAULT '내 걸음',
    shoe_note      VARCHAR(200) NULL,
    steps_left     SMALLINT    NOT NULL,
    steps_right    SMALLINT    NOT NULL,
    CONSTRAINT pk_baselines PRIMARY KEY (baseline_id),
    CONSTRAINT uq_baseline_owner UNIQUE (baseline_id, participant_id)
);

CREATE TABLE baseline_channels (
    baseline_id BIGINT     NOT NULL,
    side        CHAR(1)    NOT NULL,
    channel     VARCHAR(2) NOT NULL,
    g_max_us    REAL       NOT NULL,
    CONSTRAINT pk_baseline_channels PRIMARY KEY (baseline_id, side, channel)
);

CREATE TABLE baseline_metrics (
    baseline_id BIGINT           NOT NULL,
    metric      VARCHAR(30)      NOT NULL,
    side        CHAR(1)          NOT NULL,
    observation_unit VARCHAR(12) NOT NULL,
    n           INTEGER          NOT NULL,
    sum_value   DOUBLE PRECISION NOT NULL,
    sumsq_value DOUBLE PRECISION NOT NULL,
    CONSTRAINT pk_baseline_metrics PRIMARY KEY (baseline_id, metric, side)
);

-- ---------------------------------------------------------------------
-- 3. 측정
-- ---------------------------------------------------------------------
CREATE TABLE sessions (
    session_id        BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    participant_id    BIGINT      NOT NULL,
    calibration_id    BIGINT      NULL,
    baseline_id       BIGINT      NULL,
    source            VARCHAR(10) NOT NULL DEFAULT 'measured',
    device_type       VARCHAR(10) NOT NULL,
    measurement_context VARCHAR(12) NOT NULL DEFAULT 'daily_walk',
    client_session_id UUID NOT NULL,
    demo_asset_id     VARCHAR(100) NULL,
    dashboard_version VARCHAR(20) NOT NULL,
    started_at        TIMESTAMPTZ NOT NULL,
    ended_at          TIMESTAMPTZ NULL,
    CONSTRAINT pk_sessions PRIMARY KEY (session_id),
    CONSTRAINT uq_sessions_client UNIQUE (client_session_id),
    CONSTRAINT uq_sessions_owner UNIQUE (session_id, participant_id)
);

CREATE TABLE session_devices (
    session_id BIGINT NOT NULL,
    side CHAR(1) NOT NULL,
    firmware_version SMALLINT NULL,
    packet_format VARCHAR(10) NULL,
    sample_rate_hz SMALLINT NULL,
    r_h_ohm INTEGER NULL,
    r_m1_ohm INTEGER NULL,
    r_m5_ohm INTEGER NULL,
    CONSTRAINT pk_session_devices PRIMARY KEY (session_id, side)
);

CREATE TABLE steps (
    step_id       BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    session_id    BIGINT      NOT NULL,
    side          CHAR(1)     NOT NULL,
    step_no       INTEGER     NOT NULL,
    batch_id      UUID        NOT NULL,
    contact_at    TIMESTAMPTZ NOT NULL,
    stance_ms     INTEGER     NULL,
    swing_ms      INTEGER     NULL,
    stride_ms     INTEGER     NULL,
    is_valid      BOOLEAN     NOT NULL,
    strike_type   VARCHAR(10) NULL,
    peak_h_us     REAL        NULL,
    peak_m1_us    REAL        NULL,
    peak_m5_us    REAL        NULL,
    contact_h_sum_us DOUBLE PRECISION NULL,
    contact_m1_sum_us DOUBLE PRECISION NULL,
    contact_m5_sum_us DOUBLE PRECISION NULL,
    CONSTRAINT pk_steps PRIMARY KEY (step_id),
    CONSTRAINT uq_steps_session_side_no UNIQUE (session_id, side, step_no)
);

CREATE TABLE events (
    event_id       BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    client_event_id UUID        NOT NULL,
    participant_id BIGINT      NOT NULL,
    session_id     BIGINT      NULL,
    event_type     VARCHAR(30) NOT NULL,
    side           CHAR(1)     NULL,
    occurred_at    TIMESTAMPTZ NOT NULL,
    detail         JSONB       NULL,
    CONSTRAINT pk_events PRIMARY KEY (event_id),
    CONSTRAINT uq_events_client UNIQUE (client_event_id)
);

CREATE TABLE sync_batches (
    batch_id       UUID        NOT NULL,
    session_id     BIGINT      NOT NULL,
    trigger_type   VARCHAR(12) NOT NULL,
    received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    covered_from   TIMESTAMPTZ NULL,
    covered_to     TIMESTAMPTZ NULL,
    payload_sha256 CHAR(64)    NOT NULL,
    CONSTRAINT pk_sync_batches PRIMARY KEY (batch_id),
    CONSTRAINT uq_batch_session UNIQUE (batch_id, session_id)
);

-- ---------------------------------------------------------------------
-- 4. 집계 (날짜별 값은 이 표 24행의 합으로 계산: 별도 표 없음)
-- ---------------------------------------------------------------------
CREATE TABLE hourly_agg (
    session_id      BIGINT           NOT NULL,
    local_date      DATE             NOT NULL,
    hour_of_day     SMALLINT         NOT NULL,
    side            CHAR(1)          NOT NULL,
    step_count      INTEGER          NOT NULL DEFAULT 0,
    valid_count     INTEGER          NOT NULL DEFAULT 0,
    stride_total_ms         BIGINT           NOT NULL DEFAULT 0,
    stance_n        INTEGER          NOT NULL DEFAULT 0,
    stance_sum_ms      DOUBLE PRECISION NOT NULL DEFAULT 0,
    stance_sumsq_ms2    DOUBLE PRECISION NOT NULL DEFAULT 0,
    swing_n         INTEGER          NOT NULL DEFAULT 0,
    swing_sum_ms       DOUBLE PRECISION NOT NULL DEFAULT 0,
    swing_sumsq_ms2     DOUBLE PRECISION NOT NULL DEFAULT 0,
    stride_n        INTEGER          NOT NULL DEFAULT 0,
    stride_sumsq_ms2    DOUBLE PRECISION NOT NULL DEFAULT 0,
    inner_n         INTEGER          NOT NULL DEFAULT 0,
    inner_sum       DOUBLE PRECISION NOT NULL DEFAULT 0,
    inner_sumsq     DOUBLE PRECISION NOT NULL DEFAULT 0,
    load_sum_us     DOUBLE PRECISION NOT NULL DEFAULT 0,
    load_n          INTEGER          NOT NULL DEFAULT 0,
    heel_count      INTEGER          NOT NULL DEFAULT 0,
    forefoot_count  INTEGER          NOT NULL DEFAULT 0,
    unclear_count   INTEGER          NOT NULL DEFAULT 0,
    fore_n INTEGER NOT NULL DEFAULT 0,
    fore_sum DOUBLE PRECISION NOT NULL DEFAULT 0,
    fore_sumsq DOUBLE PRECISION NOT NULL DEFAULT 0,
    cadence_n INTEGER NOT NULL DEFAULT 0,
    cadence_sum_spm DOUBLE PRECISION NOT NULL DEFAULT 0,
    cadence_sumsq_spm2 DOUBLE PRECISION NOT NULL DEFAULT 0,
    CONSTRAINT pk_hourly_agg PRIMARY KEY (session_id, local_date, hour_of_day, side)
);

-- ---------------------------------------------------------------------
-- 5. 안내·생활 흐름
-- ---------------------------------------------------------------------
CREATE TABLE change_notices (
    notice_id      BIGINT GENERATED ALWAYS AS IDENTITY           NOT NULL,
    participant_id BIGINT           NOT NULL,
    session_id     BIGINT           NOT NULL,
    metric         VARCHAR(30)      NOT NULL,
    side           CHAR(1)          NOT NULL DEFAULT 'B',
    usual_value    DOUBLE PRECISION NOT NULL,
    current_value  DOUBLE PRECISION NOT NULL,
    usual_sd       DOUBLE PRECISION NULL,
    threshold_value DOUBLE PRECISION NOT NULL,
    baseline_id    BIGINT NULL,
    usual_from     DATE NULL,
    usual_to       DATE NULL,
    usual_day_count SMALLINT NOT NULL DEFAULT 0,
    rule_version   VARCHAR(20) NOT NULL,
    shown_at       TIMESTAMPTZ      NOT NULL,
    CONSTRAINT pk_change_notices PRIMARY KEY (notice_id)
);

CREATE TABLE outings (
    outing_id           BIGINT GENERATED ALWAYS AS IDENTITY       NOT NULL,
    client_outing_id    UUID         NOT NULL,
    participant_id      BIGINT       NOT NULL,
    started_at          TIMESTAMPTZ  NOT NULL,
    heading_home_at     TIMESTAMPTZ  NULL,
    arrived_at          TIMESTAMPTZ  NULL,
    step_count          INTEGER      NULL,
    walk_ms             BIGINT       NULL,
    suggestion_shown_at TIMESTAMPTZ  NULL,
    suggestion_reason   VARCHAR(200) NULL,
    suggestion_response VARCHAR(10)  NULL,
    responded_at        TIMESTAMPTZ  NULL,
    CONSTRAINT pk_outings PRIMARY KEY (outing_id),
    CONSTRAINT uq_outings_client UNIQUE (client_outing_id)
);

CREATE TABLE game_results (
    game_result_id BIGINT GENERATED ALWAYS AS IDENTITY      NOT NULL,
    client_result_id UUID        NOT NULL,
    participant_id BIGINT      NOT NULL,
    session_id     BIGINT      NOT NULL,
    calibration_id BIGINT      NULL,
    game           VARCHAR(10) NOT NULL,
    input_mode     VARCHAR(10) NOT NULL,
    character_name VARCHAR(30) NULL,
    latency_ms     INTEGER     NULL,
    success_count  INTEGER     NOT NULL,
    attempt_count  INTEGER     NOT NULL,
    max_bpm        SMALLINT    NULL,
    mean_offset_ms  INTEGER     NULL,
    hold_ms_max    INTEGER     NULL,
    extra_metrics  JSONB       NULL,
    ended_at       TIMESTAMPTZ NOT NULL,
    CONSTRAINT pk_game_results PRIMARY KEY (game_result_id),
    CONSTRAINT uq_game_results_client UNIQUE (client_result_id)
);

-- ---------------------------------------------------------------------
-- 관계 (외래키). 참여자를 지우면 그 사람의 기록이 모두 지워진다(FR-AD-801).
-- ---------------------------------------------------------------------
ALTER TABLE share_settings       ADD CONSTRAINT fk_share_settings_participant       FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE calibrations         ADD CONSTRAINT fk_calibrations_participant         FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE calibration_channels ADD CONSTRAINT fk_calibration_channels_calib       FOREIGN KEY (calibration_id) REFERENCES calibrations (calibration_id) ON DELETE CASCADE;
ALTER TABLE calibration_checks   ADD CONSTRAINT fk_calibration_checks_calib         FOREIGN KEY (calibration_id) REFERENCES calibrations (calibration_id) ON DELETE CASCADE;
ALTER TABLE baselines            ADD CONSTRAINT fk_baselines_participant            FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE baselines            ADD CONSTRAINT fk_baselines_calibration            FOREIGN KEY (calibration_id, participant_id) REFERENCES calibrations (calibration_id, participant_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE baselines            ADD CONSTRAINT fk_baselines_session                FOREIGN KEY (session_id, participant_id) REFERENCES sessions (session_id, participant_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE baseline_channels    ADD CONSTRAINT fk_baseline_channels_baseline       FOREIGN KEY (baseline_id)    REFERENCES baselines (baseline_id) ON DELETE CASCADE;
ALTER TABLE baseline_metrics     ADD CONSTRAINT fk_baseline_metrics_baseline        FOREIGN KEY (baseline_id)    REFERENCES baselines (baseline_id) ON DELETE CASCADE;
ALTER TABLE sessions             ADD CONSTRAINT fk_sessions_participant             FOREIGN KEY (participant_id, source) REFERENCES participants (participant_id, source) ON DELETE CASCADE;
ALTER TABLE sessions             ADD CONSTRAINT fk_sessions_calibration             FOREIGN KEY (calibration_id, participant_id) REFERENCES calibrations (calibration_id, participant_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE sessions             ADD CONSTRAINT fk_sessions_baseline                FOREIGN KEY (baseline_id, participant_id) REFERENCES baselines (baseline_id, participant_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE session_devices ADD CONSTRAINT fk_session_devices_session FOREIGN KEY (session_id) REFERENCES sessions (session_id) ON DELETE CASCADE;
ALTER TABLE steps                ADD CONSTRAINT fk_steps_session                    FOREIGN KEY (session_id)     REFERENCES sessions (session_id) ON DELETE CASCADE;
ALTER TABLE events               ADD CONSTRAINT fk_events_participant               FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE events               ADD CONSTRAINT fk_events_session                   FOREIGN KEY (session_id, participant_id) REFERENCES sessions (session_id, participant_id) ON DELETE CASCADE;
ALTER TABLE change_notices       ADD CONSTRAINT fk_change_notices_participant       FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE change_notices       ADD CONSTRAINT fk_change_notices_session           FOREIGN KEY (session_id, participant_id) REFERENCES sessions (session_id, participant_id) ON DELETE CASCADE;
ALTER TABLE outings              ADD CONSTRAINT fk_outings_participant              FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE game_results         ADD CONSTRAINT fk_game_results_participant         FOREIGN KEY (participant_id) REFERENCES participants (participant_id) ON DELETE CASCADE;
ALTER TABLE game_results         ADD CONSTRAINT fk_game_results_session             FOREIGN KEY (session_id, participant_id) REFERENCES sessions (session_id, participant_id) ON DELETE CASCADE;
ALTER TABLE game_results         ADD CONSTRAINT fk_game_results_calibration         FOREIGN KEY (calibration_id, participant_id) REFERENCES calibrations (calibration_id, participant_id) DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE sync_batches ADD CONSTRAINT fk_batches_session FOREIGN KEY (session_id) REFERENCES sessions (session_id) ON DELETE CASCADE;
ALTER TABLE steps ADD CONSTRAINT fk_steps_batch FOREIGN KEY (batch_id, session_id) REFERENCES sync_batches (batch_id, session_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE hourly_agg ADD CONSTRAINT fk_hourly_session FOREIGN KEY (session_id) REFERENCES sessions (session_id) ON DELETE CASCADE;
ALTER TABLE change_notices ADD CONSTRAINT fk_notice_baseline FOREIGN KEY (baseline_id, participant_id) REFERENCES baselines (baseline_id, participant_id) DEFERRABLE INITIALLY DEFERRED;

-- ---------------------------------------------------------------------
-- 설명 (ERDCloud에서 논리 이름·주석으로 보인다)
-- ---------------------------------------------------------------------
COMMENT ON TABLE participants IS '참여자: 가명 ID로만 저장하는 사람 1명 (FR-AD-800, 802)';
COMMENT ON COLUMN participants.participant_id IS '참여자 번호 (내부 키)';
COMMENT ON COLUMN participants.pseudonym IS '가명 ID: P(참여자), V(체험자), D(데모), S(모사). 재사용하지 않음';
COMMENT ON COLUMN participants.participant_type IS 'tester(참여자·시연자) / visitor(체험자) / fixture(데모·모사)';
COMMENT ON COLUMN participants.consent_at IS '저장 동의 시각. 체험자는 이 값이 있어야 결과를 저장 (FR-AD-802)';
COMMENT ON COLUMN participants.created_at IS '등록 시각';

COMMENT ON TABLE share_settings IS '가족 공유 범위: 참여자 1명당 1행, 기본 모두 꺼짐 (FR-UU-801)';
COMMENT ON COLUMN share_settings.share_steps IS '걸음 수 공유';
COMMENT ON COLUMN share_settings.share_walk_days IS '걸은 날 수 공유';
COMMENT ON COLUMN share_settings.share_change_notice IS '변화 안내 여부 공유';
COMMENT ON COLUMN share_settings.updated_at IS '마지막으로 바꾼 시각';

COMMENT ON TABLE calibrations IS '센서 보정 1회: 0점을 정하는 일 (FR-AD-200, 202, 700)';
COMMENT ON COLUMN calibrations.calibration_id IS '보정 번호';
COMMENT ON COLUMN calibrations.participant_id IS '보정한 사람';
COMMENT ON COLUMN calibrations.posture IS 'standing(서서, UC-04) / seated(앉아서, 게임용 UC-19)';
COMMENT ON COLUMN calibrations.calibrated_at IS '보정을 마친 시각';

COMMENT ON TABLE calibration_channels IS '보정 1회의 발·센서별 값 (양발 × 3채널 = 최대 6행)';
COMMENT ON COLUMN calibration_channels.side IS 'L(왼발) / R(오른발)';
COMMENT ON COLUMN calibration_channels.channel IS 'H(뒤꿈치 ③) / M1(앞발 안쪽 ①) / M5(앞발 바깥쪽 ②)';
COMMENT ON COLUMN calibration_channels.r_ohm IS '보정 당시 분압 저항값(Ω)';
COMMENT ON COLUMN calibration_channels.g_zero_us IS '0점: 발 들기 무부하 전도도(µS)';
COMMENT ON COLUMN calibration_channels.g_stand_us IS '두 발 서기 전도도(µS). 확인 동작 판정용, 1점 아님';
COMMENT ON COLUMN calibration_channels.g_press_us IS '앉아서 3번 밟은 평균(µS). 게임 점수의 1점 (FR-AD-700)';

COMMENT ON TABLE calibration_checks IS '보정 확인 동작 1회: 그 동작을 한 순간에만 저장 (FR-AD-201, GCB)';
COMMENT ON COLUMN calibration_checks.check_type IS 'tiptoe(까치발) / heel(뒤꿈치) / outer(발 바깥쪽)';
COMMENT ON COLUMN calibration_checks.result IS 'pass(통과) / retry(재시도)';
COMMENT ON COLUMN calibration_checks.checked_at IS '동작한 시각';

COMMENT ON TABLE baselines IS '내 걸음 1개: 1점과 지표 기준을 정한 기록 (FR-AD-203, 205)';
COMMENT ON COLUMN baselines.calibration_id IS '내 걸음을 만들 때 쓴 보정(0점)';
COMMENT ON COLUMN baselines.session_id IS '내 걸음을 만든 측정. 이 측정의 steps로 언제든 다시 계산할 수 있음';
COMMENT ON COLUMN baselines.created_at IS '만든 시각';
COMMENT ON COLUMN baselines.is_active IS '지금 쓰는 내 걸음이면 참. 다시 만들면 이전 것은 거짓(이전 기록)';
COMMENT ON COLUMN baselines.steps_left IS '왼발 유효 걸음 수 (40)';
COMMENT ON COLUMN baselines.steps_right IS '오른발 유효 걸음 수 (40)';

COMMENT ON TABLE baseline_channels IS '내 걸음의 발·센서별 1점(G_max)';
COMMENT ON COLUMN baseline_channels.side IS 'L / R';
COMMENT ON COLUMN baseline_channels.channel IS 'H / M1 / M5';
COMMENT ON COLUMN baseline_channels.g_max_us IS '1점: 걸음 봉우리 전도도의 95백분위수(µS)';

COMMENT ON TABLE baseline_metrics IS '내 걸음의 측정값별 개수·합·제곱합 (발·측정값마다 1행). 평균·표준편차는 조회할 때 계산 (NFR-AN-002)';
COMMENT ON COLUMN baseline_metrics.metric IS 'stance_ms, swing_ms, stride_ms, inner_ratio, heel_strike(착지 횟수: sum = 뒤꿈치 착지 수)';
COMMENT ON COLUMN baseline_metrics.n IS '계산에 쓴 걸음 수';
COMMENT ON COLUMN baseline_metrics.sum_value IS '합';
COMMENT ON COLUMN baseline_metrics.sumsq_value IS '제곱합';

COMMENT ON TABLE sessions IS '측정 목적 및 보정·기준·기기 설정이 동일한 논리 구간. 변경되면 새 세션';
COMMENT ON COLUMN sessions.calibration_id IS '이 측정의 0점. 보정 전·데모면 비어 있음';
COMMENT ON COLUMN sessions.baseline_id IS '이 측정의 1점(내 걸음). 없으면 비어 있음';
COMMENT ON COLUMN sessions.source IS 'measured(실측) / demo(데모) / simulated(모사) (NFR-AN-001)';
COMMENT ON COLUMN sessions.device_type IS 'insole(풀 버전) / clip(라이트 버전). 데모는 재현하는 기기 유형';
COMMENT ON COLUMN sessions.dashboard_version IS '계산에 쓴 웹 프로그램·config.json 버전 (NFR-DE-003)';
COMMENT ON COLUMN sessions.started_at IS '시작 실제 시각(UTC)';
COMMENT ON COLUMN sessions.ended_at IS '끝난 시각';

COMMENT ON TABLE steps IS '걸음 1회 요약: DB의 원본 (FR-AD-304, 307)';
COMMENT ON COLUMN steps.side IS 'L / R';
COMMENT ON COLUMN steps.step_no IS '측정 안에서 그 발의 걸음 번호';
COMMENT ON COLUMN steps.contact_at IS '발이 닿은 실제 시각(UTC, ms)';
COMMENT ON COLUMN steps.stance_ms IS '지지 시간(발이 땅에 닿아 있던 시간)';
COMMENT ON COLUMN steps.swing_ms IS '공중 시간';
COMMENT ON COLUMN steps.stride_ms IS '걸음 주기(이 걸음 닿음 ~ 다음 닿음)';
COMMENT ON COLUMN steps.is_valid IS '유효 걸음이면 참(결손 구간·비정상 길이는 거짓)';
COMMENT ON COLUMN steps.strike_type IS 'heel(뒤꿈치 착지) / forefoot(앞발 착지) / unclear';
COMMENT ON COLUMN steps.peak_h_us IS '뒤꿈치 봉우리 전도도(µS, 정규화 전). 클립은 비어 있음';
COMMENT ON COLUMN steps.peak_m1_us IS '앞발 안쪽 봉우리 전도도(µS)';
COMMENT ON COLUMN steps.peak_m5_us IS '앞발 바깥쪽 봉우리 전도도(µS)';

COMMENT ON TABLE events IS '상태 변화 기록 1건: 결손·재연결·보정·공유 변경·게임 입력 등';
COMMENT ON COLUMN events.session_id IS '측정 중에 생긴 일이면 그 측정. 공유 변경처럼 측정 밖이면 비어 있음';
COMMENT ON COLUMN events.event_type IS 'gap, reconnect, calibration, baseline_set, share_changed, game_input 등. 녹화 이벤트 제외';
COMMENT ON COLUMN events.side IS '한쪽 발 일이면 L / R';
COMMENT ON COLUMN events.occurred_at IS '생긴 시각(UTC)';
COMMENT ON COLUMN events.detail IS '종류별 세부 값(JSON)';


COMMENT ON TABLE hourly_agg IS '시간별 집계: 세션 × 한국 날짜 × 0~23시 × 발. 일상 측정만, 출처 분리 (FR-AD-308)';
COMMENT ON COLUMN hourly_agg.local_date IS '한국 시각 기준 날짜';
COMMENT ON COLUMN hourly_agg.hour_of_day IS '한국 시각 기준 시(0~23)';
COMMENT ON COLUMN hourly_agg.side IS 'L / R';
COMMENT ON COLUMN hourly_agg.step_count IS '감지한 걸음 수(무효 포함)';
COMMENT ON COLUMN hourly_agg.valid_count IS '유효 걸음 수';
COMMENT ON COLUMN hourly_agg.stride_total_ms IS '유효 stride_ms의 합. 양발 기록의 시간 추정 시 중복 보정 필요';
COMMENT ON COLUMN hourly_agg.stance_n IS '지지 시간 개수';
COMMENT ON COLUMN hourly_agg.stance_sum_ms IS '지지 시간 합';
COMMENT ON COLUMN hourly_agg.stance_sumsq_ms2 IS '지지 시간 제곱합';
COMMENT ON COLUMN hourly_agg.swing_n IS '공중 시간 개수';
COMMENT ON COLUMN hourly_agg.swing_sum_ms IS '공중 시간 합';
COMMENT ON COLUMN hourly_agg.swing_sumsq_ms2 IS '공중 시간 제곱합';
COMMENT ON COLUMN hourly_agg.stride_n IS '걸음 주기 개수';
COMMENT ON COLUMN hourly_agg.stride_sumsq_ms2 IS '걸음 주기 제곱합 (리듬 변동계수 계산용)';
COMMENT ON COLUMN hourly_agg.inner_n IS '안쪽 비율 개수 (실험)';
COMMENT ON COLUMN hourly_agg.inner_sum IS '안쪽 비율 합 (실험)';
COMMENT ON COLUMN hourly_agg.inner_sumsq IS '안쪽 비율 제곱합 (실험)';
COMMENT ON COLUMN hourly_agg.load_sum_us IS '세 채널 봉우리 전도도 합의 합계 (좌우 부하 차이 계산용, 실험)';
COMMENT ON COLUMN hourly_agg.heel_count IS '뒤꿈치 착지 수';
COMMENT ON COLUMN hourly_agg.forefoot_count IS '앞발 착지 수';
COMMENT ON COLUMN hourly_agg.unclear_count IS '판정 어려움 수';

COMMENT ON TABLE change_notices IS '평소 대비 변화 안내 1건 (FR-AD-502, FR-UU-503)';
COMMENT ON COLUMN change_notices.metric IS 'stance_asym_pct, cycle_cv, cadence, stance_ms, heel_strike_pct (안내 우선순위 순)';
COMMENT ON COLUMN change_notices.side IS 'L / R / B';
COMMENT ON COLUMN change_notices.usual_value IS '비교한 평소 값(직전 3일 또는 임시 평소)';
COMMENT ON COLUMN change_notices.current_value IS '지금 값';
COMMENT ON COLUMN change_notices.shown_at IS '안내를 띄운 시각';

COMMENT ON TABLE outings IS '외출 1회와 귀가 전 가전 제안 (FR-AD-600~603). 위치 좌표는 저장하지 않음';
COMMENT ON COLUMN outings.started_at IS '외출 시작';
COMMENT ON COLUMN outings.heading_home_at IS '집으로 가는 중';
COMMENT ON COLUMN outings.arrived_at IS '집 도착';
COMMENT ON COLUMN outings.step_count IS '외출 중 걸음 수';
COMMENT ON COLUMN outings.walk_ms IS '외출 중 걸은 시간';
COMMENT ON COLUMN outings.suggestion_shown_at IS '제안을 보여 준 시각. 조건이 안 맞아 제안하지 않았으면 비어 있음';
COMMENT ON COLUMN outings.suggestion_reason IS '제안 근거 한 줄(잰 값만)';
COMMENT ON COLUMN outings.suggestion_response IS 'approved(승인) / later(다음에) / opt_out(받지 않기)';
COMMENT ON COLUMN outings.responded_at IS '응답 시각';

COMMENT ON TABLE game_results IS '게임 한 판 결과: 완료된 판 또는 명시적 자전거 체크포인트 (FR-AD-706)';
COMMENT ON COLUMN game_results.calibration_id IS '앉은 자세 보정. 클립(IMU)은 비어 있을 수 있음';
COMMENT ON COLUMN game_results.game IS 'drum(드럼 합주) / fishing(바다낚시) / bike(국토종주 자전거)';
COMMENT ON COLUMN game_results.input_mode IS 'pressure(풀 버전) / imu(라이트 버전)';
COMMENT ON COLUMN game_results.character_name IS '고른 캐릭터 [확인 필요: 목록]';
COMMENT ON COLUMN game_results.latency_ms IS '입력 지연 보정값';
COMMENT ON COLUMN game_results.success_count IS '성공 횟수';
COMMENT ON COLUMN game_results.attempt_count IS '시도 횟수';
COMMENT ON COLUMN game_results.max_bpm IS '드럼: 최고 BPM';
COMMENT ON COLUMN game_results.mean_offset_ms IS '드럼: 박자와의 평균 차이';
COMMENT ON COLUMN game_results.hold_ms_max IS '낚시: 가장 오래 버틴 시간';
COMMENT ON COLUMN game_results.extra_metrics IS '자전거 등 아직 정해지지 않은 게임별 지표(JSON) [확인 필요]';
COMMENT ON COLUMN game_results.ended_at IS '끝난 시각';

-- 키 열 이름
COMMENT ON COLUMN baseline_channels.baseline_id IS '내 걸음 번호';
COMMENT ON COLUMN baseline_metrics.baseline_id IS '내 걸음 번호';
COMMENT ON COLUMN baselines.baseline_id IS '내 걸음 번호';
COMMENT ON COLUMN baselines.participant_id IS '참여자 번호';
COMMENT ON COLUMN calibration_channels.calibration_id IS '보정 번호';
COMMENT ON COLUMN calibration_checks.calibration_id IS '보정 번호';
COMMENT ON COLUMN calibration_checks.check_id IS '확인 동작 번호';
COMMENT ON COLUMN change_notices.notice_id IS '변화 안내 번호';
COMMENT ON COLUMN change_notices.participant_id IS '참여자 번호';
COMMENT ON COLUMN change_notices.session_id IS '측정 번호';
COMMENT ON COLUMN events.event_id IS '이벤트 번호';
COMMENT ON COLUMN events.participant_id IS '참여자 번호';
COMMENT ON COLUMN game_results.game_result_id IS '게임 결과 번호';
COMMENT ON COLUMN game_results.participant_id IS '참여자 번호';
COMMENT ON COLUMN game_results.session_id IS '측정 번호';
COMMENT ON COLUMN outings.outing_id IS '외출 번호';
COMMENT ON COLUMN outings.participant_id IS '참여자 번호';
COMMENT ON COLUMN sessions.participant_id IS '참여자 번호';
COMMENT ON COLUMN sessions.session_id IS '측정 번호';
COMMENT ON COLUMN share_settings.participant_id IS '참여자 번호';
COMMENT ON COLUMN steps.session_id IS '측정 번호';
COMMENT ON COLUMN steps.step_id IS '걸음 번호(내부 키)';

-- v5.2 신규 항목 설명
COMMENT ON COLUMN participants.source IS 'measured / demo / simulated. 출처별 별도 참여자 ID';
COMMENT ON COLUMN participants.consent_version IS '동의서 버전';
COMMENT ON COLUMN participants.expires_at IS '체험자 등록 시각 + 168시간. 데모·모사도 동일한 단기 보관 정책 권장';
COMMENT ON COLUMN sessions.measurement_context IS 'daily_walk / baseline / calibration / game. 활동 라벨이 아닌 기능 구분';
COMMENT ON COLUMN sessions.client_session_id IS '브라우저가 생성한 세션 UUID, 재전송 시 유지';
COMMENT ON COLUMN sessions.demo_asset_id IS '데모 CSV 식별자 또는 버전. 개인 파일 경로 금지';
COMMENT ON TABLE sync_batches IS '동기화 묶음. UUID와 payload 해시로 재전송과 충돌 구분';
COMMENT ON COLUMN sync_batches.trigger_type IS 'auto / manual';
COMMENT ON COLUMN steps.batch_id IS '걸음을 최초 저장한 업로드 묶음';
COMMENT ON COLUMN hourly_agg.load_n IS '세 채널 봉우리가 모두 존재하는 유효 걸음 수';
COMMENT ON COLUMN baseline_metrics.side IS 'L / R / B. 양발 종합 지표는 B';
COMMENT ON COLUMN change_notices.usual_sd IS '평소 표준편차. 날짜 단위 지표는 날짜별 값의 표본 SD';
COMMENT ON COLUMN change_notices.threshold_value IS '해당 지표의 실제 비교 임계값(지표 단위)';
COMMENT ON COLUMN change_notices.rule_version IS '판정에 사용한 config 버전';
COMMENT ON COLUMN game_results.client_result_id IS '게임 결과 저장용 멱등 UUID';

ALTER TABLE participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON participants FROM PUBLIC, anon, authenticated;
ALTER TABLE share_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON share_settings FROM PUBLIC, anon, authenticated;
ALTER TABLE calibrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calibrations FROM PUBLIC, anon, authenticated;
ALTER TABLE calibration_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calibration_channels FROM PUBLIC, anon, authenticated;
ALTER TABLE calibration_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calibration_checks FROM PUBLIC, anon, authenticated;
ALTER TABLE baselines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON baselines FROM PUBLIC, anon, authenticated;
ALTER TABLE baseline_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON baseline_channels FROM PUBLIC, anon, authenticated;
ALTER TABLE baseline_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON baseline_metrics FROM PUBLIC, anon, authenticated;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sessions FROM PUBLIC, anon, authenticated;
ALTER TABLE steps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON steps FROM PUBLIC, anon, authenticated;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON events FROM PUBLIC, anon, authenticated;
ALTER TABLE sync_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_batches FROM PUBLIC, anon, authenticated;
ALTER TABLE hourly_agg ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hourly_agg FROM PUBLIC, anon, authenticated;
ALTER TABLE change_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON change_notices FROM PUBLIC, anon, authenticated;
ALTER TABLE outings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON outings FROM PUBLIC, anon, authenticated;
ALTER TABLE game_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON game_results FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE session_devices IS '세션별 발 단위 기기 설정 스냅샷: 최대 L/R 두 행. 영구 기기 마스터가 아님';
COMMENT ON COLUMN session_devices.side IS 'L/R';
COMMENT ON COLUMN session_devices.firmware_version IS '발별 펌웨어 버전';
COMMENT ON COLUMN session_devices.packet_format IS '발별 패킷 형식';
COMMENT ON COLUMN session_devices.sample_rate_hz IS '발별 샘플링 주파수 Hz';
COMMENT ON COLUMN session_devices.r_h_ohm IS '뒤꿈치 분압 저항 Ω';
COMMENT ON COLUMN session_devices.r_m1_ohm IS '앞발 안쪽 분압 저항 Ω';
COMMENT ON COLUMN session_devices.r_m5_ohm IS '앞발 바깥쪽 분압 저항 Ω';
COMMENT ON COLUMN calibrations.imu_calibration IS 'IMU 게임 보정의 가공값 및 알고리즘 버전; 원시 IMU 금지, JSON 계약은 실측 후 확정';
COMMENT ON COLUMN steps.contact_h_sum_us IS '지지구간 H 전도도 샘플 합; 비율 재계산용';
COMMENT ON COLUMN steps.contact_m1_sum_us IS '지지구간 M1 전도도 샘플 합; 비율 재계산용';
COMMENT ON COLUMN steps.contact_m5_sum_us IS '지지구간 M5 전도도 샘플 합; 비율 재계산용';
COMMENT ON COLUMN baseline_metrics.observation_unit IS 'step/block/session: 관측 단위; 날짜 SD와 혼용 금지';
COMMENT ON COLUMN hourly_agg.stride_total_ms IS '유효 동일발 주기 합; 실제 보행시간이 아닌 추정 재료';

-- ALLWays v5.2 · Supabase/PostgreSQL 15+ 보조 SQL
-- insole_supabase_tables_v5_2.sql 실행 후 적용. ERDCloud에는 넣지 않음.



-- 1. 값의 범위와 데이터 정합성
ALTER TABLE participants ADD CHECK (source IN ('measured','demo','simulated')),
 ADD CHECK (participant_type IN ('tester','visitor','fixture')),
 ADD CHECK ((source='measured' AND participant_type IN ('tester','visitor')) OR (source IN ('demo','simulated') AND participant_type='fixture')),
 ADD CHECK ((participant_type='tester' AND pseudonym ~ '^P[0-9A-Z]+$') OR (participant_type='visitor' AND pseudonym ~ '^V[0-9A-Z]+$') OR (source='demo' AND pseudonym ~ '^D[0-9A-Z]+$') OR (source='simulated' AND pseudonym ~ '^S[0-9A-Z]+$')),
 ADD CHECK (participant_type <> 'visitor' OR (consent_at IS NOT NULL AND consent_version IS NOT NULL AND length(trim(consent_version))>0 AND consent_at <= created_at)),
 ADD CHECK ((participant_type='tester' AND expires_at IS NULL) OR (participant_type IN ('visitor','fixture') AND expires_at IS NOT NULL AND expires_at=created_at+interval '168 hours'));
ALTER TABLE calibrations ADD CHECK (posture IN ('standing','seated'));
ALTER TABLE calibration_channels ADD CHECK (side IN ('L','R')), ADD CHECK (channel IN ('H','M1','M5')), ADD CHECK (r_ohm>0 AND g_zero_us>=0 AND (g_stand_us IS NULL OR g_stand_us>=0) AND (g_press_us IS NULL OR g_press_us>g_zero_us));
ALTER TABLE calibration_checks ADD CHECK (check_type IN ('tiptoe','heel','outer')), ADD CHECK (result IN ('pass','retry'));
ALTER TABLE baselines ADD CHECK (steps_left>=40 AND steps_right>=40);
ALTER TABLE baseline_channels ADD CHECK (side IN ('L','R')), ADD CHECK (channel IN ('H','M1','M5')), ADD CHECK (g_max_us>0);
ALTER TABLE baseline_metrics ADD CHECK (side IN ('L','R','B')), ADD CHECK (observation_unit IN ('step','block','session')), ADD CHECK (n>=0 AND sumsq_value>=0 AND (n<>0 OR (sum_value=0 AND sumsq_value=0)));
ALTER TABLE sessions ADD CHECK (measurement_context IN ('daily_walk','baseline','calibration','game')),
 ADD CHECK (device_type IN ('insole','clip')), ADD CHECK (ended_at IS NULL OR ended_at>=started_at),
 ADD CHECK (source<>'demo' OR demo_asset_id IS NOT NULL),
 ADD CHECK (measurement_context<>'baseline' OR (calibration_id IS NOT NULL AND baseline_id IS NULL)),
 ADD CHECK (device_type<>'clip' OR baseline_id IS NULL);
ALTER TABLE session_devices ADD CHECK (side IN ('L','R')), ADD CHECK (sample_rate_hz>0), ADD CHECK (r_h_ohm>0 AND r_m1_ohm>0 AND r_m5_ohm>0);
ALTER TABLE sync_batches ADD CHECK (trigger_type IN ('auto','manual')), ADD CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'), ADD CHECK (covered_to>=covered_from);
ALTER TABLE steps ADD CHECK (side IN ('L','R')), ADD CHECK (step_no>=0), ADD CHECK (stance_ms>=0 AND swing_ms>=0 AND stride_ms>0), ADD CHECK (strike_type IN ('heel','forefoot','unclear')), ADD CHECK (peak_h_us>=0 AND peak_m1_us>=0 AND peak_m5_us>=0);
ALTER TABLE events ADD CHECK (side IN ('L','R')), ADD CHECK (event_type NOT IN ('label_start','label_end','recording_start','recording_end'));
ALTER TABLE hourly_agg ADD CHECK (hour_of_day BETWEEN 0 AND 23), ADD CHECK (side IN ('L','R')), ADD CHECK (step_count>=valid_count AND valid_count>=0 AND stride_total_ms>=0);
ALTER TABLE change_notices ADD CHECK (side IN ('L','R','B')), ADD CHECK (usual_sd>=0 AND threshold_value>=0), ADD CHECK (usual_day_count BETWEEN 0 AND 3), ADD CHECK (usual_to>=usual_from);
ALTER TABLE outings ADD CHECK (heading_home_at>=started_at AND arrived_at>=started_at), ADD CHECK (arrived_at>=heading_home_at), ADD CHECK (suggestion_response IN ('approved','later','opt_out')), ADD CHECK ((suggestion_response IS NULL)=(responded_at IS NULL)), ADD CHECK (responded_at IS NULL OR (suggestion_shown_at IS NOT NULL AND responded_at>=suggestion_shown_at));
ALTER TABLE game_results ADD CHECK (game IN ('drum','fishing','bike')), ADD CHECK (input_mode IN ('pressure','imu')), ADD CHECK (NOT(game='fishing' AND input_mode='imu')), ADD CHECK (success_count>=0 AND attempt_count>=success_count);
CREATE UNIQUE INDEX uq_baseline_active ON baselines(participant_id) WHERE is_active;
CREATE UNIQUE INDEX uq_notice_session_metric ON change_notices(session_id,metric,side) WHERE session_id IS NOT NULL;
CREATE INDEX idx_steps_session_time ON steps(session_id,contact_at);
CREATE INDEX idx_sessions_participant_time ON sessions(participant_id,started_at);
CREATE INDEX idx_hourly_date ON hourly_agg(local_date,session_id);
CREATE INDEX idx_participants_expiry ON participants(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX idx_events_owner_time ON events(participant_id,occurred_at);
CREATE INDEX idx_games_owner_time ON game_results(participant_id,ended_at);
CREATE INDEX idx_notices_owner_time ON change_notices(participant_id,shown_at);
CREATE INDEX idx_outings_owner_time ON outings(participant_id,started_at);
CREATE INDEX idx_calibrations_owner ON calibrations(participant_id);
CREATE INDEX idx_baselines_owner ON baselines(participant_id);

-- 2. 만료된 참여자의 추가 저장을 차단. API는 조회·인증도 별도로 검증해야 한다.
CREATE FUNCTION assert_active_participant(p_id bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM participants WHERE participant_id=p_id AND (expires_at IS NULL OR expires_at>clock_timestamp()) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Participant unavailable or expired'; END IF;
END $$;
CREATE FUNCTION guard_participant_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_active_participant(NEW.participant_id); RETURN NEW; END $$;
CREATE FUNCTION guard_child_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_id bigint;
BEGIN
 IF TG_TABLE_NAME IN ('calibration_channels','calibration_checks') THEN
  SELECT participant_id INTO owner_id FROM calibrations WHERE calibration_id=NEW.calibration_id;
 ELSIF TG_TABLE_NAME IN ('baseline_channels','baseline_metrics') THEN
  SELECT participant_id INTO owner_id FROM baselines WHERE baseline_id=NEW.baseline_id;
 ELSE
  SELECT participant_id INTO owner_id FROM sessions WHERE session_id=NEW.session_id;
 END IF;
 PERFORM assert_active_participant(owner_id); RETURN NEW;
END $$;
CREATE TRIGGER guard_owner_share_settings BEFORE INSERT OR UPDATE ON share_settings FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_calibrations BEFORE INSERT OR UPDATE ON calibrations FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_baselines BEFORE INSERT OR UPDATE ON baselines FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_sessions BEFORE INSERT OR UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_events BEFORE INSERT OR UPDATE ON events FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_hourly_agg BEFORE INSERT OR UPDATE ON hourly_agg FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_session_devices BEFORE INSERT OR UPDATE ON session_devices FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_change_notices BEFORE INSERT OR UPDATE ON change_notices FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_outings BEFORE INSERT OR UPDATE ON outings FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_game_results BEFORE INSERT OR UPDATE ON game_results FOR EACH ROW EXECUTE FUNCTION guard_participant_row();
CREATE TRIGGER guard_owner_calibration_channels BEFORE INSERT OR UPDATE ON calibration_channels FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_calibration_checks BEFORE INSERT OR UPDATE ON calibration_checks FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_baseline_channels BEFORE INSERT OR UPDATE ON baseline_channels FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_baseline_metrics BEFORE INSERT OR UPDATE ON baseline_metrics FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_sync_batches BEFORE INSERT OR UPDATE ON sync_batches FOR EACH ROW EXECUTE FUNCTION guard_child_row();
CREATE TRIGGER guard_owner_steps BEFORE INSERT OR UPDATE ON steps FOR EACH ROW EXECUTE FUNCTION guard_child_row();

-- 측정 세션은 생성 후 의미(출처·보정·측정 목적)를 변경하지 않는다.
CREATE FUNCTION guard_session_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-'ended_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at') THEN
  RAISE EXCEPTION 'Open a new logical session when measurement configuration changes';
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER immutable_session BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION guard_session_identity();
CREATE FUNCTION validate_step() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ss sessions%ROWTYPE;
BEGIN
 SELECT * INTO STRICT ss FROM sessions WHERE session_id=NEW.session_id;
 IF ss.measurement_context NOT IN ('daily_walk','baseline') THEN RAISE EXCEPTION 'Not a walking session'; END IF;
 IF NEW.contact_at<ss.started_at OR (ss.ended_at IS NOT NULL AND NEW.contact_at>ss.ended_at) THEN RAISE EXCEPTION 'Step outside session'; END IF;
 IF ss.device_type='clip' AND (NEW.peak_h_us IS NOT NULL OR NEW.peak_m1_us IS NOT NULL OR NEW.peak_m5_us IS NOT NULL OR NEW.contact_h_sum_us IS NOT NULL OR NEW.contact_m1_sum_us IS NOT NULL OR NEW.contact_m5_sum_us IS NOT NULL OR NEW.strike_type IS NOT NULL) THEN RAISE EXCEPTION 'Pressure metrics unavailable for clip'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_step_insert BEFORE INSERT ON steps FOR EACH ROW EXECUTE FUNCTION validate_step();
CREATE FUNCTION reject_step_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Steps are append-only; use controlled rebuild for corrections'; END $$;
CREATE TRIGGER immutable_steps BEFORE UPDATE ON steps FOR EACH ROW EXECUTE FUNCTION reject_step_update();

-- 3. 시간별 캐시: 실제로 삽입된 걸음만 누적한다.
-- 참가자 전체 삭제 또는 세션 삭제 시 FK가 해당 캐시를 삭제한다.
-- 개별 걸음 삭제는 지원하지 않는다(관리 작업은 세션 전체를 삭제하고 다시 입력).
CREATE FUNCTION guard_step_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM sessions WHERE session_id=OLD.session_id) THEN
  RAISE EXCEPTION 'Delete the session, not individual steps';
 END IF; RETURN OLD;
END $$;
CREATE TRIGGER steps_no_individual_delete BEFORE DELETE ON steps FOR EACH ROW EXECUTE FUNCTION guard_step_delete();
CREATE FUNCTION accumulate_hourly() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ss sessions%ROWTYPE; local_ts timestamp; inner_v double precision; fore_v double precision; cadence_v double precision;
BEGIN
 SELECT * INTO STRICT ss FROM sessions WHERE session_id=NEW.session_id;
 IF ss.measurement_context<>'daily_walk' THEN RETURN NEW; END IF;
 local_ts := NEW.contact_at AT TIME ZONE 'Asia/Seoul';
 inner_v := NEW.contact_m1_sum_us/nullif(NEW.contact_m1_sum_us+NEW.contact_m5_sum_us,0);
 fore_v := (NEW.contact_m1_sum_us+NEW.contact_m5_sum_us)/nullif(NEW.contact_h_sum_us+NEW.contact_m1_sum_us+NEW.contact_m5_sum_us,0);
 cadence_v := 120000.0/nullif(NEW.stride_ms,0);
 INSERT INTO hourly_agg (session_id,local_date,hour_of_day,side,
  step_count, valid_count, stride_total_ms, stance_n, stance_sum_ms, stance_sumsq_ms2, swing_n, swing_sum_ms, swing_sumsq_ms2, stride_n, stride_sumsq_ms2, inner_n, inner_sum, inner_sumsq, load_sum_us, load_n, heel_count, forefoot_count, unclear_count, fore_n, fore_sum, fore_sumsq, cadence_n, cadence_sum_spm, cadence_sumsq_spm2)
 VALUES (ss.session_id,local_ts::date,extract(hour from local_ts)::smallint,NEW.side,
  1,
  CASE WHEN NEW.is_valid THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid THEN coalesce(NEW.stride_ms,0) ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.stance_ms IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.stance_ms IS NOT NULL THEN NEW.stance_ms::double precision ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.stance_ms IS NOT NULL THEN (NEW.stance_ms::double precision)^2 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.swing_ms IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.swing_ms IS NOT NULL THEN NEW.swing_ms::double precision ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.swing_ms IS NOT NULL THEN (NEW.swing_ms::double precision)^2 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.stride_ms IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.stride_ms IS NOT NULL THEN (NEW.stride_ms::double precision)^2 ELSE 0 END,
  CASE WHEN NEW.is_valid AND inner_v IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND inner_v IS NOT NULL THEN inner_v::double precision ELSE 0 END,
  CASE WHEN NEW.is_valid AND inner_v IS NOT NULL THEN (inner_v::double precision)^2 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.peak_h_us IS NOT NULL AND NEW.peak_m1_us IS NOT NULL AND NEW.peak_m5_us IS NOT NULL THEN NEW.peak_h_us::double precision+NEW.peak_m1_us+NEW.peak_m5_us ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.peak_h_us IS NOT NULL AND NEW.peak_m1_us IS NOT NULL AND NEW.peak_m5_us IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.strike_type='heel' THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.strike_type='forefoot' THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND NEW.strike_type='unclear' THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid AND fore_v IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid THEN coalesce(fore_v,0) ELSE 0 END,
  CASE WHEN NEW.is_valid THEN coalesce(fore_v^2,0) ELSE 0 END,
  CASE WHEN NEW.is_valid AND cadence_v IS NOT NULL THEN 1 ELSE 0 END,
  CASE WHEN NEW.is_valid THEN coalesce(cadence_v,0) ELSE 0 END,
  CASE WHEN NEW.is_valid THEN coalesce(cadence_v^2,0) ELSE 0 END)
 ON CONFLICT(session_id,local_date,hour_of_day,side) DO UPDATE SET
  step_count=hourly_agg.step_count+EXCLUDED.step_count,
  valid_count=hourly_agg.valid_count+EXCLUDED.valid_count,
  stride_total_ms=hourly_agg.stride_total_ms+EXCLUDED.stride_total_ms,
  stance_n=hourly_agg.stance_n+EXCLUDED.stance_n,
  stance_sum_ms=hourly_agg.stance_sum_ms+EXCLUDED.stance_sum_ms,
  stance_sumsq_ms2=hourly_agg.stance_sumsq_ms2+EXCLUDED.stance_sumsq_ms2,
  swing_n=hourly_agg.swing_n+EXCLUDED.swing_n,
  swing_sum_ms=hourly_agg.swing_sum_ms+EXCLUDED.swing_sum_ms,
  swing_sumsq_ms2=hourly_agg.swing_sumsq_ms2+EXCLUDED.swing_sumsq_ms2,
  stride_n=hourly_agg.stride_n+EXCLUDED.stride_n,
  stride_sumsq_ms2=hourly_agg.stride_sumsq_ms2+EXCLUDED.stride_sumsq_ms2,
  inner_n=hourly_agg.inner_n+EXCLUDED.inner_n,
  inner_sum=hourly_agg.inner_sum+EXCLUDED.inner_sum,
  inner_sumsq=hourly_agg.inner_sumsq+EXCLUDED.inner_sumsq,
  load_sum_us=hourly_agg.load_sum_us+EXCLUDED.load_sum_us,
  load_n=hourly_agg.load_n+EXCLUDED.load_n,
  heel_count=hourly_agg.heel_count+EXCLUDED.heel_count,
  forefoot_count=hourly_agg.forefoot_count+EXCLUDED.forefoot_count,
  unclear_count=hourly_agg.unclear_count+EXCLUDED.unclear_count,
  fore_n=hourly_agg.fore_n+EXCLUDED.fore_n,
  fore_sum=hourly_agg.fore_sum+EXCLUDED.fore_sum,
  fore_sumsq=hourly_agg.fore_sumsq+EXCLUDED.fore_sumsq,
  cadence_n=hourly_agg.cadence_n+EXCLUDED.cadence_n,
  cadence_sum_spm=hourly_agg.cadence_sum_spm+EXCLUDED.cadence_sum_spm,
  cadence_sumsq_spm2=hourly_agg.cadence_sumsq_spm2+EXCLUDED.cadence_sumsq_spm2;
 RETURN NEW;
END $$;
CREATE TRIGGER step_to_hourly AFTER INSERT ON steps FOR EACH ROW EXECUTE FUNCTION accumulate_hourly();

-- 4. 일별 집계: 원문의 이름과 컬럼을 유지하고 label 대신 source를 사용.
CREATE VIEW daily_agg WITH (security_invoker=true) AS
SELECT s.participant_id,s.source,h.local_date,h.side,
 SUM(h.step_count) AS step_count,
 SUM(h.valid_count) AS valid_count,
 SUM(h.stride_total_ms) AS stride_total_ms,
 SUM(h.stance_n) AS stance_n,
 SUM(h.stance_sum_ms) AS stance_sum_ms,
 SUM(h.stance_sumsq_ms2) AS stance_sumsq_ms2,
 SUM(h.swing_n) AS swing_n,
 SUM(h.swing_sum_ms) AS swing_sum_ms,
 SUM(h.swing_sumsq_ms2) AS swing_sumsq_ms2,
 SUM(h.stride_n) AS stride_n,
 SUM(h.stride_total_ms)::double precision AS stride_sum_ms,
 SUM(h.stride_sumsq_ms2) AS stride_sumsq_ms2,
 SUM(h.inner_n) AS inner_n,
 SUM(h.inner_sum) AS inner_sum,
 SUM(h.inner_sumsq) AS inner_sumsq,
 SUM(h.load_sum_us) AS load_sum_us,
 SUM(h.load_n) AS load_n,
 SUM(h.heel_count) AS heel_count,
 SUM(h.forefoot_count) AS forefoot_count,
 SUM(h.unclear_count) AS unclear_count,
 SUM(h.fore_n) AS fore_n,
 SUM(h.fore_sum) AS fore_sum,
 SUM(h.fore_sumsq) AS fore_sumsq,
 SUM(h.cadence_n) AS cadence_n,
 SUM(h.cadence_sum_spm) AS cadence_sum_spm,
 SUM(h.cadence_sumsq_spm2) AS cadence_sumsq_spm2
FROM hourly_agg h JOIN sessions s USING(session_id) JOIN participants p ON p.participant_id=s.participant_id
WHERE p.expires_at IS NULL OR p.expires_at>now()
GROUP BY s.participant_id,s.source,h.local_date,h.side;

CREATE FUNCTION moment_sd(n numeric,s double precision,q double precision) RETURNS double precision
LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN n>=2 THEN sqrt(greatest(0::double precision,(q-s*s/n::double precision)/(n-1)::double precision)) END $$;

-- 일별 지표: 좌우 차이의 부호(L-R)는 유지, 변화 판정은 절댓값의 증가를 사용.
-- stride_ms는 동일 발의 연속 접지 간격. 리듬 CV는 stride의 CV(기존 정의).
CREATE VIEW hourly_walk_time WITH (security_invoker=true) AS
SELECT s.participant_id,s.source,h.session_id,h.local_date,h.hour_of_day,
 sum(h.stride_total_ms)::double precision/nullif(count(*) FILTER (WHERE h.stride_n>0),0) AS estimated_walk_ms
FROM hourly_agg h JOIN sessions s USING(session_id) JOIN participants p ON p.participant_id=s.participant_id
WHERE p.expires_at IS NULL OR p.expires_at>now()
GROUP BY s.participant_id,s.source,h.session_id,h.local_date,h.hour_of_day;
CREATE VIEW daily_metrics WITH (security_invoker=true) AS
WITH d AS (
 SELECT participant_id,source,local_date,
  coalesce(sum(valid_count) FILTER(WHERE side='L'),0) AS steps_left,
  coalesce(sum(valid_count) FILTER(WHERE side='R'),0) AS steps_right,
  sum(stance_n) FILTER(WHERE side='L') AS stance_l_n,
  sum(stance_n) FILTER(WHERE side='R') AS stance_r_n,
  sum(stance_sum_ms) FILTER(WHERE side='L')/nullif(sum(stance_n) FILTER(WHERE side='L'),0) AS stance_l_ms,
  sum(stance_sum_ms) FILTER(WHERE side='R')/nullif(sum(stance_n) FILTER(WHERE side='R'),0) AS stance_r_ms,
  sum(stride_n) AS stride_n,sum(stride_sum_ms) AS stride_sum_ms,sum(stride_sumsq_ms2) AS stride_sumsq_ms2,
  sum(cadence_n) AS cadence_n,sum(cadence_sum_spm) AS cadence_sum_spm,
  sum(heel_count) AS heel_n,sum(heel_count+forefoot_count+unclear_count) AS strike_n,
  sum(stride_total_ms) AS walk_ms_both
 FROM daily_agg GROUP BY participant_id,source,local_date
)
SELECT d.*,
 100*(stance_l_ms-stance_r_ms)/nullif((stance_l_ms+stance_r_ms)/2,0) AS stance_asym_pct,
 100*moment_sd(stride_n,stride_sum_ms,stride_sumsq_ms2)/nullif(stride_sum_ms/nullif(stride_n,0),0) AS cycle_cv,
 cadence_sum_spm/nullif(cadence_n,0) AS cadence,
 100.0*heel_n/nullif(strike_n,0) AS heel_strike_pct,
 (SELECT sum(w.estimated_walk_ms) FROM hourly_walk_time w WHERE w.participant_id=d.participant_id AND w.source=d.source AND w.local_date=d.local_date) AS estimated_walk_ms
FROM d;

-- 날짜 단위 SD는 좌우 차이·리듬에만 적용. 지지·cadence는 걸음, 착지 비율은 20걸음 블록.
-- 3일 모두 충족하고 지표가 3일 모두 유효할 때만 확정 평소 SD를 제공.
CREATE FUNCTION usual_3days(p_participant bigint,p_today date,p_source text DEFAULT 'measured')
RETURNS TABLE(metric text,side char(1),mean_value double precision,sd_value double precision,day_count integer,trend text,observation_unit text)
LANGUAGE sql STABLE SECURITY INVOKER AS $$
 WITH eligible AS (
  SELECT d.* FROM daily_metrics d JOIN participants p ON p.participant_id=d.participant_id
  WHERE d.participant_id=p_participant AND d.source=p_source AND p.participant_type<>'visitor'
   AND d.local_date BETWEEN p_today-3 AND p_today-1 AND d.steps_left>=40 AND d.steps_right>=40
 ), m AS (
  SELECT d.local_date,x.metric,x.side,x.v FROM eligible d CROSS JOIN LATERAL (VALUES
   ('stance_asym_pct','B'::char(1),CASE WHEN d.stance_l_n>=40 AND d.stance_r_n>=40 THEN abs(d.stance_asym_pct) END),
   ('cycle_cv','B'::char(1),CASE WHEN d.stride_n>=80 THEN d.cycle_cv END),
   ('cadence','B'::char(1),CASE WHEN d.stride_n>=80 THEN d.cadence END),
   ('stance_ms','L'::char(1),CASE WHEN d.stance_l_n>=40 THEN d.stance_l_ms END),
   ('stance_ms','R'::char(1),CASE WHEN d.stance_r_n>=40 THEN d.stance_r_ms END),
   ('heel_strike_pct','B'::char(1),CASE WHEN d.strike_n>=80 THEN d.heel_strike_pct::double precision END)
  ) AS x(metric,side,v)
 ), days AS (
  SELECT m.metric,m.side,avg(v) AS day_mean,stddev_samp(v) AS day_sd,count(v)::integer AS n,
   array_agg(v ORDER BY local_date) FILTER (WHERE v IS NOT NULL) AS vals FROM m GROUP BY m.metric,m.side
 ), moments AS (
  SELECT 'stance_ms'::text AS metric,a.side,sum(a.stance_n) AS n,sum(a.stance_sum_ms) AS s,sum(a.stance_sumsq_ms2) AS q
  FROM daily_agg a JOIN eligible e USING(participant_id,source,local_date) JOIN m ON m.local_date=a.local_date AND m.metric='stance_ms' AND m.side=a.side AND m.v IS NOT NULL GROUP BY a.side
  UNION ALL
  SELECT 'cadence','B'::char(1),sum(a.cadence_n),sum(a.cadence_sum_spm),sum(a.cadence_sumsq_spm2)
  FROM daily_agg a JOIN eligible e USING(participant_id,source,local_date) JOIN m ON m.local_date=a.local_date AND m.metric='cadence' AND m.v IS NOT NULL
 ), heel_steps AS (
  SELECT st.session_id,e.local_date,st.strike_type, (row_number() OVER(PARTITION BY st.session_id,e.local_date ORDER BY st.contact_at,st.step_id)-1)/20 AS blk
  FROM steps st JOIN sessions ss USING(session_id) JOIN eligible e ON e.participant_id=ss.participant_id AND e.source=ss.source AND e.local_date=(st.contact_at AT TIME ZONE 'Asia/Seoul')::date
  JOIN m ON m.local_date=e.local_date AND m.metric='heel_strike_pct' AND m.v IS NOT NULL
  WHERE ss.measurement_context='daily_walk' AND st.is_valid AND st.strike_type IS NOT NULL
 ), heel_blocks AS (
  SELECT 100.0*count(*) FILTER(WHERE strike_type='heel')/count(*) AS pct FROM heel_steps GROUP BY session_id,local_date,blk HAVING count(*)=20
 ), heel AS (SELECT (SELECT 100.0*count(*) FILTER(WHERE strike_type='heel')/nullif(count(*),0) FROM heel_steps)::double precision AS avg_pct,stddev_samp(pct)::double precision AS sd_pct FROM heel_blocks)
 SELECT d.metric,d.side,
  CASE WHEN d.metric IN ('stance_asym_pct','cycle_cv') THEN d.day_mean WHEN d.metric='heel_strike_pct' THEN h.avg_pct ELSE mo.s/nullif(mo.n,0) END,
  CASE WHEN d.n<>3 THEN NULL WHEN d.metric IN ('stance_asym_pct','cycle_cv') THEN d.day_sd WHEN d.metric='heel_strike_pct' THEN h.sd_pct ELSE moment_sd(mo.n,mo.s,mo.q) END,
  d.n,CASE WHEN d.n<>3 THEN 'insufficient' WHEN d.vals[1]<d.vals[2] AND d.vals[2]<d.vals[3] THEN 'increasing' WHEN d.vals[1]>d.vals[2] AND d.vals[2]>d.vals[3] THEN 'decreasing' ELSE 'not_monotonic' END,
  CASE WHEN d.metric IN ('stance_asym_pct','cycle_cv') THEN 'day' WHEN d.metric='heel_strike_pct' THEN 'block' ELSE 'step' END
 FROM days d LEFT JOIN moments mo ON mo.metric=d.metric AND mo.side=d.side CROSS JOIN heel h;
$$;

-- 내 걸음: 단일 세션 기준 통계. 날짜 SD와 혼용하지 않는다.
CREATE VIEW baseline_metric_values WITH (security_invoker=true) AS
SELECT b.participant_id,b.baseline_id,b.is_active,m.metric,m.side,m.observation_unit,m.n,
 m.sum_value/nullif(m.n,0) AS mean_value,
 moment_sd(m.n,m.sum_value,m.sumsq_value) AS sd_value
FROM baseline_metrics m JOIN baselines b USING(baseline_id)
JOIN participants p ON p.participant_id=b.participant_id
WHERE p.expires_at IS NULL OR p.expires_at>now();

-- 압력 점수: 해당 세션의 0점과 1점으로 개별 걸음의 봉우리 정규화.
-- 잘못된 기준 또는 누락 시 NULL (0점으로 치환하지 않음).
CREATE VIEW step_pressure_scores WITH (security_invoker=true) AS
SELECT st.step_id,st.session_id,ss.participant_id,ss.source,st.contact_at,st.side,v.channel,
 CASE WHEN v.g IS NOT NULL AND bc.g_max_us>cc.g_zero_us THEN
  greatest(0.0,least(1.0,(v.g-cc.g_zero_us)/(bc.g_max_us-cc.g_zero_us))) END AS score
FROM steps st JOIN sessions ss USING(session_id) JOIN participants p USING(participant_id)
CROSS JOIN LATERAL (VALUES ('H',st.peak_h_us),('M1',st.peak_m1_us),('M5',st.peak_m5_us)) v(channel,g)
LEFT JOIN calibration_channels cc ON cc.calibration_id=ss.calibration_id AND cc.side=st.side AND cc.channel=v.channel
LEFT JOIN baseline_channels bc ON bc.baseline_id=ss.baseline_id AND bc.side=st.side AND bc.channel=v.channel
WHERE st.is_valid AND ss.measurement_context='daily_walk' AND ss.device_type='insole'
 AND (p.expires_at IS NULL OR p.expires_at>now());

-- 5. 보관 기간: 호출 시 만료된 행만 삭제. 자동 스케줄은 운영자가 별도로 등록.
CREATE FUNCTION purge_expired_participants() RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE deleted_count bigint;
BEGIN DELETE FROM participants WHERE expires_at<=clock_timestamp(); GET DIAGNOSTICS deleted_count=ROW_COUNT; RETURN deleted_count; END $$;

-- 6. RLS 및 Data API 직접 접근 차단. FastAPI 전용 접속 역할을 별도 구성한다.
ALTER TABLE participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON participants FROM PUBLIC, anon, authenticated;
ALTER TABLE share_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON share_settings FROM PUBLIC, anon, authenticated;
ALTER TABLE calibrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calibrations FROM PUBLIC, anon, authenticated;
ALTER TABLE calibration_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calibration_channels FROM PUBLIC, anon, authenticated;
ALTER TABLE calibration_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON calibration_checks FROM PUBLIC, anon, authenticated;
ALTER TABLE baselines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON baselines FROM PUBLIC, anon, authenticated;
ALTER TABLE baseline_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON baseline_channels FROM PUBLIC, anon, authenticated;
ALTER TABLE baseline_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON baseline_metrics FROM PUBLIC, anon, authenticated;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sessions FROM PUBLIC, anon, authenticated;
ALTER TABLE steps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON steps FROM PUBLIC, anon, authenticated;
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON events FROM PUBLIC, anon, authenticated;
ALTER TABLE sync_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_batches FROM PUBLIC, anon, authenticated;
ALTER TABLE hourly_agg ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hourly_agg FROM PUBLIC, anon, authenticated;
ALTER TABLE change_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON change_notices FROM PUBLIC, anon, authenticated;
ALTER TABLE outings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON outings FROM PUBLIC, anon, authenticated;
ALTER TABLE game_results ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON game_results FROM PUBLIC, anon, authenticated;
REVOKE ALL ON daily_agg FROM PUBLIC, anon, authenticated;
REVOKE ALL ON daily_metrics FROM PUBLIC, anon, authenticated;
REVOKE ALL ON baseline_metric_values FROM PUBLIC, anon, authenticated;
REVOKE ALL ON step_pressure_scores FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION assert_active_participant(bigint) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION guard_participant_row() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION guard_child_row() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION guard_session_identity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION validate_step() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION reject_step_update() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION guard_step_delete() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION accumulate_hourly() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION moment_sd(numeric,double precision,double precision) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION usual_3days(bigint,date,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION purge_expired_participants() FROM PUBLIC, anon, authenticated;
-- FastAPI가 DB 소유자로 접속하면 RLS 우회 가능. API 인증·인가·만료 확인 필수.
-- 운영에서 최소 권한 역할을 별도로 부여하고 필요 시 정책을 작성한다.
-- 보관 정책·출처는 등록 후 변경하지 않는다. 가명 ID와 토큰의 매핑은 API 인증 영역에서 관리.
CREATE FUNCTION guard_participant_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Participant registration is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_participant BEFORE UPDATE ON participants FOR EACH ROW EXECUTE FUNCTION guard_participant_identity();

-- 기준값 생성용 세션 및 보정 자세를 검증한다.
CREATE FUNCTION validate_baseline_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM calibrations c WHERE c.calibration_id=NEW.calibration_id AND c.participant_id=NEW.participant_id AND c.posture='standing') THEN
  RAISE EXCEPTION 'Standing calibration required'; END IF;
 IF NEW.session_id IS NULL OR NOT EXISTS(SELECT 1 FROM sessions s WHERE s.session_id=NEW.session_id AND s.participant_id=NEW.participant_id AND s.measurement_context='baseline' AND s.calibration_id=NEW.calibration_id AND s.device_type='insole') THEN
  RAISE EXCEPTION 'Baseline must refer to its own baseline session'; END IF;
 IF NEW.steps_left<>(SELECT count(*) FROM steps WHERE session_id=NEW.session_id AND side='L' AND is_valid) OR NEW.steps_right<>(SELECT count(*) FROM steps WHERE session_id=NEW.session_id AND side='R' AND is_valid) THEN RAISE EXCEPTION 'Baseline counts mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_baseline BEFORE INSERT OR UPDATE ON baselines FOR EACH ROW EXECUTE FUNCTION validate_baseline_origin();
CREATE FUNCTION validate_game_result() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM sessions s WHERE s.session_id=NEW.session_id AND s.participant_id=NEW.participant_id AND s.measurement_context='game' AND ((s.device_type='insole' AND NEW.input_mode='pressure') OR (s.device_type='clip' AND NEW.input_mode='imu'))) THEN RAISE EXCEPTION 'Game context or input mode mismatch'; END IF;
 IF NEW.input_mode='pressure' AND NEW.calibration_id IS NULL THEN RAISE EXCEPTION 'Pressure game calibration required'; END IF;
 IF NEW.calibration_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM calibrations c WHERE c.calibration_id=NEW.calibration_id AND c.participant_id=NEW.participant_id AND c.posture='seated') THEN RAISE EXCEPTION 'Seated calibration required for game calibration reference'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_game BEFORE INSERT OR UPDATE ON game_results FOR EACH ROW EXECUTE FUNCTION validate_game_result();
REVOKE EXECUTE ON FUNCTION guard_participant_identity(),validate_baseline_origin(),validate_game_result() FROM PUBLIC,anon,authenticated;

-- Additional v5.2 checks and read models.
ALTER TABLE session_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON session_devices FROM PUBLIC,anon,authenticated;
REVOKE ALL ON hourly_walk_time FROM PUBLIC,anon,authenticated;
ALTER TABLE steps ADD CHECK (contact_h_sum_us>=0 AND contact_m1_sum_us>=0 AND contact_m5_sum_us>=0),
 ADD CHECK ((contact_h_sum_us IS NULL AND contact_m1_sum_us IS NULL AND contact_m5_sum_us IS NULL) OR (contact_h_sum_us IS NOT NULL AND contact_m1_sum_us IS NOT NULL AND contact_m5_sum_us IS NOT NULL));
ALTER TABLE change_notices ADD CHECK (metric IN ('stance_asym_pct','cycle_cv','cadence','stance_ms','heel_strike_pct'));
CREATE FUNCTION validate_session_device() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'Open new session for device configuration changes'; END IF;
 IF EXISTS (SELECT 1 FROM sessions s WHERE s.session_id=NEW.session_id AND s.device_type='clip') AND (NEW.r_h_ohm IS NOT NULL OR NEW.r_m1_ohm IS NOT NULL OR NEW.r_m5_ohm IS NOT NULL) THEN RAISE EXCEPTION 'Clip has no pressure resistors'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_session_device BEFORE INSERT OR UPDATE ON session_devices FOR EACH ROW EXECUTE FUNCTION validate_session_device();
CREATE VIEW step_experiment_metrics WITH (security_invoker=true) AS
SELECT st.step_id,ss.participant_id,ss.source,st.contact_at,st.side,
 st.contact_m1_sum_us/nullif(st.contact_m1_sum_us+st.contact_m5_sum_us,0) AS inner_ratio,
 (st.contact_m1_sum_us+st.contact_m5_sum_us)/nullif(st.contact_h_sum_us+st.contact_m1_sum_us+st.contact_m5_sum_us,0) AS fore_ratio
FROM steps st JOIN sessions ss USING(session_id) JOIN participants p USING(participant_id)
WHERE st.is_valid AND ss.device_type='insole' AND (p.expires_at IS NULL OR p.expires_at>now());
REVOKE ALL ON step_experiment_metrics FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION validate_session_device() FROM PUBLIC,anon,authenticated;
-- Events and notices: change_notices is the canonical snapshot; change_notice events reference notice_id by API contract, do not duplicate numeric payload.
CREATE FUNCTION check_baseline_complete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM baselines WHERE baseline_id=NEW.baseline_id) THEN RETURN NULL; END IF;
 IF (SELECT count(*) FROM baseline_channels WHERE baseline_id=NEW.baseline_id)<>6 OR EXISTS(
  SELECT 1 FROM baseline_channels bc LEFT JOIN calibration_channels cc ON cc.calibration_id=NEW.calibration_id AND cc.side=bc.side AND cc.channel=bc.channel
  WHERE bc.baseline_id=NEW.baseline_id AND (cc.g_zero_us IS NULL OR bc.g_max_us<=cc.g_zero_us)
 ) THEN RAISE EXCEPTION 'Baseline requires six valid channel pairs'; END IF;
 IF NOT EXISTS (SELECT 1 FROM baseline_metrics WHERE baseline_id=NEW.baseline_id AND n>0) THEN RAISE EXCEPTION 'Baseline metrics missing'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER baseline_complete AFTER INSERT ON baselines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_baseline_complete();
REVOKE EXECUTE ON FUNCTION check_baseline_complete() FROM PUBLIC,anon,authenticated;
-- Restrict visitor notices/sharing; read authorization still required in FastAPI.
CREATE FUNCTION reject_visitor_analytics() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM participants WHERE participant_id=NEW.participant_id AND participant_type='visitor') THEN RAISE EXCEPTION 'Visitor analytics unavailable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER visitor_no_notices BEFORE INSERT OR UPDATE ON change_notices FOR EACH ROW EXECUTE FUNCTION reject_visitor_analytics();
CREATE TRIGGER visitor_no_sharing BEFORE INSERT OR UPDATE ON share_settings FOR EACH ROW EXECUTE FUNCTION reject_visitor_analytics();
REVOKE EXECUTE ON FUNCTION reject_visitor_analytics() FROM PUBLIC,anon,authenticated;
COMMIT;
