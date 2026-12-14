-- 개발용 신규 DB 전용. 설치 SQL 이후 실행. 테스트는 항상 ROLLBACK.
BEGIN;
DO $$
DECLARE
 pid bigint; vid bigint; did bigint; sid bigint; dsid bigint; bsid bigint; bid bigint; cid bigint;
 batch uuid; day0 date := (now() AT TIME ZONE 'Asia/Seoul')::date;
 day_i int; j int; t timestamptz; v double precision; cnt bigint; before_count bigint;
BEGIN
 INSERT INTO participants(pseudonym,participant_type,source) VALUES('PTEST51','tester','measured') RETURNING participant_id INTO pid;
 INSERT INTO participants(pseudonym,participant_type,source,consent_at,consent_version,created_at,expires_at)
 VALUES('VTEST51','visitor','measured',now()-interval '8 days','test',now()-interval '8 days',now()-interval '8 days'+interval '168 hours') RETURNING participant_id INTO vid;
 INSERT INTO participants(pseudonym,participant_type,source,created_at,expires_at)
 VALUES('DTEST51','fixture','demo',now(),now()+interval '168 hours') RETURNING participant_id INTO did;
 -- Three days, L/R=40 each. L=610,620,630; R=590,580,570. asymmetry magnitude=3.333,6.667,10.
 FOR day_i IN 1..3 LOOP
  t := ((day0-4+day_i)::timestamp+interval '9 hours') AT TIME ZONE 'Asia/Seoul';
  INSERT INTO sessions(participant_id,client_session_id,source,device_type,dashboard_version,started_at)
  VALUES(pid,gen_random_uuid(),'measured','insole','test',t) RETURNING session_id INTO sid;
  batch:=gen_random_uuid();
  INSERT INTO sync_batches(batch_id,session_id,trigger_type,payload_sha256) VALUES(batch,sid,'auto',repeat('a',64));
  INSERT INTO steps(session_id,batch_id,side,step_no,contact_at,stance_ms,stride_ms,is_valid,strike_type)
  SELECT sid,batch,f.side,g,t+g*interval '1 second',CASE WHEN f.side='L' THEN 600+10*day_i ELSE 600-10*day_i END,1000+CASE WHEN g%2=0 THEN 10*day_i ELSE -10*day_i END,true,'heel'
  FROM generate_series(1,40) g CROSS JOIN (VALUES('L'),('R')) f(side);
  INSERT INTO steps(session_id,batch_id,side,step_no,contact_at,stance_ms,stride_ms,is_valid)
  VALUES(sid,batch,'L',1,t+interval '1 second',610,1000,true) ON CONFLICT(session_id,side,step_no) DO NOTHING;
 END LOOP;
 SELECT sum(valid_count) INTO cnt FROM daily_agg WHERE participant_id=pid;
 IF cnt<>240 THEN RAISE EXCEPTION 'duplicate/aggregate check failed: %',cnt; END IF;
 SELECT sd_value INTO v FROM usual_3days(pid,day0,'measured') WHERE metric='stance_asym_pct' AND side='B' AND day_count=3;
 IF v IS NULL OR abs(v-10.0/3)>0.00001 THEN RAISE EXCEPTION 'date SD failed: %',v; END IF;
 SELECT sd_value INTO v FROM usual_3days(pid,day0,'measured') WHERE metric='cycle_cv' AND side='B';
 IF v IS NULL OR abs(v-sqrt(80.0/79))>0.00001 THEN RAISE EXCEPTION 'rhythm date SD failed: %',v; END IF;
 -- Distinct demo owner, same aggregation path.
 INSERT INTO sessions(participant_id,client_session_id,source,device_type,dashboard_version,started_at,demo_asset_id)
 VALUES(did,gen_random_uuid(),'demo','insole','test',now(),'demo-fixture') RETURNING session_id INTO dsid;
 batch:=gen_random_uuid(); INSERT INTO sync_batches(batch_id,session_id,trigger_type,payload_sha256) VALUES(batch,dsid,'auto',repeat('b',64));
 INSERT INTO steps(session_id,batch_id,side,step_no,contact_at,stride_ms,is_valid) VALUES(dsid,batch,'L',1,now(),1000,true);
 IF (SELECT sum(valid_count) FROM daily_agg WHERE participant_id=did AND source='demo')<>1 THEN RAISE EXCEPTION 'demo missing'; END IF;
 IF (SELECT estimated_walk_ms FROM daily_metrics WHERE participant_id=did) IS DISTINCT FROM 1000::double precision THEN RAISE EXCEPTION 'one-foot duration failed'; END IF;
 SELECT sd_value INTO v FROM usual_3days(pid,day0,'measured') WHERE metric='stance_ms' AND side='L';
 IF v IS NULL OR abs(v-sqrt(8000.0/119))>0.00001 THEN RAISE EXCEPTION 'pooled stance SD failed: %',v; END IF;
 INSERT INTO session_devices(session_id,side,firmware_version,packet_format,sample_rate_hz,r_h_ohm,r_m1_ohm,r_m5_ohm) VALUES(dsid,'L',50,'0x02',100,1000,1000,1000);
 INSERT INTO steps(session_id,batch_id,side,step_no,contact_at,stride_ms,is_valid,contact_h_sum_us,contact_m1_sum_us,contact_m5_sum_us) VALUES(dsid,batch,'L',2,now(),1000,true,20,30,10);
 SELECT inner_ratio INTO v FROM step_experiment_metrics WHERE participant_id=did AND inner_ratio IS NOT NULL;
 IF v IS NULL OR abs(v-0.75)>0.000001 THEN RAISE EXCEPTION 'ratio failed'; END IF;
 -- Cross-owner calibration denied (deferred FK explicitly checked inside block).
 INSERT INTO calibrations(participant_id,client_calibration_id,calibrated_at) VALUES(pid,gen_random_uuid(),now()) RETURNING calibration_id INTO cid;
 BEGIN
  INSERT INTO sessions(participant_id,client_session_id,calibration_id,source,device_type,dashboard_version,started_at,demo_asset_id)
  VALUES(did,gen_random_uuid(),cid,'demo','insole','test',now(),'demo-fixture');
  SET CONSTRAINTS fk_sessions_calibration IMMEDIATE;
  RAISE EXCEPTION 'Cross-owner reference was accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
 SET CONSTRAINTS ALL DEFERRED;
 -- expired visitor cannot write.
 BEGIN
  INSERT INTO sessions(participant_id,client_session_id,source,device_type,dashboard_version,started_at) VALUES(vid,gen_random_uuid(),'measured','clip','test',now());
  RAISE EXCEPTION 'expired participant write accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL;
 END;
 -- baseline measurement excluded from daily totals.
 INSERT INTO sessions(participant_id,client_session_id,calibration_id,source,device_type,measurement_context,dashboard_version,started_at)
 VALUES(pid,gen_random_uuid(),cid,'measured','insole','baseline','test',now()) RETURNING session_id INTO bsid;
 batch:=gen_random_uuid(); INSERT INTO sync_batches(batch_id,session_id,trigger_type,payload_sha256) VALUES(batch,bsid,'manual',repeat('c',64));
 INSERT INTO steps(session_id,batch_id,side,step_no,contact_at,stride_ms,is_valid) VALUES(bsid,batch,'L',1,now(),1000,true);
 IF (SELECT sum(valid_count) FROM daily_agg WHERE participant_id=pid)<>240 THEN RAISE EXCEPTION 'baseline leaked'; END IF;
 -- deletion and session-level cache cleanup.
 DELETE FROM participants WHERE participant_id=pid;
 SET CONSTRAINTS ALL IMMEDIATE;
 IF EXISTS(SELECT 1 FROM sessions WHERE participant_id=pid) OR EXISTS(SELECT 1 FROM hourly_agg WHERE session_id=sid) OR EXISTS(SELECT 1 FROM steps WHERE session_id=sid) THEN RAISE EXCEPTION 'cascade failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM participants WHERE participant_id=did) THEN RAISE EXCEPTION 'other owner deleted'; END IF;
 -- Only fixture visitor deletion tested here, not global purge on an existing database.
 DELETE FROM participants WHERE participant_id=vid AND expires_at<=now();
 IF EXISTS(SELECT 1 FROM participants WHERE participant_id=vid) THEN RAISE EXCEPTION 'expiry cleanup failed'; END IF;
 RAISE NOTICE 'ALLWays v5.2 smoke checks passed';
END $$;
-- browser roles must have no table privileges (RLS is defense in depth).
DO $$ BEGIN
 IF has_table_privilege('anon','steps','SELECT') OR has_table_privilege('authenticated','steps','INSERT') THEN RAISE EXCEPTION 'Data API privilege leak'; END IF;
END $$;
ROLLBACK;
