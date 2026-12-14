#!/usr/bin/env bash
# GCOS Phase32 / WG32-06 — 0050 isolated migration verification (re-run with real captured output).
# Target: container gcos-migverify-pg16 / db gcos_full_mig_verify_008 / user migadmin.
# ISOLATED DB ONLY — no production connection. Leaves DB clean (final DOWN).
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
C="gcos-migverify-pg16"
DB="gcos_full_mig_verify_008"
U="migadmin"
PSQL="docker exec $C psql -U $U -d $DB -tAc"
PSQLI="docker exec -i $C psql -U $U -d $DB -v ON_ERROR_STOP=1"

echo "###############################################################################"
echo "# P32 0050 ISOLATED MIGRATION VERIFICATION — RAW psql OUTPUT"
echo "# START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB user=$U (ISOLATED — not production)"
echo "# migration=$WS/infrastructure/db/0050_phase32_feature_flag.sql"
echo "# script=scripts/p32_0050_isolated_verify.sh (re-runnable, real output via tee)"
echo "###############################################################################"

echo ""
echo "===== [0] SESSION IDENTITY / SERVER / DEPENDENCIES ====="
echo "-- \$ SELECT current_database(), current_user, version()"
$PSQL "SELECT current_database()||' | '||current_user||' | '||split_part(version(),',',1);"
echo "-- \$ append-only guard fn count / tenant fn / role enum labels"
$PSQL "SELECT 'append_guard='||(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='gcos_phase1_append_only_guard')||' tenant_fn='||(SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='gcos_tenant_id')||' sre_enum='||(SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='platform_role_name' AND e.enumlabel='PLATFORM_SRE')||' ops_audit='||(SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='ops_audit_entry');"
echo "-- \$ app roles present"
$PSQL "SELECT string_agg(rolname,',') FROM pg_roles WHERE rolname IN ('gcos_app','gcos_test_app','migadmin');"

echo ""
echo "===== [1] BEFORE: flag tables (expect 0 = clean baseline) ====="
$PSQL "SELECT count(*) AS flag_tables FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'platform_feature_flag%';"

echo ""
echo "===== [2] UP: psql -v ON_ERROR_STOP=1 < 0050_phase32_feature_flag.sql ====="
$PSQLI < "$WS/infrastructure/db/0050_phase32_feature_flag.sql" > /tmp/p32_0050_up.out 2>&1
UP_EXIT=$?
echo "UP_EXIT=$UP_EXIT"
echo "-- stdout/stderr (DDL notices + COMMIT):"
grep -E "CREATE TABLE|CREATE INDEX|CREATE TRIGGER|CREATE POLICY|ALTER TABLE|ALTER TYPE|GRANT|REVOKE|COMMIT|ERROR|ROLLBACK|DO" /tmp/p32_0050_up.out | tail -40

echo ""
echo "===== [3] AFTER UP: 5 tables + FORCE RLS + policies + trigger ====="
$PSQL "SELECT table_name||' | forcerls='||(SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.'||table_name))||' | policies='||(SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass('public.'||table_name)) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('platform_feature_flag','platform_feature_flag_scope','platform_feature_flag_event','ops_platform_user','ops_platform_setting') ORDER BY table_name;"
echo "-- \$ append-only trigger"
$PSQL "SELECT tgname||' on '||relname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT t.tgisinternal AND tgname='platform_feature_flag_event_append_only';"

echo ""
echo "===== [4] RLS FAIL-CLOSED: gcos_app sees 0 rows without platform GUC ====="
$PSQL "SET ROLE gcos_app; SELECT 'app_flag_rows_no_guc='||count(*) FROM public.platform_feature_flag; SELECT 'app_event_rows_no_guc='||count(*) FROM public.platform_feature_flag_event;"

echo ""
echo "===== [5] default_enabled CHECK: TRUE must be REJECTED ====="
$PSQL "BEGIN; SAVEPOINT s; INSERT INTO public.platform_feature_flag (id,key,description,module,kind,state,version,default_enabled,created_by,updated_at,updated_by) VALUES ('01J00000000000000000000A1','x.check','d','CHECKOUT','BOOLEAN','DRAFT',1,TRUE,'actor',now(),'actor'); SELECT 'UNEXPECTED_TRUE_INSERTED'; ROLLBACK TO s; COMMIT;" 2>&1

echo ""
echo "===== [6] RLS WITH GUC: gcos_app INSERT succeeds only with BOTH GUCs ====="
echo "-- 6a) only scope GUC (missing actor) — expect RLS violation"
$PSQL "SET ROLE gcos_app; BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SAVEPOINT s; INSERT INTO public.platform_feature_flag (id,key,description,module,kind,state,version,created_by,updated_by) VALUES ('01J00000000000000000000A1','guc.partial','d','CHECKOUT','BOOLEAN','DRAFT',1,'actor','actor'); SELECT 'UNEXPECTED_PARTIAL_GUC_OK'; ROLLBACK TO s; COMMIT;" 2>&1
echo "-- 6b) BOTH GUCs set — expect insert OK then ROLLBACK (no residue)"
$PSQL "SET ROLE gcos_app; BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','01J00000000000000000000A2',true); INSERT INTO public.platform_feature_flag (id,key,description,module,kind,state,version,created_by,updated_by) VALUES ('01J00000000000000000000A1','guc.full','d','CHECKOUT','BOOLEAN','DRAFT',1,'actor','actor'); SELECT 'both_guc_insert_rows='||count(*) FROM public.platform_feature_flag; ROLLBACK;"

echo ""
echo "===== [7] CROSS-TENANT FAIL-CLOSED on scope table (tenant A vs B) ====="
echo "-- seed one tenant-A scope row as platform in a tx, then read as tenant A / B (no platform GUC)"
$PSQL "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','01J00000000000000000000A2',true); INSERT INTO public.platform_feature_flag (id,key,description,module,kind,state,version,created_by,updated_by) VALUES ('01J00000000000000000000B1','tenant.flag','d','CHECKOUT','BOOLEAN','DRAFT',1,'actor','actor'); INSERT INTO public.platform_feature_flag_scope (id,flag_id,flag_version,tenant_id,environment,country_code,enabled) VALUES ('01J00000000000000000000C1','01J00000000000000000000B1',1,'01J00000000000000000000T1','production','CN',true); SELECT set_config('app.platform_ops_scope','',true); SELECT set_config('app.platform_actor_id','',true); SET ROLE gcos_app; SELECT set_config('app.tenant_id','01J00000000000000000000T1',true); SELECT 'tenant_A_scope_rows='||count(*) FROM public.platform_feature_flag_scope; SELECT set_config('app.tenant_id','01J00000000000000000000T2',true); SELECT 'tenant_B_scope_rows='||count(*) FROM public.platform_feature_flag_scope; ROLLBACK;"

echo ""
echo "===== [8] APPEND-ONLY: UPDATE/DELETE event must raise guard violation ====="
echo "-- seed flag+event with platform GUC, then attempt UPDATE inside savepoint"
$PSQL "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','01J00000000000000000000A2',true); INSERT INTO public.platform_feature_flag (id,key,description,module,kind,state,version,created_by,updated_by) VALUES ('01J00000000000000000000D1','append.flag','d','OPS','BOOLEAN','DRAFT',1,'actor','actor'); INSERT INTO public.platform_feature_flag_event (id,flag_id,flag_version,event,from_state,to_state,actor_id,actor_role,reason,request_id,occurred_at) VALUES ('01J00000000000000000000E1','01J00000000000000000000D1',1,'CREATE','DRAFT','DRAFT','actor','PLATFORM_ADMIN','initial creation','01J00000000000000000000F1',now()); SAVEPOINT u; UPDATE public.platform_feature_flag_event SET reason='tampered' WHERE id='01J00000000000000000000E1'; SELECT 'UNEXPECTED_UPDATE_OK'; ROLLBACK TO u; SELECT 'event_reason_intact='||count(*) FROM public.platform_feature_flag_event WHERE reason='initial creation'; ROLLBACK;" 2>&1

echo ""
echo "===== [9] GRANTS: gcos_app has NO DELETE; PLATFORM_SRE min permissions ====="
$PSQL "SELECT 'DELETE_flag='||has_table_privilege('gcos_app','public.platform_feature_flag','DELETE')||' DELETE_event='||has_table_privilege('gcos_app','public.platform_feature_flag_event','DELETE')||' SELECT_flag='||has_table_privilege('gcos_app','public.platform_feature_flag','SELECT')||' INSERT_event='||has_table_privilege('gcos_app','public.platform_feature_flag_event','INSERT')||' UPDATE_event='||has_table_privilege('gcos_app','public.platform_feature_flag_event','UPDATE');"
$PSQL "SELECT 'PLATFORM_SRE='||array_to_string(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),',');"

echo ""
echo "===== [10] DOWN: psql -v ON_ERROR_STOP=1 < down.sql ====="
$PSQLI < "$WS/infrastructure/db/0050_phase32_feature_flag.down.sql" > /tmp/p32_0050_down.out 2>&1
DOWN_EXIT=$?
echo "DOWN_EXIT=$DOWN_EXIT"
grep -E "DROP|CREATE FUNCTION|COMMIT|ERROR|ROLLBACK" /tmp/p32_0050_down.out | tail -25
echo "-- AFTER DOWN: flag tables (expect 0)"
$PSQL "SELECT count(*) AS flag_tables_after_down FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'platform_feature_flag%';"

echo ""
echo "===== [11] RE-UP: psql -v ON_ERROR_STOP=1 < up.sql (idempotence after DOWN) ====="
$PSQLI < "$WS/infrastructure/db/0050_phase32_feature_flag.sql" > /tmp/p32_0050_reup.out 2>&1
REUP_EXIT=$?
echo "REUP_EXIT=$REUP_EXIT"
echo "CREATE_TABLE_stmts=$(grep -c 'CREATE TABLE' /tmp/p32_0050_reup.out) CREATE_POLICY_stmts=$(grep -c 'CREATE POLICY' /tmp/p32_0050_reup.out) COMMIT=$(grep -c 'COMMIT' /tmp/p32_0050_reup.out) ERROR=$(grep -c 'ERROR' /tmp/p32_0050_reup.out)"
echo "-- AFTER RE-UP: 5 tables + forcerls"
$PSQL "SELECT table_name||':'||(SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.'||table_name)) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('platform_feature_flag','platform_feature_flag_scope','platform_feature_flag_event','ops_platform_user','ops_platform_setting') ORDER BY table_name;"

echo ""
echo "===== [12] FINAL CLEANUP: DOWN again — leave isolated DB clean ====="
$PSQLI < "$WS/infrastructure/db/0050_phase32_feature_flag.down.sql" > /tmp/p32_0050_finaldown.out 2>&1
echo "FINAL_DOWN_EXIT=$?"
echo "-- FINAL flag tables (expect 0)"
$PSQL "SELECT count(*) AS flag_tables_final FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'platform_feature_flag%';"

echo ""
echo "===== SUMMARY ====="
echo "UP_EXIT=$UP_EXIT DOWN_EXIT=$DOWN_EXIT REUP_EXIT=$REUP_EXIT"
echo "END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "===== END OF RAW LOG ====="
