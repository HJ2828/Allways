-- ALLWays v5.4 (2026-12-14) · FR-AD-801 내 기록 지우기 (승인 항목 10)
-- 로컬 PostgreSQL에서 검증한 뒤, 원격 Supabase 적용은 별도 승인 후 마이그레이션 소유자가 실행한다.
-- 테이블·컬럼 변경 없음. 함수 1개와 EXECUTE 권한 1개만 추가한다.
-- 런타임 역할(allways_api)은 participants를 직접 DELETE할 수 없다. 이 함수만이 자기 접근 권한이
-- 있는 참가자 1명을 지운다. search_path에 public을 둔 이유: v5.2 연쇄 삭제 트리거(guard_step_delete 등)가
-- 스키마 이름 없이 sessions를 참조한다. 런타임 역할은 public에 객체를 만들 수 없고 pg_temp는 맨 뒤다.
-- 확인(재인증·대면 확인·일회용 확인 값)은 FastAPI가 먼저 끝낸다.
BEGIN;
CREATE FUNCTION allways_private.delete_participant_records(p_participant bigint, p_subject uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE deleted bigint;
BEGIN
    DELETE FROM public.participants p
     WHERE p.participant_id = p_participant
       AND p.participant_type IN ('tester','visitor','fixture')
       AND EXISTS (
           SELECT 1 FROM allways_private.participant_access a
            WHERE a.participant_id = p.participant_id
              AND a.auth_user_id = p_subject
              AND a.revoked_at IS NULL);
    GET DIAGNOSTICS deleted = ROW_COUNT;
    -- visitor_admissions.participant_id는 FK ON DELETE SET NULL로 남아, 같은 익명 계정의 재등록을 막는다.
    RETURN deleted = 1;
END $$;
REVOKE ALL ON FUNCTION allways_private.delete_participant_records(bigint, uuid) FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF to_regrole('allways_api') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION allways_private.delete_participant_records(bigint, uuid) TO allways_api;
  END IF;
END $$;
COMMIT;
