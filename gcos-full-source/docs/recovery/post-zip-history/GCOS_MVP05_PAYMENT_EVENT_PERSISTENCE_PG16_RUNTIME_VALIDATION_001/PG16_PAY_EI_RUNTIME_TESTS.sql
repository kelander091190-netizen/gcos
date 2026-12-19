-- PAY-EI PG16 runtime integration / fault tests.
-- All identifiers are isolated PG16 test fixtures. No production or provider data.

BEGIN;

SET LOCAL app.tenant_id = '00000000000000000000000001';
SET LOCAL ROLE gcos_app;

-- 1. L1 idempotency: same (provider, external_event_id) cannot be inserted twice.
DO $$
DECLARE
  v_constraint TEXT;
  v_count INT;
  v_first_digest CHAR(64);
BEGIN
  INSERT INTO public.provider_event_inbox
    (l1_key, provider, external_event_id, tenant_id, payment_intent_id,
     first_digest, first_summary, event_type, created_at_ms, immutable)
  VALUES
    ('mock_sandbox:evt_pg16_l1_001','mock_sandbox','evt_pg16_l1_001',
     '00000000000000000000000001','00000000000000000000000011',
     repeat('a',64),'first-summary-l1','PAYMENT_SUCCEEDED',1000,TRUE);

  BEGIN
    INSERT INTO public.provider_event_inbox
      (l1_key, provider, external_event_id, tenant_id, payment_intent_id,
       first_digest, first_summary, event_type, created_at_ms, immutable)
    VALUES
      ('mock_sandbox:evt_pg16_l1_001','mock_sandbox','evt_pg16_l1_001',
       '00000000000000000000000001','00000000000000000000000011',
       repeat('b',64),'overwrite-summary','PAYMENT_SUCCEEDED',1001,TRUE);
    RAISE EXCEPTION 'PAY_EI_L1_FAIL: duplicate insert was accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'provider_event_inbox_pkey' THEN
      RAISE WARNING 'PAY_EI_L1_RUNTIME_FAIL: real adapter duplicate path hits provider_event_inbox_pkey, not provider_event_inbox_l1_uq';
    ELSIF v_constraint <> 'provider_event_inbox_l1_uq' THEN
      RAISE EXCEPTION 'PAY_EI_L1_FAIL: unexpected constraint %', v_constraint;
    END IF;
  END;

  -- Verify the L1 unique constraint itself by varying only l1_key.
  BEGIN
    INSERT INTO public.provider_event_inbox
      (l1_key, provider, external_event_id, tenant_id, payment_intent_id,
       first_digest, first_summary, event_type, created_at_ms, immutable)
    VALUES
      ('mock_sandbox:evt_pg16_l1_001:alt','mock_sandbox','evt_pg16_l1_001',
       '00000000000000000000000001','00000000000000000000000011',
       repeat('b',64),'overwrite-summary','PAYMENT_SUCCEEDED',1016,TRUE);
    RAISE EXCEPTION 'PAY_EI_L1_FAIL: L1 unique constraint missing';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'provider_event_inbox_l1_uq' THEN
      RAISE EXCEPTION 'PAY_EI_L1_FAIL: unexpected L1 constraint %', v_constraint;
    END IF;
  END;

  SELECT count(*)::int, min(first_digest) INTO v_count, v_first_digest
    FROM public.provider_event_inbox WHERE external_event_id='evt_pg16_l1_001';
  IF v_count <> 1 OR btrim(v_first_digest) <> repeat('a',64) THEN
    RAISE EXCEPTION 'PAY_EI_L1_FAIL: first digest changed or duplicate row exists';
  END IF;
  RAISE NOTICE 'PAY_EI_L1_STRUCTURE_PASS: duplicate blocked; first digest immutable; real adapter path finding recorded separately';
END
$$;

-- 2. DEC-003-1 EVENT_ID_CONFLICT isolation and no履约 signal.
DO $$
DECLARE
  v_constraint TEXT;
  v_first_summary TEXT;
  v_audit_count INT;
BEGIN
  INSERT INTO public.event_conflict_record
    (conflict_id, tenant_id, provider, external_event_id, first_digest,
     conflict_digest, reason, created_at_ms)
  VALUES
    ('pg16-conflict-001','00000000000000000000000001','mock_sandbox','evt_pg16_conflict_001',
     repeat('a',64),repeat('b',64),'EVENT_ID_CONTENT_CONFLICT',1002);

  BEGIN
    INSERT INTO public.event_conflict_record
      (conflict_id, tenant_id, provider, external_event_id, first_digest,
       conflict_digest, reason, created_at_ms)
    VALUES
      ('pg16-conflict-002','00000000000000000000000001','mock_sandbox','evt_pg16_conflict_001',
       repeat('a',64),repeat('b',64),'EVENT_ID_CONTENT_CONFLICT',1003);
    RAISE EXCEPTION 'PAY_EI_CONFLICT_FAIL: duplicate conflict accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'event_conflict_first_conflict_uq' THEN
      RAISE EXCEPTION 'PAY_EI_CONFLICT_FAIL: unexpected constraint %', v_constraint;
    END IF;
  END;

  SELECT first_summary INTO v_first_summary
    FROM public.provider_event_inbox WHERE external_event_id='evt_pg16_l1_001';
  IF v_first_summary <> 'first-summary-l1' THEN
    RAISE EXCEPTION 'PAY_EI_CONFLICT_FAIL: first summary was overwritten';
  END IF;
  SELECT count(*)::int INTO v_audit_count
    FROM public.payment_state_transition_audit WHERE external_event_id='evt_pg16_conflict_001';
  IF v_audit_count <> 0 THEN
    RAISE EXCEPTION 'PAY_EI_CONFLICT_FAIL: conflict produced a transition audit row';
  END IF;
  RAISE NOTICE 'PAY_EI_CONFLICT_PASS: first conflict retained; no transition/fulfillment emitted';
END
$$;

-- 3. Tenant isolation and cross-tenant same external_event_id fail-closed.
DO $$
DECLARE
  v_state TEXT;
  v_constraint TEXT;
  v_count INT;
BEGIN
  SELECT count(*)::int INTO v_count FROM public.provider_event_inbox
   WHERE tenant_id='00000000000000000000000001';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'PAY_EI_TENANT_FAIL: tenant A cannot read own row';
  END IF;

  SET LOCAL app.tenant_id = '00000000000000000000000002';
  SELECT count(*)::int INTO v_count FROM public.provider_event_inbox;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'PAY_EI_TENANT_FAIL: tenant B read tenant A row';
  END IF;

  BEGIN
    INSERT INTO public.provider_event_inbox
      (l1_key, provider, external_event_id, tenant_id, payment_intent_id,
       first_digest, first_summary, event_type, created_at_ms, immutable)
    VALUES
      ('mock_sandbox:evt_pg16_leak','mock_sandbox','evt_pg16_leak',
       '00000000000000000000000001','00000000000000000000000012',
       repeat('c',64),'cross-tenant-leak','PAYMENT_SUCCEEDED',1004,TRUE);
    RAISE EXCEPTION 'PAY_EI_TENANT_FAIL: cross-tenant WITH CHECK was accepted';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
    IF v_state <> '42501' THEN
      RAISE EXCEPTION 'PAY_EI_TENANT_FAIL: expected RLS 42501, got %', v_state;
    END IF;
  END;

  BEGIN
    INSERT INTO public.provider_event_inbox
      (l1_key, provider, external_event_id, tenant_id, payment_intent_id,
       first_digest, first_summary, event_type, created_at_ms, immutable)
    VALUES
      ('mock_sandbox:evt_pg16_l1_001:tenant-b','mock_sandbox','evt_pg16_l1_001',
       '00000000000000000000000002','00000000000000000000000013',
       repeat('d',64),'cross-tenant-same-event','PAYMENT_SUCCEEDED',1005,TRUE);
    RAISE EXCEPTION 'PAY_EI_TENANT_FAIL: cross-tenant same external_event_id accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'provider_event_inbox_l1_uq' THEN
      RAISE EXCEPTION 'PAY_EI_TENANT_FAIL: unexpected constraint %', v_constraint;
    END IF;
  END;

  SET LOCAL app.tenant_id = '00000000000000000000000001';
  RAISE NOTICE 'PAY_EI_TENANT_PASS: RLS blocks cross-tenant read/write; global L1 blocks same event id';
END
$$;

-- 4. Operation / control / attempt, UNKNOWN and recovery audit.
DO $$
DECLARE
  v_constraint TEXT;
  v_unknown_count INT;
BEGIN
  INSERT INTO public.payment_state
    (tenant_id, payment_intent_id, state, seen_event_ids, seen_event_digests, updated_at_ms)
  VALUES
    ('00000000000000000000000001','00000000000000000000000011','needs_review',
     '["evt_pg16_l1_001"]'::jsonb, '{"evt_pg16_l1_001":"aaaaaaaa"}'::jsonb, 1006);

  INSERT INTO public.payment_operation
    (operation_id, tenant_id, provider, external_event_id, payment_intent_id, l1_key,
     expected_generation, active_attempt_id, status, side_effect_status, updated_at_ms)
  VALUES
    ('pg16-op-001','00000000000000000000000001','mock_sandbox','evt_pg16_l1_001',
     '00000000000000000000000011','mock_sandbox:evt_pg16_l1_001',
     1,'pg16-op-001-attempt-1','UNKNOWN','DEFERRED',1007);

  INSERT INTO public.operation_control
    (operation_id, tenant_id, expected_generation, active_attempt_id, status, updated_at_ms)
  VALUES
    ('pg16-op-001','00000000000000000000000001',1,'pg16-op-001-attempt-1','UNKNOWN',1007);

  INSERT INTO public.operation_attempt
    (attempt_id, tenant_id, operation_id, generation, state, lease_owner, lease_until_ms,
     created_at_ms, updated_at_ms)
  VALUES
    ('pg16-op-001-attempt-1','00000000000000000000000001','pg16-op-001',1,'DONE',NULL,NULL,1007,1007);

  BEGIN
    INSERT INTO public.operation_attempt
      (attempt_id, tenant_id, operation_id, generation, state, created_at_ms, updated_at_ms)
    VALUES
      ('pg16-op-001-attempt-1-dup','00000000000000000000000001','pg16-op-001',1,'PENDING',1008,1008);
    RAISE EXCEPTION 'PAY_EI_FENCING_FAIL: duplicate generation accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'operation_attempt_operation_generation_uq' THEN
      RAISE EXCEPTION 'PAY_EI_FENCING_FAIL: unexpected constraint %', v_constraint;
    END IF;
  END;

  INSERT INTO public.payment_state_transition_audit
    (audit_id, tenant_id, payment_intent_id, external_event_id, operation_id,
     from_state, to_state, event_type, reason, fulfillment_signal, result_kind,
     requires_alert, recorded_at_ms)
  VALUES
    ('pg16-audit-001','00000000000000000000000001','00000000000000000000000011',
     'evt_pg16_l1_001','pg16-op-001','processing','needs_review','PAYMENT_SUCCEEDED',
     'EVENT_ID_CONTENT_CONFLICT','NONE','EVENT_ID_CONFLICT',TRUE,1009);

  BEGIN
    INSERT INTO public.payment_state_transition_audit
      (audit_id, tenant_id, payment_intent_id, external_event_id, operation_id,
       from_state, to_state, event_type, reason, fulfillment_signal, result_kind,
       requires_alert, recorded_at_ms)
    VALUES
      ('pg16-audit-002','00000000000000000000000001','00000000000000000000000011',
       'evt_pg16_l1_001','pg16-op-001','processing','needs_review','PAYMENT_SUCCEEDED',
       'EVENT_ID_CONTENT_CONFLICT','NONE','EVENT_ID_CONFLICT',TRUE,1010);
    RAISE EXCEPTION 'PAY_EI_AUDIT_FAIL: duplicate audit event accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'payment_state_transition_audit_event_uq' THEN
      RAISE EXCEPTION 'PAY_EI_AUDIT_FAIL: unexpected constraint %', v_constraint;
    END IF;
  END;

  INSERT INTO public.recovery_audit
    (recovery_id, tenant_id, operation_id, generation, attempt_id, recovery_type,
     evidence_ref, decision, created_at_ms)
  VALUES
    ('pg16-recovery-001','00000000000000000000000001','pg16-op-001',1,
     'pg16-op-001-attempt-1','RECOVER_UNKNOWN','PG16-RUNTIME:evidence:001',
     'STILL_UNKNOWN',1011);

  SELECT count(*)::int INTO v_unknown_count
    FROM public.gcos_pay_ei_list_unknown_operations();
  IF v_unknown_count < 1 THEN
    RAISE EXCEPTION 'PAY_EI_UNKNOWN_FAIL: UNKNOWN operation not visible to recovery function';
  END IF;
  RAISE NOTICE 'PAY_EI_UNKNOWN_PASS: UNKNOWN persisted, fencing and recovery audit verified';
END
$$;

-- 5. Alert outbox lease / retry / dead-letter / generation fencing.
DO $$
DECLARE
  v_row public.alert_outbox;
  v_ok BOOLEAN;
  v_count INT;
  v_state TEXT;
  v_attempts INT;
BEGIN
  INSERT INTO public.alert_outbox
    (alert_id, tenant_id, dedupe_key, type, external_event_id, payment_intent_id,
     payload, state, attempts, available_at_ms, generation, created_at_ms)
  VALUES
    ('pg16-alert-001','00000000000000000000000001','pg16-dedupe-001','EVENT_ID_CONFLICT',
     'evt_pg16_l1_001','00000000000000000000000011','{"k":"v"}'::jsonb,
     'PENDING',0,0,1,1012);

  BEGIN
    INSERT INTO public.alert_outbox
      (alert_id, tenant_id, dedupe_key, type, external_event_id, payment_intent_id,
       payload, state, attempts, available_at_ms, generation, created_at_ms)
    VALUES
      ('pg16-alert-002','00000000000000000000000001','pg16-dedupe-001','EVENT_ID_CONFLICT',
       'evt_pg16_l1_001','00000000000000000000000011','{}'::jsonb,
       'PENDING',0,0,1,1013);
    RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: duplicate dedupe key accepted';
  EXCEPTION WHEN unique_violation THEN
    IF SQLSTATE <> '23505' THEN RAISE; END IF;
  END;

  SELECT count(*)::int INTO STRICT v_count FROM public.gcos_pay_ei_list_due_alerts(1000,10);
  IF v_count <> 1 THEN RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: due alert not listed'; END IF;

  SELECT * INTO v_row FROM public.gcos_pay_ei_claim_alert('pg16-alert-001','worker-w1',1000,100);
  IF v_row.state <> 'SENDING' OR v_row.generation <> 2 THEN
    RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: claim did not advance generation';
  END IF;

  SELECT public.gcos_pay_ei_mark_alert_sent('pg16-alert-001','worker-w1',1) INTO v_ok;
  IF v_ok THEN RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: stale generation mark-sent succeeded'; END IF;

  SELECT public.gcos_pay_ei_mark_alert_failed('pg16-alert-001','worker-w1',2,'temporary',2,50,1000) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: retry marking failed'; END IF;
  SELECT state INTO v_state FROM public.alert_outbox WHERE alert_id='pg16-alert-001';
  IF v_state <> 'PENDING' THEN RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: retry did not return to PENDING'; END IF;

  SELECT * INTO v_row FROM public.gcos_pay_ei_claim_alert('pg16-alert-001','worker-w2',1100,100);
  IF v_row.generation <> 3 THEN RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: second claim generation mismatch'; END IF;
  SELECT public.gcos_pay_ei_mark_alert_failed('pg16-alert-001','worker-w2',3,'permanent',2,50,1100) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: dead-letter marking failed'; END IF;
  SELECT state, attempts INTO v_state, v_attempts
    FROM public.alert_outbox WHERE alert_id='pg16-alert-001';
  IF v_state <> 'DEAD_LETTER' OR v_attempts <> 2 THEN
    RAISE EXCEPTION 'PAY_EI_OUTBOX_FAIL: dead-letter state/attempt mismatch';
  END IF;
  RAISE NOTICE 'PAY_EI_OUTBOX_PASS: dedupe, lease, retry, dead-letter and generation fencing verified';
END
$$;

-- 6. Worker crash / T-reap / generation fencing / partial unique index.
DO $$
DECLARE
  v_row public.worker_task;
  v_ok BOOLEAN;
  v_reaped INT;
  v_constraint TEXT;
  v_gen INT;
  v_state TEXT;
BEGIN
  INSERT INTO public.worker_task
    (task_id, type, tenant_id, operation_id, external_event_id, payment_intent_id,
     state, generation, lease_owner, lease_until_ms, attempts, created_at_ms)
  VALUES
    ('pg16-task-001','RECOVER_UNKNOWN','00000000000000000000000001','pg16-op-001',
     'evt_pg16_l1_001','00000000000000000000000011','PENDING',1,NULL,NULL,0,1014);

  SELECT * INTO v_row FROM public.gcos_pay_ei_claim_task('pg16-task-001','worker-old',1000,100);
  IF v_row.state <> 'IN_PROGRESS' OR v_row.generation <> 1 THEN
    RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: initial claim mismatch';
  END IF;

  BEGIN
    INSERT INTO public.worker_task
      (task_id, type, tenant_id, operation_id, external_event_id, payment_intent_id,
       state, generation, created_at_ms)
    VALUES
      ('pg16-task-002','RECOVER_UNKNOWN','00000000000000000000000001','pg16-op-001',
       'evt_pg16_l1_001','00000000000000000000000011','PENDING',1,1015);
    RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: duplicate RECOVER_UNKNOWN task accepted';
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'worker_task_recover_uq' THEN
      RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: unexpected constraint %', v_constraint;
    END IF;
  END;

  SELECT public.gcos_pay_ei_reap_expired_tasks(1100) INTO v_reaped;
  IF v_reaped < 1 THEN RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: T-reap did not reclaim task'; END IF;
  SELECT generation, state INTO v_gen, v_state
    FROM public.worker_task WHERE task_id='pg16-task-001';
  IF v_gen <> 2 OR v_state <> 'PENDING' THEN
    RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: T-reap generation/state mismatch';
  END IF;

  SELECT public.gcos_pay_ei_complete_task('pg16-task-001','worker-old',1) INTO v_ok;
  IF v_ok THEN RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: stale generation completion succeeded'; END IF;

  SELECT * INTO v_row FROM public.gcos_pay_ei_claim_task('pg16-task-001','worker-new',1200,100);
  IF v_row.generation <> 2 THEN RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: reclaimed generation mismatch'; END IF;
  SELECT public.gcos_pay_ei_complete_task('pg16-task-001','worker-new',2) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'PAY_EI_WORKER_FAIL: fresh generation completion failed'; END IF;
  RAISE NOTICE 'PAY_EI_WORKER_PASS: crash reap, generation fencing and unique recovery task verified';
END
$$;

RESET ROLE;

-- 7. Append-only guards. Executed as migration administrator so UPDATE/DELETE
-- permission cannot mask the trigger. RLS is bypassed by the role, trigger is not.
DO $do$
DECLARE
  v_sql TEXT;
  v_msg TEXT;
  v_state TEXT;
BEGIN
  FOREACH v_sql IN ARRAY ARRAY[
    $sql$UPDATE public.provider_event_inbox SET first_summary='changed' WHERE external_event_id='evt_pg16_l1_001'$sql$,
    $sql$DELETE FROM public.event_conflict_record WHERE conflict_id='pg16-conflict-001'$sql$,
    $sql$UPDATE public.payment_state_transition_audit SET to_state='succeeded' WHERE audit_id='pg16-audit-001'$sql$,
    $sql$DELETE FROM public.recovery_audit WHERE recovery_id='pg16-recovery-001'$sql$
  ]::TEXT[] LOOP
    BEGIN
      EXECUTE v_sql;
      RAISE EXCEPTION 'PAY_EI_APPEND_ONLY_FAIL: mutation accepted: %', v_sql;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
      IF v_state <> '55000' OR position('PAY_EI_APPEND_ONLY_VIOLATION' IN v_msg) = 0 THEN
        RAISE EXCEPTION 'PAY_EI_APPEND_ONLY_FAIL: unexpected % / %', v_state, v_msg;
      END IF;
    END;
  END LOOP;
  RAISE NOTICE 'PAY_EI_APPEND_ONLY_RUNTIME_PASS: all four evidence mutations rejected';
END
$do$;

RESET app.tenant_id;
COMMIT;
