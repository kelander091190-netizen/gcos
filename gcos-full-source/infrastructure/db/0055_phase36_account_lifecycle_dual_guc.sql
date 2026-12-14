-- GCOS Phase36 / A组 — 0055 AccountLifecycle RLS dual-GUC convergence.
-- FILE CREATION ONLY — ISOLATED PG16 VERIFIED — NOT registered in the
-- authoritative V2 migration ledger (Phase B registration = NOT AUTHORIZED,
-- BLOCKED_AUTH). NO production execution. No real identity data. No frozen
-- migration is rewritten: this is a NEW migration that re-asserts only the
-- two 0032 account_lifecycle* RLS policies with a converged, fail-closed
-- dual-GUC predicate. Table shape, grants and all other 0032 objects are
-- untouched.
--
-- Why: 0032's platform escape hatch is the single GUC app.platform_context='1',
-- which is weaker than the fail-closed dual-GUC standard established by
-- 0050/0052 (app.platform_ops_scope='1' AND non-empty app.platform_actor_id).
-- The tenant branch is also tightened so a tenant row requires BOTH the
-- tenant AND user GUCs, matching PostgresAccountLifecycleStore.tx() which now
-- binds app.tenant_id + app.user_id via SET LOCAL in one transaction.
--
-- Converged policy (same for USING and WITH CHECK):
--   (tenant_id = gcos_tenant_id() AND user_id = gcos_user_id())
--   OR (app.platform_ops_scope='1' AND app.platform_actor_id non-empty)
-- No GUC -> 0 rows; tenant only / user only -> 0 rows; both -> tenant rows;
-- platform requires BOTH scope+actor -> fail closed.
--
-- Callers: the two legacy app.platform_context setters in source query only
-- mfa_recovery_request / ops_* tables, NEVER account_lifecycle, so removing
-- that single-GUC backdoor here does not break a runtime path.
--
-- Dependencies: 0001 (gcos_tenant_id, gcos_user_id), 0032 (tables + grants).
-- Down: 0055_phase36_account_lifecycle_dual_guc.down.sql (restores 0032 policy).
-- Execution policy: isolated PG16 only; production execution NOT authorized.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. account_lifecycle — converged dual-GUC tenant + platform predicate
-- ---------------------------------------------------------------------------
ALTER TABLE public.account_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_lifecycle_tenant_isolation ON public.account_lifecycle;
CREATE POLICY account_lifecycle_tenant_isolation ON public.account_lifecycle
  USING (
    (tenant_id = public.gcos_tenant_id() AND user_id = public.gcos_user_id())
    OR (
      current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  )
  WITH CHECK (
    (tenant_id = public.gcos_tenant_id() AND user_id = public.gcos_user_id())
    OR (
      current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  );

-- ---------------------------------------------------------------------------
-- 2. account_lifecycle_audit — identical converged predicate
-- ---------------------------------------------------------------------------
ALTER TABLE public.account_lifecycle_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle_audit FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit;
CREATE POLICY account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit
  USING (
    (tenant_id = public.gcos_tenant_id() AND user_id = public.gcos_user_id())
    OR (
      current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  )
  WITH CHECK (
    (tenant_id = public.gcos_tenant_id() AND user_id = public.gcos_user_id())
    OR (
      current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  );

COMMIT;
