\set ON_ERROR_STOP on
BEGIN READ ONLY;
\echo '===PUBLIC_STORE_INDEX_RESIDUAL_ROWS==='
SELECT slug, tenant_id, store_id, is_public, updated_at
FROM public_store_index
ORDER BY slug;
\echo '===APPROVED_CURRENCY_ROWS==='
SELECT code, created_by, created_at FROM approved_currency ORDER BY code;
\echo '===BASE_FIXTURE_TABLE_COUNTS==='
SELECT
  (SELECT count(*)::int FROM app_user) AS app_user,
  (SELECT count(*)::int FROM tenant) AS tenant,
  (SELECT count(*)::int FROM store) AS store,
  (SELECT count(*)::int FROM product) AS product,
  (SELECT count(*)::int FROM quote) AS quote,
  (SELECT count(*)::int FROM cart) AS cart,
  (SELECT count(*)::int FROM cart_item) AS cart_item,
  (SELECT count(*)::int FROM approved_currency) AS approved_currency;
COMMIT;
