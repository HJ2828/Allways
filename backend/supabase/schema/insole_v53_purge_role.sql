-- Approved operational step only. Dedicated external scheduler LOGIN may inherit this role.
BEGIN;
CREATE ROLE allways_purge NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
GRANT USAGE ON SCHEMA public,allways_private TO allways_purge;
GRANT SELECT (expires_at), DELETE ON public.participants TO allways_purge;
GRANT SELECT (retain_until,participant_id), DELETE ON allways_private.visitor_admissions TO allways_purge;
-- The steps DELETE trigger inspects the parent during FK cascade.
GRANT SELECT (session_id) ON public.sessions TO allways_purge;
GRANT EXECUTE ON FUNCTION public.purge_expired_participants() TO allways_purge;
CREATE POLICY allways_purge_read ON public.participants FOR SELECT TO allways_purge USING (expires_at<=clock_timestamp());
CREATE POLICY allways_purge_delete ON public.participants FOR DELETE TO allways_purge USING (expires_at<=clock_timestamp());
CREATE POLICY allways_purge_read ON allways_private.visitor_admissions FOR SELECT TO allways_purge
    USING (participant_id IS NULL AND retain_until<=clock_timestamp());
CREATE POLICY allways_purge_delete ON allways_private.visitor_admissions FOR DELETE TO allways_purge
    USING (participant_id IS NULL AND retain_until<=clock_timestamp());
-- Do not grant a sessions read policy: the scheduler never directly deletes steps;
-- participant cascade owns that operation and the parent has already been removed.
COMMIT;
