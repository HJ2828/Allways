-- Run as reviewer after SET allways.runtime_login = 'actual_login_name'.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
DO $$
DECLARE login_role name := nullif(current_setting('allways.runtime_login', true),'');
        api_oid oid; login_oid oid; f record; role_name name;
        today_enabled boolean := coalesce(current_setting('allways.phase4_today',true),'')='on';
        reports_enabled boolean := coalesce(current_setting('allways.phase4_reports',true),'')='on';
BEGIN
 SELECT oid INTO api_oid FROM pg_roles WHERE rolname='allways_api' AND NOT rolcanlogin AND NOT rolinherit;
 SELECT oid INTO login_oid FROM pg_roles WHERE rolname=login_role AND rolcanlogin AND rolinherit;
 IF api_oid IS NULL OR login_oid IS NULL OR EXISTS(
     SELECT FROM pg_roles WHERE oid IN (api_oid,login_oid)
       AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
 ) THEN RAISE EXCEPTION 'Invalid application role attributes'; END IF;
 IF EXISTS (SELECT FROM pg_auth_members WHERE member=api_oid)
    OR (SELECT count(*) FROM pg_auth_members WHERE member=login_oid)<>1
    OR NOT EXISTS(SELECT FROM pg_auth_members WHERE member=login_oid AND roleid=api_oid
       AND inherit_option AND NOT admin_option AND NOT set_option)
    OR EXISTS(SELECT FROM pg_class WHERE relowner IN (api_oid,login_oid))
    OR EXISTS(SELECT FROM pg_proc WHERE proowner IN (api_oid,login_oid))
    OR EXISTS(SELECT FROM pg_namespace WHERE nspowner IN (api_oid,login_oid))
 THEN RAISE EXCEPTION 'Unexpected membership or ownership'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname IN ('public','allways_private')
       AND roles=ARRAY['allways_api'::name])<>(35 + CASE WHEN reports_enabled THEN 11 ELSE 0 END)
    OR EXISTS (SELECT FROM pg_policies WHERE schemaname IN ('public','allways_private')
       AND roles<>ARRAY['allways_api'::name] AND roles<>ARRAY['allways_purge'::name])
    OR EXISTS (SELECT FROM pg_class WHERE relnamespace IN ('public'::regnamespace,'allways_private'::regnamespace)
         AND relkind='r' AND NOT relrowsecurity)
 THEN RAISE EXCEPTION 'Unexpected RLS coverage or role'; END IF;
 IF EXISTS(
   WITH reads(schema_name,table_name) AS (
      SELECT 'public', unnest(ARRAY['sessions','session_devices','sync_batches','steps','events',
           'hourly_agg','calibrations','calibration_channels','calibration_checks','baselines',
           'baseline_channels','baseline_metrics'])
      UNION ALL SELECT 'allways_private',unnest(ARRAY['approved_operators','participant_access','visitor_admissions'])
   ), expected(schema_name,table_name,policy,command,using_expr,check_expr) AS (
      SELECT schema_name,table_name,'allways_api_read','SELECT','true',NULL::text FROM reads
      UNION ALL SELECT schema_name,table_name,'allways_api_insert','INSERT',NULL::text,'true' FROM reads
           WHERE table_name<>'approved_operators'
      UNION ALL SELECT 'public',unnest(ARRAY['sessions','baselines','hourly_agg']),'allways_api_update','UPDATE','true','true'
      UNION ALL SELECT 'public','share_settings','allways_api_read','SELECT','true',NULL WHERE reports_enabled
      UNION ALL SELECT 'public','share_settings','allways_api_insert','INSERT',NULL,'true' WHERE reports_enabled
      UNION ALL SELECT 'public','share_settings','allways_api_update','UPDATE','true','true' WHERE reports_enabled
      UNION ALL SELECT 'public','change_notices','allways_api_read','SELECT','true',NULL WHERE reports_enabled
      UNION ALL SELECT 'public','game_results','allways_api_read','SELECT','true',NULL WHERE reports_enabled
      UNION ALL SELECT 'public','game_results','allways_api_insert','INSERT',NULL,'true' WHERE reports_enabled
      UNION ALL SELECT 'public','outings','allways_api_read','SELECT','true',NULL WHERE reports_enabled
      UNION ALL SELECT 'public','outings','allways_api_insert','INSERT',NULL,'true' WHERE reports_enabled
      UNION ALL SELECT 'public','outings','allways_api_update','UPDATE','true','true' WHERE reports_enabled
      UNION ALL SELECT 'public','participants','allways_api_insert_demo','INSERT',NULL,
          'source::text=''demo''::textANDparticipant_type::text=''fixture''::text' WHERE reports_enabled
      UNION ALL SELECT 'public','change_notices','allways_api_insert','INSERT',NULL,'true' WHERE reports_enabled
      UNION ALL VALUES
          ('public','participants','allways_api_read','SELECT','expires_atISNULLORexpires_at>clock_timestamp',NULL),
          ('public','participants','allways_api_insert','INSERT',NULL,'source::text=''measured''::textANDparticipant_type::text=ANYARRAY[''tester''::charactervarying,''visitor''::charactervarying]::text[]'),
          ('public','participants','allways_api_update','UPDATE','expires_atISNULLORexpires_at>clock_timestamp','expires_atISNULLORexpires_at>clock_timestamp')
   )
   SELECT FROM expected e LEFT JOIN pg_policies p ON
      p.schemaname=e.schema_name AND p.tablename=e.table_name AND p.policyname=e.policy AND p.cmd=e.command
      AND p.roles=ARRAY['allways_api'::name] AND p.permissive='PERMISSIVE'
      AND regexp_replace(p.qual,'[()\s]','','g') IS NOT DISTINCT FROM e.using_expr
      AND regexp_replace(p.with_check,'[()\s]','','g') IS NOT DISTINCT FROM e.check_expr
   WHERE p.policyname IS NULL
 ) THEN RAISE EXCEPTION 'Runtime RLS table/command/predicate mismatch'; END IF;
 FOREACH role_name IN ARRAY ARRAY['allways_api'::name,login_role] LOOP
   IF has_database_privilege(role_name,current_database(),'CREATE,TEMP')
      OR EXISTS(SELECT FROM pg_namespace n WHERE has_schema_privilege(role_name,n.oid,'CREATE'))
      OR has_schema_privilege(role_name,'auth','USAGE')
      OR has_function_privilege(role_name,'public.purge_expired_participants()','EXECUTE')
      OR has_table_privilege(role_name,'allways_private.approved_operators','INSERT,UPDATE,DELETE,TRUNCATE')
      OR has_any_column_privilege(role_name,'allways_private.participant_access','UPDATE')
      OR has_table_privilege(role_name,'allways_private.participant_access','DELETE,TRUNCATE')
      OR has_table_privilege(role_name,'public.participants','DELETE')
      OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname IN ('public','allways_private') AND c.relkind IN ('r','p')
            AND has_table_privilege(role_name,c.oid,'TRUNCATE'))
      OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname IN ('public','allways_private') AND has_function_privilege(role_name,p.oid,'EXECUTE')
            AND p.oid NOT IN ('public.assert_active_participant(bigint)'::regprocedure,
                'public.moment_sd(numeric,double precision,double precision)'::regprocedure,
                'allways_private.session_is_active(uuid,uuid)'::regprocedure)
            AND NOT (today_enabled AND p.oid='public.usual_3days(bigint,date,text)'::regprocedure))
      OR has_function_privilege(role_name,'public.usual_3days(bigint,date,text)','EXECUTE')<>today_enabled
      OR has_table_privilege(role_name,'public.daily_agg','SELECT')<>today_enabled
      OR has_table_privilege(role_name,'public.daily_metrics','SELECT')<>today_enabled
      OR has_table_privilege(role_name,'public.share_settings','SELECT')<>reports_enabled
      OR has_table_privilege(role_name,'public.share_settings','INSERT')<>reports_enabled
      OR has_column_privilege(role_name,'public.share_settings','share_steps','UPDATE')<>reports_enabled
      OR has_column_privilege(role_name,'public.share_settings','share_walk_days','UPDATE')<>reports_enabled
      OR has_column_privilege(role_name,'public.share_settings','share_change_notice','UPDATE')<>reports_enabled
      OR has_column_privilege(role_name,'public.share_settings','updated_at','UPDATE')<>reports_enabled
      OR has_column_privilege(role_name,'public.share_settings','participant_id','UPDATE')
      OR has_table_privilege(role_name,'public.share_settings','DELETE')
      OR has_table_privilege(role_name,'public.outings','SELECT')<>reports_enabled
      OR has_table_privilege(role_name,'public.outings','INSERT')<>reports_enabled
      OR has_table_privilege(role_name,'public.outings','DELETE')
      OR EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid='public.outings'::regclass AND a.attnum>0 AND NOT a.attisdropped
         AND has_column_privilege(role_name,a.attrelid,a.attnum,'UPDATE') <>
             (reports_enabled AND a.attname IN ('heading_home_at','arrived_at','step_count','walk_ms',
               'suggestion_shown_at','suggestion_reason','suggestion_response','responded_at')))
      OR has_table_privilege(role_name,'public.game_results','SELECT')<>reports_enabled
      OR has_table_privilege(role_name,'public.game_results','INSERT')<>reports_enabled
      OR has_any_column_privilege(role_name,'public.game_results','UPDATE')
      OR has_table_privilege(role_name,'public.game_results','DELETE')
      OR has_table_privilege(role_name,'public.change_notices','SELECT')<>reports_enabled
      OR has_table_privilege(role_name,'public.change_notices','INSERT')<>reports_enabled
      OR has_any_column_privilege(role_name,'public.change_notices','UPDATE')
      OR has_table_privilege(role_name,'public.change_notices','DELETE')
   THEN RAISE EXCEPTION 'Excessive runtime grants'; END IF;
 END LOOP;
 SELECT p.*,n.nspowner INTO f FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE p.oid='allways_private.session_is_active(uuid,uuid)'::regprocedure;
 IF NOT f.prosecdef OR f.proowner<>f.nspowner OR f.prorettype<>'boolean'::regtype
    OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']
    OR regexp_replace(f.prosrc,'\s+','','g') <>
      'SELECTEXISTS(SELECT1FROMauth.sessionssWHEREs.id=p_sessionANDs.user_id=p_subjectAND(s.not_afterISNULLORs.not_after>pg_catalog.clock_timestamp()))'
    OR NOT has_function_privilege(login_role,f.oid,'EXECUTE')
    OR has_function_privilege('anon',f.oid,'EXECUTE') OR has_function_privilege('authenticated',f.oid,'EXECUTE')
    OR EXISTS(SELECT FROM aclexplode(coalesce(f.proacl,acldefault('f',f.proowner))) WHERE grantee=0 AND privilege_type='EXECUTE')
 THEN RAISE EXCEPTION 'Invalid session verification function'; END IF;
END $$;
ROLLBACK;
