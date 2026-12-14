-- Run only after operations provisioning. Provider-side external schedule/alerts
-- cannot be proven with SQL. For pg_cron use SET allways.scheduler='pg_cron'.
-- In both modes: SET allways.purge_login='actual_scheduler_login'.
BEGIN READ ONLY;
DO $$
DECLARE runner name := nullif(current_setting('allways.purge_login',true),'');
        scheduler text := current_setting('allways.scheduler',true);
        expected_job boolean;
        purge_oid oid;
        runner_oid oid;
BEGIN
 SELECT oid INTO purge_oid FROM pg_roles WHERE rolname='allways_purge' AND NOT rolcanlogin
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication;
 SELECT oid INTO runner_oid FROM pg_roles WHERE rolname=runner;
 IF purge_oid IS NULL OR runner_oid IS NULL
    OR EXISTS(SELECT FROM pg_auth_members WHERE member=purge_oid)
    OR (SELECT count(*) FROM pg_auth_members WHERE member=runner_oid)<>1
    OR NOT EXISTS(SELECT FROM pg_auth_members WHERE member=runner_oid AND roleid=purge_oid
      AND inherit_option AND NOT set_option AND NOT admin_option)
    OR EXISTS(SELECT FROM pg_namespace WHERE nspowner IN (purge_oid,runner_oid))
    OR EXISTS(SELECT FROM pg_class WHERE relowner IN (purge_oid,runner_oid))
    OR EXISTS(SELECT FROM pg_proc WHERE proowner IN (purge_oid,runner_oid))
 THEN RAISE EXCEPTION 'Unexpected purge membership or ownership'; END IF;
 IF runner IS NULL OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=runner AND rolcanlogin
     AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
    OR NOT pg_has_role(runner,'allways_purge','USAGE') OR pg_has_role(runner,'allways_api','MEMBER')
    OR has_database_privilege(runner,current_database(),'CREATE,TEMP')
    OR EXISTS(SELECT FROM pg_namespace n WHERE has_schema_privilege(runner,n.oid,'CREATE'))
    OR EXISTS(SELECT FROM pg_class c WHERE c.relowner=to_regrole(runner))
    OR EXISTS(SELECT FROM pg_proc p WHERE p.proowner=to_regrole(runner))
    OR has_schema_privilege(runner,'auth','USAGE')
    OR has_table_privilege(runner,'public.participants','INSERT,UPDATE,TRUNCATE')
    OR has_any_column_privilege(runner,'public.steps','SELECT')
    OR NOT has_function_privilege(runner,'public.purge_expired_participants()','EXECUTE')
    OR has_function_privilege('allways_api','public.purge_expired_participants()','EXECUTE')
    OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN ('public','allways_private') AND has_function_privilege(runner,p.oid,'EXECUTE')
          AND p.oid<>'public.purge_expired_participants()'::regprocedure)
    OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname IN ('public','allways_private') AND c.relkind IN ('r','p','v','m')
          AND (has_table_privilege(runner,c.oid,'TRUNCATE')
           OR has_any_column_privilege(runner,c.oid,'INSERT,UPDATE')
           OR (has_table_privilege(runner,c.oid,'DELETE') AND c.oid NOT IN
             ('public.participants'::regclass,'allways_private.visitor_admissions'::regclass))
           OR (has_any_column_privilege(runner,c.oid,'SELECT') AND c.oid NOT IN
             ('public.participants'::regclass,'allways_private.visitor_admissions'::regclass,'public.sessions'::regclass))))
 THEN RAISE EXCEPTION 'Invalid isolated purge role or permissions'; END IF;
 IF scheduler='pg_cron' THEN
   IF to_regclass('cron.job') IS NULL THEN RAISE EXCEPTION 'pg_cron missing'; END IF;
   EXECUTE 'SELECT count(*)=1 AND coalesce(bool_and(active AND schedule=$1 AND username=$2 AND database=current_database() AND btrim(command)=$3),false) FROM cron.job WHERE jobname=$4'
     INTO expected_job USING '0 * * * *',runner::text,'SELECT public.purge_expired_participants();','allways_v53_hourly_purge';
   IF NOT expected_job THEN RAISE EXCEPTION 'Missing or mismatched visible purge job'; END IF;
 ELSIF scheduler='external' THEN
   RAISE NOTICE 'SQL roles verified only. External hourly schedule, retries, alerting and execution evidence must be checked separately.';
 ELSE
   RAISE EXCEPTION 'Choose pg_cron or external and verify actual execution before rollout';
 END IF;
END $$;
ROLLBACK;
