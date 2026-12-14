-- GCOS Phase31 0048 UP — ops_task + append-only ops_task_event.
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Explicit non-reuse declaration:
--   This migration DOES NOT reuse, rename, alter, read or write the payment
--   domain table public.worker_task created by frozen 0023_payment_event_intake
--   (types RECOVER_UNKNOWN/FULFILLMENT, states PENDING/IN_PROGRESS/DONE,
--   generation/lease/idempotency semantics). ops_task is an INDEPENDENT ops
--   work-tracking table with no payment, refund, ledger, settlement or money
--   semantics. No payment status machine is touched.
--
-- Scope discipline:
--   * Additive to 0001-0047. No frozen migration (0006/0013/0014/0014a/0015/
--     0023/0028/0030/0042/0043/0044/0045/0046/0047) is modified.
--   * tenant_id exists on BOTH tables and is nullable ONLY for PLATFORM-scope
--     rows. A CHECK enforces scope/tenant consistency: TENANT => tenant_id NOT
--     NULL; PLATFORM => tenant_id IS NULL.
--   * RLS is ENABLE + FORCE with a scope branch:
--       TENANT   rows require tenant_id = public.gcos_tenant_id();
--       PLATFORM rows require BOTH transaction-local GUCs
--         app.platform_ops_scope = '1' AND app.platform_actor_id = <server-set>,
--         mirroring the fail-closed platform-review pattern of 0028.
--     With no GUCs set (default) PLATFORM rows are invisible: fail closed.
--   * IDENTITY_ENTITY_ALIGNMENT_POLICY_001: identity belongs to the Identity
--     domain. created_by_ref / assignee_ref / actor_ref reference the existing
--     identity primary key public.app_user(id) (0001). No identity_account or
--     identity_entity table is created in the merchant/ops domain.
--
-- Tables / RLS:
--   * ops_task       — mutable state; SELECT/INSERT/UPDATE, no DELETE.
--   * ops_task_event — append-only history; SELECT/INSERT only, guarded by
--                      public.gcos_phase1_append_only_guard() from 0030.
--
-- Dependencies: 0001 (tenant, app_user, gcos_tenant_id),
--               0030 (gcos_phase1_append_only_guard trigger function).
-- Down: 0048_phase31_ops_task.down.sql (strict reverse).
-- Execution policy: file creation only; NOT applied to any isolated database.
--   data-integrity-impl performs isolated PG16 Up/Down + RLS verification.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. ops_task (independent from payment worker_task)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_task (
  id             CHAR(26) PRIMARY KEY,
  tenant_id      CHAR(26) REFERENCES public.tenant(id),
  scope          TEXT NOT NULL CHECK (scope IN ('PLATFORM','TENANT')),
  task_type      TEXT NOT NULL CHECK (task_type ~ '^[a-z][a-z0-9_.:-]{1,63}$'),
  title          TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  state          TEXT NOT NULL DEFAULT 'OPEN'
                 CHECK (state IN ('OPEN','ASSIGNED','IN_PROGRESS','DONE','CANCELLED')),
  priority       TEXT NOT NULL DEFAULT 'NORMAL'
                 CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  created_by_ref CHAR(26) NOT NULL REFERENCES public.app_user(id),
  assignee_ref   CHAR(26) REFERENCES public.app_user(id),
  payload        JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(payload) = 'object'),
  due_at         TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ops_task_id_scope_uq UNIQUE (id, scope),
  CONSTRAINT ops_task_scope_tenant_chk CHECK (
    (scope = 'TENANT'  AND tenant_id IS NOT NULL) OR
    (scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS ops_task_tenant_state_idx
  ON public.ops_task (tenant_id, state, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_task_platform_state_idx
  ON public.ops_task (state, created_at DESC) WHERE scope = 'PLATFORM';
CREATE INDEX IF NOT EXISTS ops_task_assignee_idx
  ON public.ops_task (assignee_ref, state) WHERE assignee_ref IS NOT NULL;

COMMENT ON TABLE public.ops_task IS
  'Independent ops work tracking. NOT the payment-domain worker_task (0023): no payment/refund/ledger state machine or money fields.';
COMMENT ON COLUMN public.ops_task.tenant_id IS
  'NULL iff scope = PLATFORM; tenant rows must carry a real tenant_id.';

-- ---------------------------------------------------------------------------
-- 2. ops_task_event (append-only history; mirror scope/tenant from task)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_task_event (
  id          CHAR(26) PRIMARY KEY,
  tenant_id   CHAR(26) REFERENCES public.tenant(id),
  scope       TEXT NOT NULL CHECK (scope IN ('PLATFORM','TENANT')),
  task_id     CHAR(26) NOT NULL,
  event       TEXT NOT NULL
              CHECK (event IN ('CREATE','ASSIGN','UNASSIGN','START','COMPLETE','CANCEL','COMMENT')),
  from_state  TEXT CHECK (from_state IS NULL OR from_state IN
               ('OPEN','ASSIGNED','IN_PROGRESS','DONE','CANCELLED')),
  to_state    TEXT NOT NULL
              CHECK (to_state IN ('OPEN','ASSIGNED','IN_PROGRESS','DONE','CANCELLED')),
  actor_ref   CHAR(26) NOT NULL REFERENCES public.app_user(id),
  note        TEXT,
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ops_task_event_id_scope_uq UNIQUE (id, scope),
  CONSTRAINT ops_task_event_scope_tenant_chk CHECK (
    (scope = 'TENANT'  AND tenant_id IS NOT NULL) OR
    (scope = 'PLATFORM' AND tenant_id IS NULL)
  ),
  CONSTRAINT ops_task_event_task_fk FOREIGN KEY (task_id, scope)
    REFERENCES public.ops_task (id, scope)
);

CREATE INDEX IF NOT EXISTS ops_task_event_tenant_idx
  ON public.ops_task_event (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ops_task_event_task_idx
  ON public.ops_task_event (task_id, occurred_at);

CREATE TRIGGER ops_task_event_append_only
  BEFORE UPDATE OR DELETE ON public.ops_task_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.ops_task_event IS
  'Append-only ops task history. SELECT/INSERT only for gcos_app; no UPDATE/DELETE grant.';

-- ---------------------------------------------------------------------------
-- 3. RLS — ENABLE + FORCE with tenant / fail-closed platform scope branch
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_task FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_task_scope_isolation ON public.ops_task;
CREATE POLICY ops_task_scope_isolation ON public.ops_task
  USING (
    (scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
    OR
    (scope = 'PLATFORM'
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
    OR
    (scope = 'PLATFORM'
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

ALTER TABLE public.ops_task_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_task_event FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_task_event_scope_isolation ON public.ops_task_event;
CREATE POLICY ops_task_event_scope_isolation ON public.ops_task_event
  USING (
    (scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
    OR
    (scope = 'PLATFORM'
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
    OR
    (scope = 'PLATFORM'
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

-- ---------------------------------------------------------------------------
-- 4. Least-privilege grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.ops_task FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.ops_task_event FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.ops_task FROM gcos_app;
REVOKE ALL ON public.ops_task_event FROM gcos_app;

GRANT SELECT, INSERT, UPDATE ON public.ops_task TO gcos_app;
GRANT SELECT, INSERT ON public.ops_task_event TO gcos_app;

COMMIT;
