-- Optional Phase 4 API-01 deployment grant. Apply after insole_v53_runtime_role.sql.
BEGIN;
GRANT SELECT ON public.daily_agg, public.daily_metrics TO allways_api;
GRANT EXECUTE ON FUNCTION public.usual_3days(bigint,date,text) TO allways_api;
COMMIT;
