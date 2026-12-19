\set ON_ERROR_STOP on
\pset pager off
BEGIN READ ONLY;
\echo '===FIXTURE_GLOBAL_COUNTS==='
SELECT
  (SELECT count(*)::int FROM app_user) AS app_user,
  (SELECT count(*)::int FROM tenant) AS tenant,
  (SELECT count(*)::int FROM store) AS store,
  (SELECT count(*)::int FROM product) AS product,
  (SELECT count(*)::int FROM quote) AS quote,
  (SELECT count(*)::int FROM quote_access) AS quote_access,
  (SELECT count(*)::int FROM quote_order_binding) AS quote_order_binding,
  (SELECT count(*)::int FROM fee_line) AS fee_line,
  (SELECT count(*)::int FROM cart) AS cart,
  (SELECT count(*)::int FROM cart_item) AS cart_item,
  (SELECT count(*)::int FROM customer_order) AS customer_order,
  (SELECT count(*)::int FROM approved_currency) AS approved_currency,
  (SELECT count(*)::int FROM public_store_index) AS public_store_index,
  (SELECT count(*)::int FROM public_website_index) AS public_website_index;
\echo '===APPROVED_CURRENCY_ROWS==='
SELECT code, created_by
FROM approved_currency
ORDER BY code;
\echo '===PUBLIC_STORE_INDEX_ROWS==='
SELECT slug, tenant_id, store_id, is_public, updated_at
FROM public_store_index
ORDER BY slug, tenant_id, store_id;
\echo '===TRANSACTION_READ_ONLY==='
SELECT current_setting('transaction_read_only') AS transaction_read_only;
COMMIT;
