\set ON_ERROR_STOP on
\echo '=== SECTION 1: USD ROW FULL STATE ==='
BEGIN READ ONLY;
SELECT code,
       created_at,
       created_by,
       revoked_at,
       pg_typeof(created_by)::text AS created_by_type,
       length(created_by::text) AS created_by_len,
       (created_by::text ~ '^[0-9A-HJKMNP-TV-Z]{26}$') AS created_by_is_ulid,
       xmin::text AS xid
FROM approved_currency
WHERE code = 'USD';

\echo '=== SECTION 2: REFERENCE COUNTS (who references USD) ==='
SELECT (SELECT count(*) FROM quote WHERE pricing_currency='USD')::int AS quote_pricing_usd,
       (SELECT count(*) FROM quote WHERE display_currency='USD')::int AS quote_display_usd,
       (SELECT count(*) FROM quote WHERE transaction_currency='USD')::int AS quote_tx_usd,
       (SELECT count(*) FROM quote WHERE settlement_currency='USD')::int AS quote_settle_usd,
       (SELECT count(*) FROM product WHERE pricing_currency='USD')::int AS product_pricing_usd,
       (SELECT count(*) FROM cart_item WHERE pricing_currency='USD')::int AS cart_item_pricing_usd,
       (SELECT count(*) FROM fee_line WHERE currency='USD')::int AS fee_line_usd;

\echo '=== SECTION 3: CURRENT RUN FIXTURE RESIDUAL (exact ids from failing run) ==='
SELECT (SELECT count(*) FROM app_user WHERE id::text = '01M8KAXYZATZKY25RVVVQJRM26')::int AS seed_user,
       (SELECT count(*) FROM tenant WHERE id::text = '01M8KAXYZAV8S02P8SF2XZ1TJP')::int AS seed_tenant,
       (SELECT count(*) FROM store WHERE tenant_id::text = '01M8KAXYZAV8S02P8SF2XZ1TJP')::int AS seed_store,
       (SELECT count(*) FROM quote WHERE tenant_id::text = '01M8KAXYZAV8S02P8SF2XZ1TJP')::int AS seed_quote,
       (SELECT count(*) FROM cart WHERE tenant_id::text = '01M8KAXYZAV8S02P8SF2XZ1TJP')::int AS seed_cart;

\echo '=== SECTION 4: CURRENCY ROW COUNT ==='
SELECT count(*)::int AS total_currencies FROM approved_currency;
COMMIT;
