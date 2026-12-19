\set ON_ERROR_STOP on
BEGIN READ ONLY;
\echo '=== POST DELETE DB IDENTITY ==='
SELECT current_database() AS database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS in_recovery;

\echo '=== TARGET ROW AFTER CLEANUP (must be empty) ==='
SELECT code, created_at, created_by, revoked_at
FROM approved_currency
WHERE code = 'USD' AND created_by = '01M8KAXYZATZKY25RVVVQJRM26';

\echo '=== TARGET COUNT AFTER CLEANUP (must be 0) ==='
SELECT count(*)::int AS target_count
FROM approved_currency
WHERE code = 'USD' AND created_by = '01M8KAXYZATZKY25RVVVQJRM26';

\echo '=== ALL CURRENCY ROWS AFTER CLEANUP ==='
SELECT code, created_by FROM approved_currency ORDER BY code;

\echo '=== CURRENCY TOTAL AFTER CLEANUP ==='
SELECT count(*)::int AS currency_total FROM approved_currency;

\echo '=== REFERENCE COUNTS AFTER CLEANUP (must all be 0) ==='
SELECT (SELECT count(*) FROM quote WHERE pricing_currency='USD')::int AS quote_pricing_usd,
       (SELECT count(*) FROM quote WHERE display_currency='USD')::int AS quote_display_usd,
       (SELECT count(*) FROM quote WHERE transaction_currency='USD')::int AS quote_tx_usd,
       (SELECT count(*) FROM quote WHERE settlement_currency='USD')::int AS quote_settle_usd,
       (SELECT count(*) FROM product WHERE pricing_currency='USD')::int AS product_pricing_usd,
       (SELECT count(*) FROM cart_item WHERE pricing_currency='USD')::int AS cart_item_pricing_usd,
       (SELECT count(*) FROM fee_line WHERE currency='USD')::int AS fee_line_usd;

\echo '=== TRANSACTION READ ONLY ==='
SELECT current_setting('transaction_read_only') AS transaction_read_only;
COMMIT;
