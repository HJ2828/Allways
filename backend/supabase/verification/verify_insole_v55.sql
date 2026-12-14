-- ALLWays v5.5 상태 확인 (읽기 전용, 마지막에 ROLLBACK). verify_insole_v53.sql의 v5.5 판.
-- v5.3 시점의 값을 고정한 v53 파일은 그대로 두고, v5.4·v5.5 적용 뒤 기준으로 개수와 서명만 바꿨다.
-- 기준: public 테이블 20 (v5.2의 17 + AI 3), 열 225 · PK 23 · FK 31 (v5.3 기준 189 · 20 · 28 + AI 36 · 3 · 3).
-- 전제: 역할 파일(allways_api 등)을 적용하지 않은 상태. 정책 0개를 기대한다. 역할을 적용하면 정책이 생겨 이 파일은 실패한다.
-- 서명은 allways_private 함수(v5.4)를 포함하지 않는다.
BEGIN READ ONLY;
DO $$
DECLARE table_name text; role_name text; actual record;
BEGIN
  IF (SELECT count(*) FROM pg_tables WHERE schemaname='public') <> 20 THEN
    RAISE EXCEPTION 'Unexpected public domain table count';
  END IF;
  IF EXISTS (SELECT FROM pg_policies WHERE schemaname IN ('public','allways_private')) THEN
    RAISE EXCEPTION 'Unexpected RLS policy at schema-only stage';
  END IF;
  IF (SELECT array_agg(tablename::text ORDER BY tablename) FROM pg_tables WHERE schemaname='allways_private')
     IS DISTINCT FROM ARRAY['approved_operators','participant_access','visitor_admissions'] THEN
    RAISE EXCEPTION 'Unexpected private table inventory';
  END IF;
  IF EXISTS (SELECT FROM pg_namespace n CROSS JOIN LATERAL
      aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
      WHERE n.nspname='allways_private' AND a.grantee=0)
     OR EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL
      aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
      WHERE c.relnamespace='allways_private'::regnamespace AND c.relkind='r' AND a.grantee=0)
  THEN RAISE EXCEPTION 'PUBLIC privilege on private objects'; END IF;
  SELECT
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       JOIN pg_attribute a ON a.attrelid=c.oid
       WHERE n.nspname IN ('public','allways_private') AND c.relkind IN ('r','p')
         AND a.attnum>0 AND NOT a.attisdropped) AS columns,
    count(*) FILTER (WHERE k.contype='p') AS pk,
    count(*) FILTER (WHERE k.contype='f') AS fk
  INTO actual FROM pg_constraint k
  JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname IN ('public','allways_private');
  IF actual.columns<>225 OR actual.pk<>23 OR actual.fk<>31 THEN
    RAISE EXCEPTION 'Unexpected totals: columns %, PK %, FK %',actual.columns,actual.pk,actual.fk;
  END IF;
  FOREACH table_name IN ARRAY ARRAY['approved_operators','participant_access','visitor_admissions'] LOOP
    IF NOT EXISTS (SELECT FROM pg_class WHERE oid=to_regclass('allways_private.'||table_name) AND relrowsecurity) THEN
      RAISE EXCEPTION 'Missing private RLS table: %',table_name;
    END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF has_schema_privilege(role_name,'allways_private','USAGE,CREATE') OR
         has_table_privilege(role_name,'allways_private.'||table_name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(role_name,'allways_private.'||table_name,'SELECT,INSERT,UPDATE,REFERENCES')
      THEN RAISE EXCEPTION 'Unexpected browser privilege'; END IF;
    END LOOP;
  END LOOP;
END $$;
-- Canonical catalog signatures for the approved PostgreSQL 17 install + v5.3 + v5.4 + v5.5 (no runtime role).
SET LOCAL search_path = pg_catalog;
DO $$
DECLARE public_signature text; private_signature text;
BEGIN
  WITH entries AS (
    SELECT jsonb_build_array('rel',c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.reloptions) AS item
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','v','m','S')
    UNION ALL SELECT jsonb_build_array('col',c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),
        a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid))
      FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid LEFT JOIN pg_attrdef d
        ON d.adrelid=c.oid AND d.adnum=a.attnum
      WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','v','m') AND a.attnum>0 AND NOT a.attisdropped
    UNION ALL SELECT jsonb_build_array('constraint',c.relname,k.conname,k.convalidated,pg_get_constraintdef(k.oid))
      FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE c.relnamespace='public'::regnamespace
    UNION ALL SELECT jsonb_build_array('index',pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready)
      FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid WHERE c.relnamespace='public'::regnamespace
    UNION ALL SELECT jsonb_build_array('trigger',pg_get_triggerdef(t.oid),t.tgenabled)
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal
    UNION ALL SELECT jsonb_build_array('view',c.relname,pg_get_viewdef(c.oid))
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('v','m')
    UNION ALL SELECT jsonb_build_array('function',replace(pg_get_functiondef(f.oid), E'\r\n', E'\n'))
      FROM pg_proc f WHERE f.pronamespace='public'::regnamespace AND f.prokind IN ('f','p','w')
  )
  SELECT md5(string_agg(item::text,E'\n' ORDER BY item::text COLLATE "C"))
  INTO public_signature FROM entries;
  WITH entries AS (
    SELECT jsonb_build_array('col',c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),
       a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) AS item
      FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid LEFT JOIN pg_attrdef d
        ON d.adrelid=c.oid AND d.adnum=a.attnum
      WHERE c.relnamespace='allways_private'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
    UNION ALL SELECT jsonb_build_array('constraint',c.relname,k.conname,k.convalidated,pg_get_constraintdef(k.oid))
      FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid WHERE c.relnamespace='allways_private'::regnamespace
    UNION ALL SELECT jsonb_build_array('index',pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready)
      FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid WHERE c.relnamespace='allways_private'::regnamespace
  )
  SELECT md5(string_agg(item::text,E'\n' ORDER BY item::text COLLATE "C"))
  INTO private_signature FROM entries;
  IF public_signature IS DISTINCT FROM '9417401b49038d0b1bf7482ace28bd38'
     OR private_signature IS DISTINCT FROM '1fda6076daab213a1cad7780810831fd' THEN
    RAISE EXCEPTION 'v5.5 catalog signature mismatch (public %, private %)',public_signature,private_signature;
  END IF;
END $$;
ROLLBACK;
