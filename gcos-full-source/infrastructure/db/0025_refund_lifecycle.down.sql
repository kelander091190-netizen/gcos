-- GCOS MVP-05 · 0025 refund_lifecycle — DOWN (fail-closed)
--
-- Authority: GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001
--
-- This DOWN is intentionally fail-closed: it refuses to proceed if ANY refund
-- domain table contains a row. It never deletes refund/audit/transition/evidence
-- history to force a pass. Only a truly empty refund domain may be removed.
-- Dedicated roles are preserved (not dropped) to avoid affecting other databases.

BEGIN;

DO $$
DECLARE
  v_counts TEXT := '';
  v_total  BIGINT := 0;
  c RECORD;
BEGIN
  FOR c IN
    SELECT tablename FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename IN (
         'refund_request','refund_status_transition','refund_evidence_identity',
         'entitlement_revoke_task','refund_audit_log','refund_allowed_transition')
     ORDER BY tablename
  LOOP
    IF c.tablename = 'refund_allowed_transition' THEN
      -- metadata seed table is expected to be non-empty; it is not business data.
      CONTINUE;
    END IF;
    EXECUTE format('SELECT count(*) FROM public.%I', c.tablename) INTO v_total;
    IF v_total > 0 THEN
      v_counts := v_counts || format('%s=%s ', c.tablename, v_total);
    END IF;
  END LOOP;

  IF length(v_counts) > 0 THEN
    RAISE EXCEPTION 'REFUND_DOWN_REFUSED_NONEMPTY: %', trim(v_counts)
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- Strict reverse order: functions -> triggers -> policies -> tables -> helpers.
DROP FUNCTION IF EXISTS public.gcos_refund_finish_revoke_task(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_claim_revoke_task(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_get_revoke_task(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_ensure_revoke_task(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_platform_list(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_platform_get(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_list_refunds_by_buyer(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_resolve_refund_tenant(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_resolve_order_tenant(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_list_by_buyer(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_list_by_tenant(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_get_audits(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_get(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_get_by_request_idem(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_find_evidence(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_get_first_evidence(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_append_audit(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_record_evidence(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_update_metadata(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_transition(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_insert_request(JSONB);
DROP FUNCTION IF EXISTS public.gcos_refund_load_order_context(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_occupancy(TEXT, TEXT);

DROP TRIGGER IF EXISTS trg_refund_transition_immutable ON public.refund_status_transition;
DROP TRIGGER IF EXISTS trg_refund_audit_immutable ON public.refund_audit_log;
DROP TRIGGER IF EXISTS trg_refund_evidence_identity_immutable ON public.refund_evidence_identity;
DROP FUNCTION IF EXISTS public.gcos_refund_immutable_guard();

DROP POLICY IF EXISTS refund_request_tenant_isolation ON public.refund_request;
DROP POLICY IF EXISTS refund_status_transition_tenant_isolation ON public.refund_status_transition;
DROP POLICY IF EXISTS refund_evidence_identity_tenant_isolation ON public.refund_evidence_identity;
DROP POLICY IF EXISTS entitlement_revoke_task_tenant_isolation ON public.entitlement_revoke_task;
DROP POLICY IF EXISTS refund_audit_log_tenant_isolation ON public.refund_audit_log;
DROP POLICY IF EXISTS refund_allowed_transition_read ON public.refund_allowed_transition;

DROP TABLE IF EXISTS public.entitlement_revoke_task;
DROP TABLE IF EXISTS public.refund_audit_log;
DROP TABLE IF EXISTS public.refund_status_transition;
DROP TABLE IF EXISTS public.refund_evidence_identity;
DROP TABLE IF EXISTS public.refund_request;
DROP TABLE IF EXISTS public.refund_allowed_transition;

DROP FUNCTION IF EXISTS public.gcos_refund_assert_ulid(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_assert_tenant(TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_platform_visible();

-- Roles are intentionally preserved (no DROP ROLE).

COMMIT;
