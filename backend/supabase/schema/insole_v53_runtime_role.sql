-- Deployment preview. Run as migration owner after the v5.3 increment and approval.
BEGIN;

CREATE ROLE allways_api NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;

DO $$
BEGIN
  IF has_database_privilege('allways_api', current_database(), 'CREATE,TEMP')
     OR EXISTS (SELECT FROM pg_namespace n WHERE has_schema_privilege('allways_api', n.oid, 'CREATE')) THEN
    RAISE EXCEPTION 'Remove inherited PUBLIC DDL privileges before provisioning the runtime role';
  END IF;
END $$;

GRANT USAGE ON SCHEMA public, allways_private TO allways_api;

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
GRANT EXECUTE ON FUNCTION allways_private.session_is_active(uuid,uuid) TO allways_api;

GRANT SELECT ON public.participants, public.sessions, public.session_devices, public.sync_batches,
    public.steps, public.events, public.hourly_agg, public.calibrations, public.calibration_channels,
    public.calibration_checks, public.baselines, public.baseline_channels, public.baseline_metrics,
    public.baseline_metric_values, public.hourly_walk_time TO allways_api;
GRANT INSERT ON public.participants, public.sessions, public.session_devices, public.sync_batches,
    public.steps, public.events, public.hourly_agg, public.calibrations, public.calibration_channels,
    public.calibration_checks, public.baselines, public.baseline_channels, public.baseline_metrics TO allways_api;
-- PostgreSQL requires a column-level UPDATE grant for participant row locks.
-- immutable_participant rejects changes to pseudonym, and all other UPDATE columns stay denied.
GRANT UPDATE (pseudonym) ON public.participants TO allways_api;
GRANT UPDATE (ended_at) ON public.sessions TO allways_api;
GRANT UPDATE (is_active) ON public.baselines TO allways_api;
GRANT UPDATE (step_count,valid_count,stride_total_ms,stance_n,stance_sum_ms,stance_sumsq_ms2,
    swing_n,swing_sum_ms,swing_sumsq_ms2,stride_n,stride_sumsq_ms2,inner_n,inner_sum,inner_sumsq,
    load_sum_us,load_n,heel_count,forefoot_count,unclear_count,fore_n,fore_sum,fore_sumsq,
    cadence_n,cadence_sum_spm,cadence_sumsq_spm2) ON public.hourly_agg TO allways_api;

GRANT SELECT ON allways_private.approved_operators, allways_private.participant_access,
    allways_private.visitor_admissions TO allways_api;
GRANT INSERT ON allways_private.participant_access, allways_private.visitor_admissions TO allways_api;

-- Trigger callbacks are attached by the migration owner. The nested invoker call and
-- security-invoker view require explicit EXECUTE for the application role.
GRANT EXECUTE ON FUNCTION public.assert_active_participant(bigint),
    public.moment_sd(numeric,double precision,double precision) TO allways_api;

-- These policies bind the service role and SQL operation. Participant ownership is
-- checked by FastAPI and scoped SQL, not by a client JWT or a caller-set DB variable.
DO $$
DECLARE relation regclass;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
      'public.sessions','public.session_devices','public.sync_batches','public.steps',
      'public.events','public.hourly_agg','public.calibrations','public.calibration_channels',
      'public.calibration_checks','public.baselines','public.baseline_channels','public.baseline_metrics',
      'allways_private.approved_operators','allways_private.participant_access',
      'allways_private.visitor_admissions']::regclass[]
  LOOP
    EXECUTE format('CREATE POLICY allways_api_read ON %s FOR SELECT TO allways_api USING (true)',relation);
    IF relation <> 'allways_private.approved_operators'::regclass THEN
      EXECUTE format('CREATE POLICY allways_api_insert ON %s FOR INSERT TO allways_api WITH CHECK (true)',relation);
    END IF;
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['public.sessions','public.baselines','public.hourly_agg']::regclass[]
  LOOP
    EXECUTE format('CREATE POLICY allways_api_update ON %s FOR UPDATE TO allways_api USING (true) WITH CHECK (true)',relation);
  END LOOP;
END $$;

CREATE POLICY allways_api_read ON public.participants FOR SELECT TO allways_api
    USING (expires_at IS NULL OR expires_at > clock_timestamp());
CREATE POLICY allways_api_insert ON public.participants FOR INSERT TO allways_api
    WITH CHECK (source='measured' AND participant_type IN ('tester','visitor'));
CREATE POLICY allways_api_update ON public.participants FOR UPDATE TO allways_api
    USING (expires_at IS NULL OR expires_at > clock_timestamp())
    WITH CHECK (expires_at IS NULL OR expires_at > clock_timestamp());
COMMIT;
