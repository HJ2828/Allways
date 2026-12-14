-- Apply after the Phase 4 daily-read increment.
BEGIN;
GRANT SELECT, INSERT ON public.share_settings TO allways_api;
GRANT UPDATE (share_steps,share_walk_days,share_change_notice,updated_at)
    ON public.share_settings TO allways_api;
GRANT SELECT, INSERT ON public.change_notices TO allways_api;
CREATE POLICY allways_api_read ON public.share_settings FOR SELECT TO allways_api USING (true);
CREATE POLICY allways_api_insert ON public.share_settings FOR INSERT TO allways_api WITH CHECK (true);
CREATE POLICY allways_api_update ON public.share_settings FOR UPDATE TO allways_api USING (true) WITH CHECK (true);
CREATE POLICY allways_api_read ON public.change_notices FOR SELECT TO allways_api USING (true);
CREATE POLICY allways_api_insert ON public.change_notices FOR INSERT TO allways_api WITH CHECK (true);
GRANT SELECT, INSERT ON public.game_results TO allways_api;
CREATE POLICY allways_api_read ON public.game_results FOR SELECT TO allways_api USING (true);
CREATE POLICY allways_api_insert ON public.game_results FOR INSERT TO allways_api WITH CHECK (true);
GRANT SELECT, INSERT ON public.outings TO allways_api;
GRANT UPDATE (heading_home_at,arrived_at,step_count,walk_ms,suggestion_shown_at,suggestion_reason,
              suggestion_response,responded_at) ON public.outings TO allways_api;
CREATE POLICY allways_api_read ON public.outings FOR SELECT TO allways_api USING (true);
CREATE POLICY allways_api_insert ON public.outings FOR INSERT TO allways_api WITH CHECK (true);
CREATE POLICY allways_api_update ON public.outings FOR UPDATE TO allways_api USING (true) WITH CHECK (true);
CREATE POLICY allways_api_insert_demo ON public.participants FOR INSERT TO allways_api
    WITH CHECK (source='demo' AND participant_type='fixture');
COMMIT;
