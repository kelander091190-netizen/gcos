\set ON_ERROR_STOP on
\echo '=== STOP POINT RESIDUAL COUNT (read-only) ==='
BEGIN READ ONLY;
SELECT 'app_user' AS tbl, count(*)::text AS n FROM app_user WHERE email LIKE 'buyer-%@example.com'
UNION ALL SELECT 'tenant', count(*)::text FROM tenant WHERE name LIKE 'tenant-a-%' OR name LIKE 'tenant-b-%'
UNION ALL SELECT 'store', count(*)::text FROM store WHERE slug LIKE 'store-%'
UNION ALL SELECT 'product', count(*)::text FROM product WHERE name IN ('product-a','product-other-store','product-b')
UNION ALL SELECT 'quote', count(*)::text FROM quote WHERE idempotency_key LIKE 'idem-%'
UNION ALL SELECT 'cart', count(*)::text FROM cart WHERE buyer_ref LIKE 'buyer-%@example.com'
UNION ALL SELECT 'cart_item', count(*)::text FROM cart_item WHERE name_snapshot IN ('product-a','other-store-product')
UNION ALL SELECT 'approved_currency_USD', count(*)::text FROM approved_currency WHERE code='USD';
COMMIT;
