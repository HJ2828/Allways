-- ALLWays KPI 읽기 전용 쿼리 (FR-AD-903, UC-28) · 승인 항목 6 (2026-12-14)
-- 공개 API 없음. 시연자(운영자)가 Supabase SQL Editor 또는 읽기 전용 접속으로 실행한다.
-- DDL 없음(뷰를 만들지 않는다). 모든 쿼리는 실측 참여자만 센다:
--   participants.source = 'measured' AND participant_type = 'tester'
-- 체험자(visitor), 데모(demo), 합성 테스트(simulated)는 제외한다.
-- 기준 근거: 기존 DB 설계 v3의 KPI 뷰(VW-04~06) 정의를 v5.2 테이블로 옮김.
--   KPI-01 하루 착용률  = 유효 걸음 100개 이상인 날 / 기록이 있는 날  (100은 v3 정의값, 팀 확인 대상)
--   KPI-11 활동 지속률  = 주간 유효 걸음 수 추이
--   KPI-08 제안 승인율  = 승인 응답 / 제안을 보여 준 외출
--   KPI-15 걸음 수 오차 = 세션별 저장 걸음 수 (직접 센 수와의 비교는 화면에서 입력)

-- 0) 표본 수와 참여자 구분 (FR-AD-903: 표본 수와 구분을 함께 표시)
SELECT participant_type, source, count(*) AS participants
FROM public.participants
GROUP BY participant_type, source
ORDER BY participant_type, source;

-- 1) KPI-01 하루 착용률
WITH daily AS (
  SELECT d.participant_id, d.local_date, d.steps_left + d.steps_right AS valid_steps
  FROM public.daily_metrics d
  JOIN public.participants p USING (participant_id)
  WHERE p.source = 'measured' AND p.participant_type = 'tester'
)
SELECT p.pseudonym,
       count(*)                                       AS recorded_days,
       count(*) FILTER (WHERE valid_steps >= 100)     AS worn_days,
       round(100.0 * count(*) FILTER (WHERE valid_steps >= 100) / nullif(count(*), 0), 1) AS wear_rate_pct
FROM daily JOIN public.participants p USING (participant_id)
GROUP BY p.pseudonym
ORDER BY p.pseudonym;

-- 2) KPI-11 주간 걸음 수 (월요일 시작 주, 한국 날짜)
SELECT p.pseudonym,
       date_trunc('week', d.local_date)::date AS week_start,
       sum(d.steps_left + d.steps_right)       AS valid_steps,
       count(*)                                AS walked_days
FROM public.daily_metrics d
JOIN public.participants p USING (participant_id)
WHERE p.source = 'measured' AND p.participant_type = 'tester'
GROUP BY p.pseudonym, date_trunc('week', d.local_date)
ORDER BY p.pseudonym, week_start;

-- 3) KPI-08 귀가 제안 승인율
SELECT p.pseudonym,
       count(*) FILTER (WHERE o.suggestion_shown_at IS NOT NULL)          AS shown,
       count(*) FILTER (WHERE o.suggestion_response = 'approved')         AS approved,
       count(*) FILTER (WHERE o.suggestion_response = 'later')            AS later,
       count(*) FILTER (WHERE o.suggestion_response = 'opt_out')          AS opt_out,
       round(100.0 * count(*) FILTER (WHERE o.suggestion_response = 'approved')
             / nullif(count(*) FILTER (WHERE o.suggestion_shown_at IS NOT NULL), 0), 1) AS approval_pct
FROM public.outings o
JOIN public.participants p USING (participant_id)
WHERE p.source = 'measured' AND p.participant_type = 'tester'
GROUP BY p.pseudonym
ORDER BY p.pseudonym;

-- 4) KPI-15 재료: 세션별 저장 걸음 수 (직접 센 걸음 수와 비교해 오차 계산)
SELECT p.pseudonym, s.client_session_id, s.started_at, s.ended_at,
       count(*) FILTER (WHERE st.side = 'L' AND st.is_valid) AS valid_left,
       count(*) FILTER (WHERE st.side = 'R' AND st.is_valid) AS valid_right,
       count(*) FILTER (WHERE st.is_valid)                    AS valid_total
FROM public.sessions s
JOIN public.participants p USING (participant_id)
LEFT JOIN public.steps st USING (session_id)
WHERE p.source = 'measured' AND p.participant_type = 'tester' AND s.measurement_context = 'daily_walk'
GROUP BY p.pseudonym, s.client_session_id, s.started_at, s.ended_at
ORDER BY s.started_at DESC;

-- 5) 참고: 변화 안내 수 (임시 평소/3일 평소 구분)
SELECT p.pseudonym, n.metric,
       count(*) FILTER (WHERE n.usual_day_count = 0) AS temporary_usual,
       count(*) FILTER (WHERE n.usual_day_count = 3) AS three_day_usual
FROM public.change_notices n
JOIN public.participants p USING (participant_id)
WHERE p.source = 'measured' AND p.participant_type = 'tester'
GROUP BY p.pseudonym, n.metric
ORDER BY p.pseudonym, n.metric;
