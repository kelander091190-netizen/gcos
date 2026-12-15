-- DB-ISO-01 NEG probe: cross-tenant read as gcos_app (non-superuser), isolated gcos_test.
-- Tenant A / B are two distinct pre-existing synthetic tenants in order_access.
-- ops_dispute/evidence have 0 rows; we create TWO synthetic fixtures in a transaction,
-- probe, then ROLLBACK so the isolated DB is left unchanged.
\set ON_ERROR_STOP off
SELECT current_user AS run_role, current_database() AS db;

-- Pick two tenants that each have >=1 order_access row
\echo === TENANTS ===
SELECT tenant_id, count(*) FROM order_access GROUP BY tenant_id ORDER BY 2 DESC LIMIT 2;

BEGIN;
SET LOCAL app.tenant_id = '5BE852B88F45B28106A2E4D0AE';  -- Tenant A
SET LOCAL app.user_id   = '01M9X7GVSPF133JTCFBV5XTNDZD';

\echo === NEG-01 order_access CROSS-TENANT READ (tenant A context reading tenant B rows) ===
-- Tenant B = F56CB4B35DCD7CEC90252EDE7C
SELECT 'NEG-01 order_access cross-tenant rows visible' AS check,
       count(*) AS rows_visible_tenant_b
FROM order_access WHERE tenant_id = 'F56CB4B35DCD7CEC90252EDE7C';
-- Expectation under FORCE RLS: 0. No RLS today -> >0 => LEAK CONFIRMED.

\echo === NEG-01b order_access cross-tenant UPDATE attempt (tenant A -> tenant B row) ===
UPDATE order_access SET order_no = order_no
WHERE order_no = (SELECT order_no FROM order_access WHERE tenant_id='F56CB4B35DCD7CEC90252EDE7C' LIMIT 1);
-- GET DIAGNOSTICS row_count printed below as UPDATE result. Under RLS should be 0.
SELECT 'NEG-01b order_access cross-tenant UPDATE affected' AS check;
-- (psql prints UPDATE n above)

\echo === NEG-02/ops synthetic fixtures for ops_dispute + evidence ===
INSERT INTO ops_dispute (id, order_no, tenant_id, buyer_ref, reason, status)
VALUES ('DBISO-NEG-A','GC-NEG-A','5BE852B88F45B28106A2E4D0AE','buyer-A','probe','OPEN'),
       ('DBISO-NEG-B','GC-NEG-B','F56CB4B35DCD7CEC90252EDE7C','buyer-B','probe','OPEN');
INSERT INTO ops_dispute_evidence (id, dispute_id, author_scope, author_id, content, sha256)
VALUES ('DBISO-EV-A','DBISO-NEG-A','BUYER','buyer-A','probe','0'||repeat('a',63)),
       ('DBISO-EV-B','DBISO-NEG-B','BUYER','buyer-B','probe','0'||repeat('b',63));

\echo === NEG-ops_dispute CROSS-TENANT READ (tenant A context) ===
SELECT 'NEG ops_dispute B rows visible' AS check, count(*) AS rows_visible
FROM ops_dispute WHERE tenant_id = 'F56CB4B35DCD7CEC90252EDE7C';
\echo === NEG-ops_dispute_evidence CROSS-TENANT READ via dispute B (tenant A context) ===
SELECT 'NEG ops_dispute_evidence of B visible' AS check, count(*) AS rows_visible
FROM ops_dispute_evidence WHERE dispute_id = 'DBISO-NEG-B';

\echo === ROLLBACK (remove synthetic fixtures; leave isolated DB unchanged) ===
ROLLBACK;

\echo === POST-ROLLBACK verification (expect 0 fixtures) ===
SELECT count(*) AS leftover_probe_rows FROM ops_dispute WHERE id LIKE 'DBISO-NEG-%';
SELECT count(*) AS leftover_evidence FROM ops_dispute_evidence WHERE id LIKE 'DBISO-EV-%';
