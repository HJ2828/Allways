-- ALLWays OP2 (2026-12-15): insole_v53_runtime_role.sql 중 서버가 실제로 부르는 DB 함수만 따로 적용한다.
-- 역할 생성(CREATE ROLE), allways_* 역할 대상 GRANT·정책, PUBLIC·anon·authenticated 권한 변경,
-- DB 수준 TEMP 권한 변경은 하지 않는다. 함수 정의는 원본과 같다 (SECURITY DEFINER, search_path = pg_catalog).
-- 이 함수가 없으면 로그인한 사용자의 모든 API가 503 session_store_unavailable이 된다
-- (backend/app/participant_access.py get_live_principal, backend/app/record_deletion.py).
-- 적용 순서: v5.3 → v5.4 → v5.5 다음. 마이그레이션 소유자(postgres)가 실행한다.
BEGIN;

-- One bounded check. The migration owner owns this function; the API login
-- cannot replace it, list Auth rows, read other columns, or lock the table.
CREATE FUNCTION allways_private.session_is_active(p_session uuid, p_subject uuid)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT EXISTS (
      SELECT 1 FROM auth.sessions s
       WHERE s.id=p_session AND s.user_id=p_subject
         AND (s.not_after IS NULL OR s.not_after > pg_catalog.clock_timestamp())
    )
$$;
REVOKE ALL ON FUNCTION allways_private.session_is_active(uuid,uuid) FROM PUBLIC, anon, authenticated;
-- 원본의 "GRANT EXECUTE ... TO allways_api" 줄은 뺀다 (allways_api 역할이 없다).

COMMIT;
