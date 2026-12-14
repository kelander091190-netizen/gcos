-- GCOS Phase36 / A组 — 0054 Provider Webhook Audit persistence.
-- FILE CREATION ONLY — ISOLATED PG16 VERIFIED — NOT registered in the
-- authoritative V2 migration ledger (Phase B registration = NOT AUTHORIZED,
-- BLOCKED_AUTH). NO production execution. No real Provider, no funds, no real
-- identity data. All seeded rows are SYNTHETIC.
--
-- Scope: append-only audit trail for EVERY provider webhook intake attempt —
-- including rejected signatures and unresolved tenants (tenant_id NULL). This
-- is an OBSERVATION/audit record, NEVER authoritative money/payout evidence.
-- It is intentionally a SEPARATE table from 0036 provider_webhook_event (which
-- holds only signature-verified events and is the dedupe authority). Do NOT
-- merge the two: the audit table must be able to record failures that 0036
-- deliberately refuses to store.
--
-- Security invariants:
--   * ENABLE + FORCE RLS. Visibility:
--       - tenant branch: tenant_id IS NOT NULL AND tenant_id = gcos_tenant_id()
--       - platform branch (fail-closed dual GUC): app.platform_ops_scope='1'
--         AND a non-empty app.platform_actor_id.
--     Rows with tenant_id NULL (rejected/unresolved) are visible ONLY via the
--     platform dual-GUC branch. Same predicate for USING and WITH CHECK.
--   * append-only: BEFORE UPDATE OR DELETE trigger via 0030 guard. gcos_app
--     has SELECT+INSERT only, NO UPDATE/DELETE, NO BYPASSRLS.
--   * APPEND-ONLY MULTI-ROW SEMANTICS: the audit log records EVERY intake
--     attempt. A replayed event legitimately produces TWO rows — the first
--     RECORDED_PENDING_REVIEW and the second DUPLICATE_SUPPRESSED. There is
--     deliberately NO UNIQUE constraint on (provider_id, provider_event_id):
--     event-level dedupe belongs ONLY to 0036 provider_webhook_event. Each row
--     is distinguished by its own ULID primary key. The adapter always INSERTs
--     (no ON CONFLICT) so the audit chain is never silently collapsed.
--   * authoritative is CONSTRAINT-enforced FALSE; payload stores only a SHA-256
--     digest, never raw Provider payload / secrets / PII.
--
-- Dependencies: 0001 (gcos_tenant_id, gcos_app role, tenant table),
--   0030 (gcos_phase1_append_only_guard).
-- Down: 0054_phase36_webhook_audit.down.sql (strict reverse).
-- Execution policy: isolated PG16 only; production execution NOT authorized.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. provider_webhook_audit — append-only per-attempt audit record
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provider_webhook_audit (
  id                          CHAR(26) PRIMARY KEY,
  provider_id                 TEXT NOT NULL
    CHECK (provider_id ~ '^[a-z0-9_.-]{1,64}$'),
  provider_event_id           TEXT NOT NULL
    CHECK (length(provider_event_id) BETWEEN 1 AND 512),
  event_type                  TEXT NOT NULL
    CHECK (length(event_type) BETWEEN 1 AND 128),
  tenant_id                   CHAR(26),
  signature_verified          BOOLEAN NOT NULL,
  duplicate                   BOOLEAN NOT NULL,
  processing_status           TEXT NOT NULL CHECK (processing_status IN
    ('SIGNATURE_REJECTED','TENANT_UNRESOLVED','RECORDED_PENDING_REVIEW',
     'DUPLICATE_SUPPRESSED')),
  associated_payment_reference TEXT,
  payload_sha256              CHAR(64) NOT NULL
    CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  authoritative               BOOLEAN NOT NULL DEFAULT FALSE
    CHECK (authoritative = FALSE),
  observed_at                 TIMESTAMPTZ NOT NULL,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Non-unique index: multiple audit rows per (provider_id, provider_event_id)
-- are expected and required (initial record + replay/suppression records).
CREATE INDEX IF NOT EXISTS provider_webhook_audit_tenant_idx
  ON public.provider_webhook_audit (tenant_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS provider_webhook_audit_event_idx
  ON public.provider_webhook_audit (provider_id, provider_event_id, created_at);

COMMENT ON TABLE public.provider_webhook_audit IS
  'Append-only provider webhook intake audit. OBSERVATION_ONLY, authoritative=FALSE constraint. Tenant + fail-closed dual-GUC platform RLS. Separate from 0036 provider_webhook_event.';

-- ---------------------------------------------------------------------------
-- 2. append-only guard (UPDATE/DELETE refused)
-- ---------------------------------------------------------------------------
CREATE TRIGGER provider_webhook_audit_append_only
  BEFORE UPDATE OR DELETE ON public.provider_webhook_audit
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

-- ---------------------------------------------------------------------------
-- 3. RLS — ENABLE + FORCE with tenant branch + fail-closed platform dual-GUC
-- ---------------------------------------------------------------------------
ALTER TABLE public.provider_webhook_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_webhook_audit FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS provider_webhook_audit_scope_isolation ON public.provider_webhook_audit;
CREATE POLICY provider_webhook_audit_scope_isolation ON public.provider_webhook_audit
  USING (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR (
      current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  )
  WITH CHECK (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR (
      current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Least-privilege grants — append-only, no UPDATE/DELETE for gcos_app
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.provider_webhook_audit FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.provider_webhook_audit FROM gcos_app;
GRANT SELECT, INSERT ON public.provider_webhook_audit TO gcos_app;

COMMIT;
