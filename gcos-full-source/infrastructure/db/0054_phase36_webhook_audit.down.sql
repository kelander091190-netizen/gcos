-- GCOS Phase36 / A组 — 0054 DOWN — strict reverse of
-- 0054_phase36_webhook_audit.sql.
--
-- Only for isolated scratch databases; never run on production or any database
-- holding live webhook audit data. Drops the append-only trigger, policy,
-- grants and table. No payment/refund/frozen object is referenced. After this
-- DOWN the schema is byte-equivalent to its pre-0054 state (verify-clean).
--
-- NOTE: dropping the table discards audit rows by design in a scratch DB only.

BEGIN;

DROP TRIGGER IF EXISTS provider_webhook_audit_append_only
  ON public.provider_webhook_audit;
DROP POLICY IF EXISTS provider_webhook_audit_scope_isolation
  ON public.provider_webhook_audit;

REVOKE ALL ON public.provider_webhook_audit FROM gcos_app;
REVOKE ALL ON public.provider_webhook_audit FROM gcos_test_app;
REVOKE ALL ON public.provider_webhook_audit FROM PUBLIC;

DROP TABLE IF EXISTS public.provider_webhook_audit;

COMMIT;
