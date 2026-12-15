-- DB-ISO-01 catalog probe (read-only). Run as gcos_app (non-superuser) on isolated gcos_test.
-- Target: order_access / ops_dispute / ops_dispute_evidence
SELECT current_user AS run_role, session_user, current_database() AS db;
SHOW server_version;
SELECT c.relname,
       c.relrowsecurity AS rls,
       c.relforcerowsecurity AS force_rls,
       c.relowner::regrole AS owner,
       has_table_privilege('gcos_app', c.oid, 'SELECT') AS app_sel,
       has_table_privilege('gcos_app', c.oid, 'INSERT') AS app_ins,
       has_table_privilege('gcos_app', c.oid, 'UPDATE') AS app_upd,
       has_table_privilege('gcos_app', c.oid, 'DELETE') AS app_del
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('order_access','ops_dispute','ops_dispute_evidence')
ORDER BY c.relname;

-- existing policies (expected: none)
SELECT polrelid::regclass AS tbl, polname
FROM pg_policy
WHERE polrelid IN ('public.order_access'::regclass,
                   'public.ops_dispute'::regclass,
                   'public.ops_dispute_evidence'::regclass);

-- indexes / constraints / FKs
SELECT conrelid::regclass AS tbl, conname, contype
FROM pg_constraint
WHERE conrelid IN ('public.order_access'::regclass,
                   'public.ops_dispute'::regclass,
                   'public.ops_dispute_evidence'::regclass)
ORDER BY 1, 2;
