-- PAY-EI PG16 runtime validation — schema, constraints, indexes, RLS, ACL, DEFINER.
-- Read-only assertions. No evidence is modified or deleted.

BEGIN;

DO $$
DECLARE
  v_missing TEXT[];
BEGIN
  SELECT array_agg(t.table_name)
    INTO v_missing
    FROM (VALUES
      ('provider_event_inbox'), ('event_conflict_record'), ('payment_state'),
      ('payment_operation'), ('operation_control'), ('operation_attempt'),
      ('payment_state_transition_audit'), ('alert_outbox'), ('worker_task'),
      ('recovery_audit')
    ) AS t(table_name)
   WHERE to_regclass('public.' || t.table_name) IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'PAY_EI_SCHEMA_FAIL: missing tables %', v_missing USING ERRCODE='55000';
  END IF;
  RAISE NOTICE 'PAY_EI_SCHEMA_PASS: 10 required tables present';
END
$$;

DO $$
DECLARE
  v_bad TEXT[];
BEGIN
  WITH expected AS (
    SELECT * FROM (VALUES
      ('provider_event_inbox', ARRAY['provider_event_inbox_pkey','provider_event_inbox_l1_uq','provider_event_inbox_digest_chk','provider_event_inbox_immutable_chk']::TEXT[]),
      ('event_conflict_record', ARRAY['event_conflict_record_pkey','event_conflict_first_conflict_uq','event_conflict_digests_chk']::TEXT[]),
      ('payment_state', ARRAY['payment_state_pkey','payment_state_name_chk']::TEXT[]),
      ('payment_operation', ARRAY['payment_operation_pkey','payment_operation_expected_generation_chk','payment_operation_status_chk','payment_operation_side_effect_chk']::TEXT[]),
      ('operation_control', ARRAY['operation_control_pkey','operation_control_generation_chk','operation_control_status_chk']::TEXT[]),
      ('operation_attempt', ARRAY['operation_attempt_pkey','operation_attempt_operation_generation_uq','operation_attempt_generation_chk','operation_attempt_state_chk']::TEXT[]),
      ('payment_state_transition_audit', ARRAY['payment_state_transition_audit_pkey','payment_state_transition_audit_event_uq','payment_state_transition_fulfillment_chk']::TEXT[]),
      ('alert_outbox', ARRAY['alert_outbox_pkey','alert_outbox_dedupe_uq','alert_outbox_state_chk','alert_outbox_attempts_chk','alert_outbox_generation_chk','alert_outbox_type_chk']::TEXT[]),
      ('worker_task', ARRAY['worker_task_pkey','worker_task_type_chk','worker_task_state_chk','worker_task_generation_chk','worker_task_attempts_chk']::TEXT[]),
      ('recovery_audit', ARRAY['recovery_audit_pkey','recovery_audit_evidence_ref_uq','recovery_audit_decision_chk']::TEXT[])
    ) AS x(table_name, constraints)
  )
  SELECT array_agg(e.table_name || ':' || c.conname)
    INTO v_bad
    FROM expected e
    CROSS JOIN LATERAL unnest(e.constraints) AS c(conname)
   WHERE NOT EXISTS (
     SELECT 1 FROM pg_constraint pc
      JOIN pg_class cl ON cl.oid=pc.conrelid
      JOIN pg_namespace ns ON ns.oid=cl.relnamespace
      WHERE ns.nspname='public' AND cl.relname=e.table_name AND pc.conname=c.conname
   );
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'PAY_EI_CONSTRAINT_FAIL: %', v_bad USING ERRCODE='55000';
  END IF;
  RAISE NOTICE 'PAY_EI_CONSTRAINT_PASS: all expected constraints present';
END
$$;

DO $$
DECLARE
  v_bad TEXT[];
BEGIN
  WITH expected AS (
    SELECT * FROM (VALUES
      ('provider_event_inbox', ARRAY['provider_event_inbox_pkey','provider_event_inbox_l1_uq','provider_event_inbox_tenant_idx']::TEXT[]),
      ('event_conflict_record', ARRAY['event_conflict_record_pkey','event_conflict_first_conflict_uq']::TEXT[]),
      ('payment_state', ARRAY['payment_state_pkey']::TEXT[]),
      ('payment_operation', ARRAY['payment_operation_pkey','payment_operation_event_idx']::TEXT[]),
      ('operation_control', ARRAY['operation_control_pkey']::TEXT[]),
      ('operation_attempt', ARRAY['operation_attempt_pkey','operation_attempt_operation_generation_uq']::TEXT[]),
      ('payment_state_transition_audit', ARRAY['payment_state_transition_audit_pkey','payment_state_transition_audit_event_uq','payment_state_transition_audit_intent_idx']::TEXT[]),
      ('alert_outbox', ARRAY['alert_outbox_pkey','alert_outbox_dedupe_uq','alert_outbox_due_idx']::TEXT[]),
      ('worker_task', ARRAY['worker_task_pkey','worker_task_recover_uq','worker_task_due_idx']::TEXT[]),
      ('recovery_audit', ARRAY['recovery_audit_pkey','recovery_audit_evidence_ref_uq']::TEXT[])
    ) AS x(table_name, indexes)
  )
  SELECT array_agg(e.table_name || ':' || i.indexname)
    INTO v_bad
    FROM expected e
    CROSS JOIN LATERAL unnest(e.indexes) AS i(indexname)
   WHERE NOT EXISTS (
     SELECT 1 FROM pg_indexes pi
      WHERE pi.schemaname='public' AND pi.tablename=e.table_name AND pi.indexname=i.indexname
   );
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'PAY_EI_INDEX_FAIL: %', v_bad USING ERRCODE='55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
      JOIN pg_class c ON c.oid=i.indexrelid
      JOIN pg_class t ON t.oid=i.indrelid
      JOIN pg_namespace n ON n.oid=t.relnamespace
     WHERE n.nspname='public' AND t.relname='worker_task'
       AND c.relname='worker_task_recover_uq' AND i.indisunique AND i.indpred IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'PAY_EI_INDEX_FAIL: worker_task_recover_uq is not a partial unique index' USING ERRCODE='55000';
  END IF;
  RAISE NOTICE 'PAY_EI_INDEX_PASS: all expected indexes and partial unique index present';
END
$$;

DO $$
DECLARE
  v_bad TEXT[];
BEGIN
  SELECT array_agg(c.relname)
    INTO v_bad
    FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public'
     AND c.relname IN ('provider_event_inbox','event_conflict_record','payment_state',
                       'payment_operation','operation_control','operation_attempt',
                       'payment_state_transition_audit','alert_outbox','worker_task','recovery_audit')
     AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity);
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'PAY_EI_RLS_FAIL: ENABLE+FORCE missing on %', v_bad USING ERRCODE='55000';
  END IF;
  IF (SELECT count(*)::int FROM pg_policies WHERE schemaname='public'
       AND policyname LIKE 'pay_ei_%_isolation') < 10 THEN
    RAISE EXCEPTION 'PAY_EI_RLS_FAIL: fewer than 10 tenant isolation policies' USING ERRCODE='55000';
  END IF;
  RAISE NOTICE 'PAY_EI_RLS_PASS: 10 tables ENABLE+FORCE with tenant isolation policies';
END
$$;

DO $$
DECLARE
  v_sig TEXT;
  v_sigs TEXT[] := ARRAY[
    'public.gcos_pay_ei_list_unknown_operations()',
    'public.gcos_pay_ei_get_operation(TEXT)',
    'public.gcos_pay_ei_list_due_alerts(BIGINT, INTEGER)',
    'public.gcos_pay_ei_claim_alert(TEXT, TEXT, BIGINT, BIGINT)',
    'public.gcos_pay_ei_mark_alert_sent(TEXT, TEXT, INTEGER)',
    'public.gcos_pay_ei_mark_alert_failed(TEXT, TEXT, INTEGER, TEXT, INTEGER, BIGINT, BIGINT)',
    'public.gcos_pay_ei_list_due_tasks(BIGINT, INTEGER)',
    'public.gcos_pay_ei_claim_task(TEXT, TEXT, BIGINT, BIGINT)',
    'public.gcos_pay_ei_complete_task(TEXT, TEXT, INTEGER)',
    'public.gcos_pay_ei_fail_task(TEXT, TEXT, INTEGER, TEXT)',
    'public.gcos_pay_ei_reap_expired_tasks(BIGINT)'
  ];
  v_oid OID;
  v_owner TEXT;
  v_public_exec BOOLEAN;
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    v_oid := to_regprocedure(v_sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'PAY_EI_DEFINER_FAIL: missing signature %', v_sig USING ERRCODE='55000';
    END IF;
    SELECT o.rolname INTO v_owner
      FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner WHERE p.oid=v_oid;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=v_oid AND p.prosecdef)
       OR v_owner <> 'gcos_platform_definer_rls'
       OR NOT EXISTS (
         SELECT 1 FROM pg_proc p WHERE p.oid=v_oid
          AND p.proconfig = ARRAY['search_path=pg_catalog, public, pg_temp']
       )
       OR NOT has_function_privilege('gcos_app', v_oid, 'EXECUTE')
       OR has_function_privilege('gcos_test_app', v_oid, 'EXECUTE') THEN
      RAISE EXCEPTION 'PAY_EI_DEFINER_FAIL: owner/ACL/search_path mismatch for %', v_sig USING ERRCODE='55000';
    END IF;
    SELECT COALESCE(bool_or(a.grantee=0 AND a.privilege_type='EXECUTE'), FALSE)
      INTO v_public_exec
      FROM aclexplode(COALESCE((SELECT proacl FROM pg_proc WHERE oid=v_oid),
                               acldefault('f'::"char", (SELECT proowner FROM pg_proc WHERE oid=v_oid)))) a;
    IF v_public_exec THEN
      RAISE EXCEPTION 'PAY_EI_DEFINER_FAIL: PUBLIC EXECUTE on %', v_sig USING ERRCODE='55000';
    END IF;
  END LOOP;
  IF (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='public' AND p.prosecdef AND p.proname LIKE 'gcos_pay_ei_%') <> 11 THEN
    RAISE EXCEPTION 'PAY_EI_DEFINER_FAIL: expected exactly 11 PAY-EI DEFINER functions' USING ERRCODE='55000';
  END IF;
  IF (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='public' AND p.prosecdef AND p.proname NOT LIKE 'gcos_pay_ei_%') <> 27
     OR (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='public' AND p.prosecdef AND p.proname NOT LIKE 'gcos_pay_ei_%'
         AND has_function_privilege('gcos_app', p.oid, 'EXECUTE')) <> 21 THEN
    RAISE EXCEPTION 'PAY_EI_DEFINER_FAIL: original 27/21 DEFINER baseline drifted' USING ERRCODE='55000';
  END IF;
  RAISE NOTICE 'PAY_EI_DEFINER_PASS: 11 functions verified; original 27/21 baseline unchanged';
END
$$;

DO $$
DECLARE
  v_trigger TEXT;
  v_guard OID := to_regprocedure('public.gcos_pay_ei_append_only_guard()');
BEGIN
  IF v_guard IS NULL OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=v_guard AND p.prosecdef) THEN
    RAISE EXCEPTION 'PAY_EI_APPEND_ONLY_FAIL: guard missing or SECURITY DEFINER' USING ERRCODE='55000';
  END IF;
  FOREACH v_trigger IN ARRAY ARRAY[
    'pay_ei_provider_event_inbox_append_only',
    'pay_ei_event_conflict_record_append_only',
    'pay_ei_transition_audit_append_only',
    'pay_ei_recovery_audit_append_only'
  ]::TEXT[] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname=v_trigger AND NOT tgisinternal) THEN
      RAISE EXCEPTION 'PAY_EI_APPEND_ONLY_FAIL: missing trigger %', v_trigger USING ERRCODE='55000';
    END IF;
  END LOOP;
  RAISE NOTICE 'PAY_EI_APPEND_ONLY_PASS: 4 invoker-rights guards and triggers present';
END
$$;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'provider_event_inbox','event_conflict_record','payment_state','payment_operation',
    'operation_control','operation_attempt','payment_state_transition_audit',
    'alert_outbox','worker_task','recovery_audit'
  ]::TEXT[] LOOP
    IF NOT has_table_privilege('gcos_app', 'public.'||v_table, 'SELECT')
       OR NOT has_table_privilege('gcos_app', 'public.'||v_table, 'INSERT')
       OR has_table_privilege('gcos_test_app', 'public.'||v_table, 'SELECT')
       OR has_table_privilege('gcos_test_app', 'public.'||v_table, 'INSERT') THEN
      RAISE EXCEPTION 'PAY_EI_GRANT_FAIL: SELECT/INSERT ACL mismatch on %', v_table USING ERRCODE='55000';
    END IF;
    IF v_table IN ('provider_event_inbox','event_conflict_record',
                   'payment_state_transition_audit','recovery_audit')
       AND has_table_privilege('gcos_app', 'public.'||v_table, 'UPDATE') THEN
      RAISE EXCEPTION 'PAY_EI_GRANT_FAIL: gcos_app UPDATE granted on append-only %', v_table USING ERRCODE='55000';
    END IF;
  END LOOP;
  FOREACH v_table IN ARRAY ARRAY['payment_operation','alert_outbox','worker_task']::TEXT[] LOOP
    IF NOT has_table_privilege('gcos_platform_definer_rls', 'public.'||v_table, 'SELECT')
       OR NOT has_table_privilege('gcos_platform_definer_rls', 'public.'||v_table, 'UPDATE') THEN
      RAISE EXCEPTION 'PAY_EI_GRANT_FAIL: definer DML grant missing on %', v_table USING ERRCODE='55000';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PAY_EI_GRANT_FAIL: gcos_app is superuser or bypasses RLS' USING ERRCODE='55000';
  END IF;
  RAISE NOTICE 'PAY_EI_GRANT_PASS: least-privilege table ACLs verified';
END
$$;

COMMIT;
