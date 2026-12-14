-- Only for a verified empty v5.3 deployment. Never erase active grants or replay evidence.
BEGIN;
LOCK TABLE allways_private.approved_operators, allways_private.participant_access,
    allways_private.visitor_admissions IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
    IF EXISTS (SELECT FROM allways_private.approved_operators)
        OR EXISTS (SELECT FROM allways_private.participant_access)
        OR EXISTS (SELECT FROM allways_private.visitor_admissions)
    THEN RAISE EXCEPTION 'v5.3 authorization data exists; rollback refused'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.purge_expired_participants()
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE deleted_count bigint;
BEGIN
    DELETE FROM participants WHERE expires_at<=clock_timestamp();
    GET DIAGNOSTICS deleted_count=ROW_COUNT;
    RETURN deleted_count;
END $$;
DROP TABLE allways_private.visitor_admissions, allways_private.participant_access, allways_private.approved_operators;
DROP SCHEMA allways_private;
COMMIT;
