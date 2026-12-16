#!/usr/bin/env bash
set +e
D="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db"; C=gcos-phaseE-remediation-pg16
mk(){ local db=$1; docker exec $C psql -U migadmin -d postgres -X -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $db;" -c "CREATE DATABASE $db;" >/dev/null 2>&1; for file in "$D"/[0-9][0-9][0-9][0-9]*.sql; do b=$(basename "$file"); case "$b" in *.down.sql) continue;; esac; if [ -n "$MAX" ]; then n=${b:0:4}; [ "$n" \> "$MAX" ] && continue; fi; docker exec -i $C psql -U migadmin -d $db -X -v ON_ERROR_STOP=1 -q -f - < "$file" >/dev/null 2>&1; done; }
DB=gcos_qa_deep2; MAX=0065; mk $DB
A(){ docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -tA -c "$1" 2>&1 | tr -d '\r'; }
G(){ docker exec -i $C psql -U gcos_app -d $DB -X -q -tA -f - 2>&1 | tr -d '\r'; }
A "INSERT INTO public.app_user(id,email,password_hash) VALUES ('01JQAUSER00000000000000001','qau1@t.local','x'),('01JQAUSER00000000000000002','qau2@t.local','x') ON CONFLICT DO NOTHING" >/dev/null
A "INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('01JQATENANT000000000000A01','01JQAUSER00000000000000001','A'),('01JQATENANT000000000000B01','01JQAUSER00000000000000002','B') ON CONFLICT DO NOTHING" >/dev/null
A "INSERT INTO public.file_object(id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status) VALUES ('01JQAFILE0000000000000000A','01JQATENANT000000000000A01','01JQAUSER00000000000000001','qa/a.png','product_cover','a.png','image/png',100,'available','clean'),('01JQAFILE0000000000000000B','01JQATENANT000000000000B01','01JQAUSER00000000000000002','qa/b.png','product_cover','b.png','image/png',100,'available','clean') ON CONFLICT DO NOTHING" >/dev/null
A "INSERT INTO public.media_asset(id,tenant_id,merchant_id,title,status,source_type) VALUES ('01JQAASSET00000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1','QA asset','DRAFT','IMPORT') ON CONFLICT DO NOTHING" >/dev/null
echo "=== B cross-tenant file_id ==="
G <<'SQL'
BEGIN; SET LOCAL app.tenant_id='01JQATENANT000000000000A01';
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes) VALUES ('01JQAVER000000000000000X1','01JQAASSET00000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1',1,'01JQAFILE0000000000000000B','x.png','image/png',10); COMMIT;
SQL
echo "=== B missing-file view ==="
A "ALTER TABLE public.media_asset_version DISABLE TRIGGER media_asset_version_file_guard_trg" >/dev/null
A "INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes) VALUES ('01JQAVER000000000000000M1','01JQAASSET00000000000000A1','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1',7,'01JQAFILEMISSING0000000000','m.png','image/png',10)" >/dev/null
A "ALTER TABLE public.media_asset_version ENABLE TRIGGER media_asset_version_file_guard_trg" >/dev/null
G <<'SQL'
BEGIN; SET LOCAL app.tenant_id='01JQATENANT000000000000A01'; SELECT count(*) AS view_rows_tenantA FROM public.media_asset_version_missing_file_v; COMMIT;
BEGIN; SET LOCAL app.tenant_id='01JQATENANT000000000000B01'; SELECT count(*) AS view_rows_tenantB FROM public.media_asset_version_missing_file_v; COMMIT;
SQL
echo "=== C valid paths post-0063 ==="
for p in "/" "/a/b"; do r=$(A "insert into public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) values ('01JQALINK0000000000000$(echo $p | cksum | cut -c1-2)','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1','$(echo $p | cksum | awk '{printf "%010d",$1}' | cut -c1-10)','$p')" ); echo "PATH '$p' => ${r:-OK}"; done
docker exec $C psql -U migadmin -d postgres -X -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
echo "=== C 0060-only broken regex ==="
DB=gcos_qa_deep60; MAX=0060; mk $DB
A2(){ docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -tA -c "$1" 2>&1 | tr -d '\r'; }
A2 "INSERT INTO public.app_user(id,email,password_hash) VALUES ('01JQAUSER00000000000000001','qau1@t.local','x') ON CONFLICT DO NOTHING" >/dev/null
A2 "INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('01JQATENANT000000000000A01','01JQAUSER00000000000000001','A') ON CONFLICT DO NOTHING" >/dev/null
A2 "insert into public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) values ('01JQALINK00000000000000001','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1','abc1234567','/')"
echo "--- 0060-only '/a/b':"
A2 "insert into public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) values ('01JQALINK00000000000000002','01JQATENANT000000000000A01','01JQAMERCH00000000000000A1','abc1234568','/a/b')"
docker exec $C psql -U migadmin -d postgres -X -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
