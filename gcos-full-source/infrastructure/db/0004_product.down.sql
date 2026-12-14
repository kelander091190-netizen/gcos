DROP POLICY IF EXISTS product_isolation ON product;
DROP TABLE IF EXISTS product;
ALTER TABLE store DROP CONSTRAINT IF EXISTS store_id_tenant_uq;
