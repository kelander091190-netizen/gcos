#!/usr/bin/env bash
# GCOS-CORE-COMMERCE-TRANSACTION — team-lead RLS / tenant isolation negative probes
# Actor: gcos_app (rolbypassrls=false, rolsuper=false) against isolated PG16 gcos_chain_verify_003.
# Read-only except NEG-04 (UPDATE probe; expected 0 rows) and NEG-05 (INSERT probe; expected RLS rejection).
PG=gcos-phaseE-remediation-pg16
DB=gcos_chain_verify_003
A=01M9XAAQ7R9531XM6G2DDZJZ2V   # tenant of final E2E order GC-20261215-C22D7498
B=01M9XA1DW6C70VQJ6RP8BH9H2C   # tenant of earlier E2E order GC-20261215-4359BA5B
ORDER_B=GC-20261215-4359BA5B
run() { docker exec -e PGPASSWORD=gcos_app_dev_only "$PG" psql -U gcos_app -d "$DB" -X -q -tA -v ON_ERROR_STOP=0 -c "$1" 2>&1; }
adm() { docker exec -e PGPASSWORD=migadmin_dev_only "$PG" psql -U migadmin -d "$DB" -X -q -tA -v ON_ERROR_STOP=1 -c "$1" 2>&1; }

echo "# RLS / tenant-isolation negative probes (gcos_app, isolated PG16 $DB)"
echo "# captured_utc: $(date -u +%Y-%m-%dT%H:%M:%SZ)  tenant_A=$A  tenant_B=$B"
echo "# role: $(adm "SELECT rolname||' super='||rolsuper||' bypassrls='||rolbypassrls FROM pg_roles WHERE rolname='gcos_app';")"
echo
echo "## NEG-01 no tenant GUC -> fail-closed (expect 0 visible rows)"
echo "SQL: SELECT count(*) FROM public.customer_order;"
run "SELECT 'visible_rows='||count(*) FROM public.customer_order;"
echo
echo "## NEG-02 GUC=tenant_A -> only tenant_A rows visible (expect total=1, tenant_b=0)"
echo "SQL: SET app.tenant_id='$A'; SELECT count(*), count(*) FILTER (WHERE tenant_id='$B') FROM public.customer_order;"
run "SET app.tenant_id='$A'; SELECT 'total_visible='||count(*)||' tenant_b_visible='||count(*) FILTER (WHERE tenant_id='$B') FROM public.customer_order;"
echo
echo "## NEG-03 per-table cross-tenant visibility under GUC=tenant_A (expect tenant_b_visible=0 for every RLS table)"
for t in customer_order order_item delivery_entitlement quote_order_binding order_fulfillment_bridge fee_snapshot provider_event_inbox financial_event payment_state product store; do
  echo -n "$t: "
  run "SET app.tenant_id='$A'; SELECT 'total_visible='||count(*)||' tenant_b_visible='||count(*) FILTER (WHERE tenant_id='$B') FROM public.$t;" | tr '\n' ' '
  echo
done
echo
echo "## NEG-04 UPDATE tenant_B order while GUC=tenant_A (expect 0 rows updated; row unchanged as admin)"
echo "SQL: SET app.tenant_id='$A'; UPDATE public.customer_order SET updated_at=now() WHERE order_no='$ORDER_B' RETURNING order_no;"
run "SET app.tenant_id='$A'; WITH u AS (UPDATE public.customer_order SET updated_at=now() WHERE order_no='$ORDER_B' RETURNING order_no) SELECT 'rows_updated='||count(*) FROM u;"
echo "admin verify: $(adm "SELECT order_no||' status='||status||' updated_at='||updated_at FROM public.customer_order WHERE order_no='$ORDER_B';")"
echo
echo "## NEG-05 INSERT row for tenant_B while GUC=tenant_A (expect RLS WITH CHECK violation, row not created)"
echo "SQL: SET app.tenant_id='$A'; INSERT INTO public.order_fulfillment_bridge (id, tenant_id, order_id, order_no, anchor_id, status, created_at, updated_at) VALUES ('01JZZZZZZZZZZZZZZZZZZZZZ1', '$B', '01JZZZZZZZZZZZZZZZZZZZZZ2', 'NEG05-PROBE', '01JZZZZZZZZZZZZZZZZZZZZZ3', 'probe', now(), now());"
run "SET app.tenant_id='$A'; INSERT INTO public.order_fulfillment_bridge (id, tenant_id, order_id, order_no, anchor_id, status, created_at, updated_at) VALUES ('01JZZZZZZZZZZZZZZZZZZZZZ1', '$B', '01JZZZZZZZZZZZZZZZZZZZZZ2', 'NEG05-PROBE', '01JZZZZZZZZZZZZZZZZZZZZZ3', 'probe', now(), now());"
echo "admin verify rows with probe order_no: $(adm "SELECT count(*) FROM public.order_fulfillment_bridge WHERE order_no='NEG05-PROBE';")"
echo "control: same INSERT with tenant_A (own tenant) is accepted by RLS, then rolled back by admin cleanup:"
run "BEGIN; SET app.tenant_id='$A'; INSERT INTO public.order_fulfillment_bridge (id, tenant_id, order_id, order_no, quote_id, anchor_id, checkout_attempt_id, status, created_at, updated_at) VALUES ('01M9ZZZZZZZZZZZZZZZZZZZZZZ', '$A', '01M9XAARFHJ85T6RNMJQXF3CPF', 'GC-20261215-C22D7498', '01M9XAARDZD76KPM6B3WDX9SH9', '0C57917E5F57ED2462506BFAC1', '01M9XAARFB2RF5EE7JRJDDBN26', 'fulfilled', now(), now()); SELECT 'inserted_own_tenant_rows=1'; ROLLBACK;"
echo
echo "## NEG-06 refund_request: gcos_app has no table privilege (grant-level barrier, in addition to RLS)"
echo "SQL: SET app.tenant_id='$A'; SELECT count(*) FROM public.refund_request;"
run "SET app.tenant_id='$A'; SELECT count(*) FROM public.refund_request;"
echo
echo "## NEG-07 tables WITHOUT row level security (pg_class.relrowsecurity=false) probed as gcos_app with GUC=tenant_A"
echo "order_access (columns token_hash, order_no, order_id, tenant_id, created_at):"
run "SET app.tenant_id='$A'; SELECT 'total_visible='||count(*)||' tenant_b_visible='||count(*) FILTER (WHERE tenant_id='$B') FROM public.order_access;"
echo "ops_dispute:"
run "SET app.tenant_id='$A'; SELECT 'total_visible='||count(*)||' tenant_b_visible='||count(*) FILTER (WHERE tenant_id='$B') FROM public.ops_dispute;"
echo "ops_dispute_evidence:"
run "SET app.tenant_id='$A'; SELECT 'total_visible='||count(*) FROM public.ops_dispute_evidence;"
echo "pg_class check: $(adm "SELECT string_agg(relname||'='||relrowsecurity, ',' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND relname IN ('order_access','ops_dispute','ops_dispute_evidence');")"
echo
echo "## NEG-08 GUC=unknown tenant -> 0 visible rows"
echo "SQL: SET app.tenant_id='01ZZZZZZZZZZZZZZZZZZZZZZZZ'; SELECT count(*) FROM public.customer_order;"
run "SET app.tenant_id='01ZZZZZZZZZZZZZZZZZZZZZZZZ'; SELECT 'visible_rows='||count(*) FROM public.customer_order;"
echo
echo "## NEG-09 admin (migadmin, superuser+bypassrls) baseline counts for reference"
adm "SELECT 'customer_order='||count(*) FROM public.customer_order;"
adm "SELECT 'order_access='||count(*) FROM public.order_access;"
