\set ON_ERROR_STOP on
\echo '=== AUTHORIZED EXACT TWO-ROW DELETE (DELETE ... RETURNING + fail-closed guard) ==='
BEGIN;
DO $do$
DECLARE
  v_a_total INTEGER;
  v_a_exact INTEGER;
  v_b_total INTEGER;
  v_b_exact INTEGER;
  v_a_rows JSONB;
  v_b_rows JSONB;
BEGIN
  WITH d AS (
    DELETE FROM public_store_index
     WHERE slug = 'store-49c2943era8t-a'
       AND tenant_id = '01M8KD69K46Z0XF7N4V3KAGXFT'
       AND store_id = '01M8KD69K4PTR9XPH89C9N6NBB'
    RETURNING slug, tenant_id, store_id, is_public, updated_at
  )
  SELECT count(*)::INTEGER,
         count(*) FILTER (
           WHERE slug = 'store-49c2943era8t-a'
             AND tenant_id = '01M8KD69K46Z0XF7N4V3KAGXFT'
             AND store_id = '01M8KD69K4PTR9XPH89C9N6NBB'
             AND is_public IS FALSE
             AND updated_at = '2026-11-29 10:21:41.876198+00'::timestamptz
         )::INTEGER,
         COALESCE(jsonb_agg(to_jsonb(d) ORDER BY slug) FILTER (WHERE d.slug IS NOT NULL), '[]'::jsonb)
    INTO v_a_total, v_a_exact, v_a_rows
    FROM d;

  WITH d AS (
    DELETE FROM public_store_index
     WHERE slug = 'store-49c2943era8t-b'
       AND tenant_id = '01M8KD69K44065N0AEXYP4DHDE'
       AND store_id = '01M8KD69K4AS8K5CAG9528WYDG'
    RETURNING slug, tenant_id, store_id, is_public, updated_at
  )
  SELECT count(*)::INTEGER,
         count(*) FILTER (
           WHERE slug = 'store-49c2943era8t-b'
             AND tenant_id = '01M8KD69K44065N0AEXYP4DHDE'
             AND store_id = '01M8KD69K4AS8K5CAG9528WYDG'
             AND is_public IS FALSE
             AND updated_at = '2026-11-29 10:21:41.876198+00'::timestamptz
         )::INTEGER,
         COALESCE(jsonb_agg(to_jsonb(d) ORDER BY slug) FILTER (WHERE d.slug IS NOT NULL), '[]'::jsonb)
    INTO v_b_total, v_b_exact, v_b_rows
    FROM d;

  RAISE NOTICE 'DELETE_A_RETURNING=%', v_a_rows;
  RAISE NOTICE 'DELETE_B_RETURNING=%', v_b_rows;
  RAISE NOTICE 'DELETE_COUNTS A_total=% A_exact=% B_total=% B_exact=% total=%',
    v_a_total, v_a_exact, v_b_total, v_b_exact, v_a_total + v_b_total;

  IF v_a_total <> 1 OR v_a_exact <> 1 THEN
    RAISE EXCEPTION 'FAIL: A row count/field mismatch (total=%, exact=%)', v_a_total, v_a_exact
      USING ERRCODE = '55000';
  END IF;

  IF v_b_total <> 1 OR v_b_exact <> 1 THEN
    RAISE EXCEPTION 'FAIL: B row count/field mismatch (total=%, exact=%)', v_b_total, v_b_exact
      USING ERRCODE = '55000';
  END IF;

  IF v_a_total + v_b_total <> 2 THEN
    RAISE EXCEPTION 'FAIL: expected exactly 2 deleted rows, got %', v_a_total + v_b_total
      USING ERRCODE = '55000';
  END IF;
END
$do$;
\echo GUARD_RESULT=TWO_ROWS_DELETED_AND_VERIFIED
COMMIT;
\echo '=== DELETE COMPLETE ==='
