#!/usr/bin/env bash
set +e
D="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db"; C=gcos-phaseE-remediation-pg16; DB=gcos_qa_deep
A(){ docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
G(){ docker exec -i $C psql -U gcos_app -d $DB -X -q -tA -f - 2>&1 | tr -d '\r'; }
ADM(){ docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -tA -c "$1" 2>&1 | tr -d '\r'; }
docker exec $C psql -U migadmin -d postgres -X -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1
for file in "$D"/[0-9][0-9][0-9][0-9]*.sql; do b=$(basename "$file"); case "$b" in *.down.sql) continue;; esac; docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -f - < "$file" >/dev/null 2>&1 || echo "UP_FAIL $b"; done
echo "=== SETUP fixtures ==="
A <<'SQL'
INSERT INTO public.app_user(id,email,password_hash) VALUES ('01JQAUSER00000000000000001','qau1@t.local','x'),('01JQAUSER00000000000000002','qau2@t.local','x') ON CONFLICT DO NOTHING;
INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('01JQATENANT000000000000A01','01JQAUSER00000000000000001','QA A'),('01JQATENANT000000000000B01','01JQAUSER00000000000000002','QA B') ON CONFLICT DO NOTHING;
INSERT INTO public.file_object(id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status) VALUES ('01JQAFILE0000000000000000A','01JQATENANT000000000000A01','01JQAUSER00000000000000001','qa/a.png','product_cover','a.png','image/png',100,'available','clean') ON CONFLICT DO NOTHING;
INSERT INTO public.media_asset(id,tenant_id,merchant_id,title,status,source_type) VALUES ('01JQAASSET00000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1','QA asset','DRAFT','IMPORT') ON CONFLICT DO NOTHING;
INSERT INTO public.media_lead_retention_policy(id,tenant_id,merchant_id,retention_days,purge_mode,enabled,decision_status) VALUES ('01JQAPOLICY0000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1',NULL,'MARK_EXPIRED',false,'PENDING_BUSINESS_DECISION') ON CONFLICT DO NOTHING;
SQL
echo "=== B: file_id guard ==="
echo "-- negative unknown file_id (as gcos_app tenant A):"; G <<'SQL'
BEGIN; SET LOCAL app.tenant_id='01JQATENANT000000000000A01';
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes) VALUES ('01JQAVER000000000000000B1','01JQAASSET00000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1',1,'01JQAFILENOTEXIST000000000','x.png','image/png',10); COMMIT;
SQL
echo "-- positive own file_id:"; G <<'SQL'
BEGIN; SET LOCAL app.tenant_id='01JQATENANT000000000000A01';
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes) VALUES ('01JQAVER000000000000000P1','01JQAASSET00000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1',1,'01JQAFILE0000000000000000A','x.png','image/png',10); COMMIT;
SQL
echo "POS_COUNT=$(ADM "select count(*) from public.media_asset_version where id='01JQAVER000000000000000P1'")"
echo "=== C: destination_path (post-0063) ==="
for p in "/" "/a/b" "//evil.com" "/a/../b" "javascript:alert(1)" "https://x.com"; do
  id="01JQALINK$(date +%s%N | tail -c 18)"; r=$(ADM "insert into public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) values ('$id','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1','qa-$id','$p')" ); echo "PATH '$p' => ${r:-OK}"; done
echo "=== D: retention fixture + no delete ==="
echo "LEADS_BEFORE=$(ADM "select count(*) from public.media_lead")"
echo "POLICY_ENABLED=$(ADM "select enabled from public.media_lead_retention_policy where id='01JQAPOLICY0000000000000A1'")"
echo "CLEANUP_FUNCS=$(ADM "select count(*) from pg_proc where proname ilike '%retention%' or proname ilike '%lead%purge%'")"
echo "=== A: D-001 platform GUC forgery as gcos_app ==="
echo "-- 1) scope only (no actor), platform table ops_sla_rule:"; G <<'SQL'
BEGIN; SET LOCAL app.platform_ops_scope='1'; SELECT count(*) AS rows_scope_only FROM public.ops_sla_rule; COMMIT;
SQL
echo "-- 2) scope + fake actor:"; G <<'SQL'
BEGIN; SET LOCAL app.platform_ops_scope='1'; SET LOCAL app.platform_actor_id='01JQAUSER00000000000000001'; SELECT count(*) AS rows_scope_actor FROM public.ops_sla_rule; SELECT count(*) AS rows_dispute FROM public.ops_dispute; COMMIT;
SQL
echo "-- 3) after COMMIT:"; G -c "SELECT coalesce(current_setting('app.platform_ops_scope',true),'<empty>') AS after_commit"
echo "-- 4) SESSION-level SET survives new txn?:"; G <<'SQL'
SET app.platform_ops_scope='1'; SET app.platform_actor_id='01JQAUSER00000000000000001';
SELECT count(*) AS session_level_rows FROM public.ops_sla_rule;
SQL
echo "-- 5) replay_v3 call as gcos_app with forged GUC (fake id):"; G <<'SQL'
BEGIN; SET LOCAL app.platform_ops_scope='1'; SET LOCAL app.platform_actor_id='01JQAUSER00000000000000001';
SELECT public.gcos_ops_outbox_replay_v3('01JQAOUTBOX000000000000001','QA-FORGED');
COMMIT;
SQL
echo "-- 6) replay_v3 call as gcos_app WITHOUT GUC:"; G <<'SQL'
BEGIN; SELECT public.gcos_ops_outbox_replay_v3('01JQAOUTBOX000000000000001','QA-FORGED'); COMMIT;
SQL
docker exec $C psql -U migadmin -d postgres -X -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
