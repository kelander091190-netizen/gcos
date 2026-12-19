\set ON_ERROR_STOP on
\echo '=== 1. DB IDENTITY ==='
BEGIN READ ONLY;
SELECT current_database() AS database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS in_recovery;

\echo '=== 2. TARGET ROW EXACT MATCH ==='
SELECT code, created_at, created_by, revoked_at,
       length(created_by::text) AS created_by_len,
       (created_by::text ~ '^[0-9A-HJKMNP-TV-Z]{26}$') AS created_by_is_ulid
FROM approved_currency
WHERE code = 'USD' AND created_by = '01M8KAXYZATZKY25RVVVQJRM26';

\echo '=== 3. TARGET ROW COUNT (must be exactly 1) ==='
SELECT count(*)::int AS target_count
FROM approved_currency
WHERE code = 'USD' AND created_by = '01M8KAXYZATZKY25RVVVQJRM26';

\echo '=== 4. ALL CURRENCY ROWS (scope check) ==='
SELECT code, created_by FROM approved_currency ORDER BY code;

\echo '=== 5. REFERENCE COUNTS (must all be 0) ==='
SELECT (SELECT count(*) FROM quote WHERE pricing_currency='USD')::int AS quote_pricing_usd,
       (SELECT count(*) FROM quote WHERE display_currency='USD')::int AS quote_display_usd,
       (SELECT count(*) FROM quote WHERE transaction_currency='USD')::int AS quote_tx_usd,
       (SELECT count(*) FROM quote WHERE settlement_currency='USD')::int AS quote_settle_usd,
       (SELECT count(*) FROM product WHERE pricing_currency='USD')::int AS product_pricing_usd,
       (SELECT count(*) FROM cart_item WHERE pricing_currency='USD')::int AS cart_item_pricing_usd,
       (SELECT count(*) FROM fee_line WHERE currency='USD')::int AS fee_line_usd;

\echo '=== 6. FK CONSTRAINTS TARGETING approved_currency ==='
SELECT conrelid::regclass::text AS referencing_table,
       conname,
       pg_get_constraintdef(oid) AS def
FROM pg_constraint
WHERE confrelid = 'approved_currency'::regclass
ORDER BY 1, 2;
COMMIT;
