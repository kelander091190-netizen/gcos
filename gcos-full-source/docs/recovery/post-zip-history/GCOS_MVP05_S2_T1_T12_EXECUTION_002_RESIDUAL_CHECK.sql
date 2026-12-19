\set ON_ERROR_STOP on
BEGIN READ ONLY;
\echo '===RESIDUAL_GLOBAL_COUNTS==='
SELECT current_database() AS database, current_user AS current_user,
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
COMMIT;
