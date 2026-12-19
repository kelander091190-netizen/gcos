\set ON_ERROR_STOP on
BEGIN READ ONLY;
\echo '===1.DB_IDENTITY==='
SELECT current_database() AS database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS in_recovery;

\echo '===2.TARGET_ROWS_ALL_FIELDS==='
SELECT slug, tenant_id, store_id, is_public, updated_at
FROM public_store_index
WHERE (slug = 'store-49c2943era8t-a'
       AND tenant_id = '01M8KD69K46Z0XF7N4V3KAGXFT'
       AND store_id = '01M8KD69K4PTR9XPH89C9N6NBB')
   OR (slug = 'store-49c2943era8t-b'
       AND tenant_id = '01M8KD69K44065N0AEXYP4DHDE'
       AND store_id = '01M8KD69K4AS8K5CAG9528WYDG')
ORDER BY slug;

\echo '===3.EACH_TARGET_COUNT_MUST_BE_ONE==='
SELECT
  (SELECT count(*)::int FROM public_store_index
    WHERE slug='store-49c2943era8t-a'
      AND tenant_id='01M8KD69K46Z0XF7N4V3KAGXFT'
      AND store_id='01M8KD69K4PTR9XPH89C9N6NBB') AS a_count,
  (SELECT count(*)::int FROM public_store_index
    WHERE slug='store-49c2943era8t-b'
      AND tenant_id='01M8KD69K44065N0AEXYP4DHDE'
      AND store_id='01M8KD69K4AS8K5CAG9528WYDG') AS b_count,
  (SELECT count(*)::int FROM public_store_index) AS table_total,
  (SELECT count(*)::int FROM public_store_index
    WHERE slug LIKE 'store-49c2943era8t-%') AS run_prefix_count,
  (SELECT count(*)::int FROM public_store_index
    WHERE tenant_id IN ('01M8KD69K46Z0XF7N4V3KAGXFT','01M8KD69K44065N0AEXYP4DHDE')
       OR store_id IN ('01M8KD69K4PTR9XPH89C9N6NBB','01M8KD69K4AS8K5CAG9528WYDG')) AS id_match_count;

\echo '===4.EXTRA_RUN_PREFIX_ROWS_SHOULD_BE_EMPTY_EXCEPT_TARGETS==='
SELECT slug, tenant_id, store_id, updated_at
FROM public_store_index
WHERE slug LIKE 'store-49c2943era8t-%'
  AND NOT (
    (slug='store-49c2943era8t-a' AND tenant_id='01M8KD69K46Z0XF7N4V3KAGXFT' AND store_id='01M8KD69K4PTR9XPH89C9N6NBB')
    OR (slug='store-49c2943era8t-b' AND tenant_id='01M8KD69K44065N0AEXYP4DHDE' AND store_id='01M8KD69K4AS8K5CAG9528WYDG')
  )
ORDER BY slug;

\echo '===5.CORRESPONDING_TENANT_AND_STORE_MUST_BE_ABSENT==='
SELECT
  (SELECT count(*)::int FROM tenant
    WHERE id IN ('01M8KD69K46Z0XF7N4V3KAGXFT','01M8KD69K44065N0AEXYP4DHDE')) AS tenant_count,
  (SELECT count(*)::int FROM store
    WHERE id IN ('01M8KD69K4PTR9XPH89C9N6NBB','01M8KD69K4AS8K5CAG9528WYDG')) AS store_count;

\echo '===6.OTHER_BUSINESS_REFERENCES_SHOULD_ALL_BE_ZERO==='
DO $$
DECLARE
  r RECORD;
  v_count INTEGER;
BEGIN
  FOR r IN
    SELECT c.table_name, c.column_name
      FROM information_schema.columns c
     WHERE c.table_schema='public'
       AND c.column_name IN ('tenant_id','store_id')
       AND c.table_name <> 'public_store_index'
     ORDER BY c.table_name, c.column_name
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I::text = ANY($1)', r.table_name, r.column_name)
       INTO v_count
      USING ARRAY[
        '01M8KD69K46Z0XF7N4V3KAGXFT',
        '01M8KD69K44065N0AEXYP4DHDE',
        '01M8KD69K4PTR9XPH89C9N6NBB',
        '01M8KD69K4AS8K5CAG9528WYDG'
      ];
    IF v_count > 0 THEN
      RAISE NOTICE 'REFERENCE FOUND table=% column=% count=%', r.table_name, r.column_name, v_count;
    END IF;
  END LOOP;
END
$$;

\echo '===7.TRANSACTION_READ_ONLY==='
SELECT current_setting('transaction_read_only') AS transaction_read_only;
COMMIT;
