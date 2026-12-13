-- GCOS Phase32 / WG32-06 — ADM-006 feature flag persistence.
-- FILE CREATION — ISOLATED VERIFIED against gcos-migverify-pg16 / gcos_full_mig_verify_008.
-- NOT registered in the authoritative V2 ledger (seed only 0001-0022). Registration
-- requires independent written authorization; see
-- docs/internal-readiness/phase32/reports/LEDGER_REGISTRATION_PREP.md.
--
-- Scope: platform-governance configuration ONLY. No tenant business data, no
-- funds, no payment/PAY-SM semantics, no frozen guard change.
--
-- Tables (three, explicit non-reuse):
--   public.platform_feature_flag        mutable HEAD + optimistic-lock version
--   public.platform_feature_flag_scope  five-dimension targeting per version
--   public.platform_feature_flag_event  append-only immutable history
--
-- Security invariants:
--   * All three tables ENABLE + FORCE RLS. PLATFORM rows are invisible by
--     default: visibility requires BOTH transaction-local GUCs
--       app.platform_ops_scope = '1' AND app.platform_actor_id = <server-set>
--     mirroring the fail-closed platform-review pattern of 0048. A tenant-dimension
--     row is additionally visible to its owning tenant via gcos_tenant_id().
--   * default_enabled is CONSTRAINT-enforced FALSE: dangerous capabilities are
--     always OFF until a maker-checker + MFA approved mutation enables them.
--   * version is monotonic; commit() uses UPDATE ... WHERE version = expected
--     as the optimistic-lock gate (no read-then-write race).
--   * append-only event table guarded by gcos_phase1_append_only_guard() (0030).
--   * gcos_app has NO DELETE grant anywhere; NOSUPERUSER NOBYPASSRLS (0001).
--   * PLATFORM_SRE is added to the platform_role_name enum with the minimal
--     permission set required to administer flags (platform:role:manage).
--
-- Dependencies: 0001 (gcos_tenant_id), 0007 (platform_role_name enum +
--   gcos_platform_role_permissions), 0030 (append-only guard), 0032 (ops_audit_entry).
-- Down: 0050_phase32_feature_flag.down.sql (strict reverse where possible).
-- Execution policy: isolated PG16 only; production execution NOT authorized.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. PLATFORM_SRE platform role (additive enum value, never remove in DOWN).
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  ALTER TYPE public.platform_role_name ADD VALUE IF NOT EXISTS 'PLATFORM_SRE';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Preserve 0007's four frozen role branches byte-for-byte in behaviour and add
-- only the SRE branch. SRE receives the minimum bit required for ADM-006 writes.
-- The new enum value cannot be referenced as a literal in the SAME transaction
-- that adds it (PG16: "unsafe use of new value"). Compare on p_role::text so the
-- function body is independent of enum-label visibility within this migration.
CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role::text
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:order:read']
    WHEN 'PLATFORM_SRE' THEN ARRAY[
      'platform:dashboard:read','platform:role:manage']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

-- ---------------------------------------------------------------------------
-- 2. platform_feature_flag — mutable HEAD, one row per (key, version).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_feature_flag (
  id             CHAR(26) PRIMARY KEY,
  key            TEXT NOT NULL CHECK (key ~ '^[a-z0-9_.:-]{1,128}$'),
  description    TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 500),
  module         TEXT NOT NULL CHECK (module IN
                 ('CHECKOUT','PAYMENT','PROVIDER','FEE','WEBSITE','ONBOARDING','OPS')),
  kind           TEXT NOT NULL CHECK (kind IN ('BOOLEAN','ROLLOUT_PERCENT','KILL_SWITCH')),
  default_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (default_enabled = FALSE),
  state          TEXT NOT NULL CHECK (state IN
                 ('DRAFT','PENDING_APPROVAL','ENABLED','DISABLED','ARCHIVED')),
  version        INTEGER NOT NULL CHECK (version >= 1),
  effective_from TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by     TEXT NOT NULL,
  updated_by     TEXT NOT NULL,
  submitted_by   TEXT,
  approved_by    TEXT,
  approved_role  TEXT,
  approved_at    TIMESTAMPTZ,
  CONSTRAINT platform_feature_flag_key_version_uq UNIQUE (key, version),
  CONSTRAINT platform_feature_flag_id_version_uq UNIQUE (id, version),
  CONSTRAINT platform_feature_flag_dates_chk
    CHECK (expires_at IS NULL OR effective_from IS NULL OR expires_at > effective_from),
  CONSTRAINT platform_feature_flag_approval_chk
    CHECK ((state = 'PENDING_APPROVAL') = (submitted_by IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS platform_feature_flag_key_head_idx
  ON public.platform_feature_flag (key, version DESC);
CREATE INDEX IF NOT EXISTS platform_feature_flag_module_state_idx
  ON public.platform_feature_flag (module, state, version DESC);

COMMENT ON TABLE public.platform_feature_flag IS
  'ADM-006 feature flag HEAD/history. default_enabled is constraint-enforced FALSE; every committed mutation increments version.';

-- ---------------------------------------------------------------------------
-- 3. platform_feature_flag_scope — five-dimension targeting per flag version.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_feature_flag_scope (
  id              CHAR(26) PRIMARY KEY,
  flag_id         CHAR(26) NOT NULL REFERENCES public.platform_feature_flag(id),
  flag_version    INTEGER NOT NULL CHECK (flag_version >= 1),
  environment     TEXT CHECK (environment IN ('development','preproduction','production')),
  country_code    TEXT CHECK (country_code ~ '^[A-Z]{2}$'),
  tenant_id       CHAR(26),
  provider_code   TEXT CHECK (provider_code IS NULL OR length(provider_code) BETWEEN 1 AND 64),
  module          TEXT CHECK (module IN
                   ('CHECKOUT','PAYMENT','PROVIDER','FEE','WEBSITE','ONBOARDING','OPS')),
  enabled         BOOLEAN NOT NULL,
  rollout_percent INTEGER CHECK (rollout_percent IS NULL OR rollout_percent BETWEEN 0 AND 100),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT platform_feature_flag_scope_flag_fk
    FOREIGN KEY (flag_id, flag_version)
    REFERENCES public.platform_feature_flag (id, version),
  CONSTRAINT platform_feature_flag_scope_dedupe_uq UNIQUE NULLS NOT DISTINCT
    (flag_id, flag_version, environment, country_code, tenant_id, provider_code, module)
);
CREATE INDEX IF NOT EXISTS platform_feature_flag_scope_flag_idx
  ON public.platform_feature_flag_scope (flag_id, flag_version);

COMMENT ON TABLE public.platform_feature_flag_scope IS
  'ADM-006 five-dimension scope (environment/country/tenant/provider/module). NULL dimension means wildcard; most specific match wins.';

-- ---------------------------------------------------------------------------
-- 4. platform_feature_flag_event — append-only immutable history.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_feature_flag_event (
  id            CHAR(26) PRIMARY KEY,
  flag_id       CHAR(26) NOT NULL REFERENCES public.platform_feature_flag(id),
  flag_version  INTEGER NOT NULL CHECK (flag_version >= 1),
  event         TEXT NOT NULL CHECK (event IN
                 ('CREATE','SUBMIT','APPROVE','REJECT','ENABLE','DISABLE',
                  'ROLLBACK','ARCHIVE','EVALUATE')),
  from_state    TEXT NOT NULL CHECK (from_state IN
                 ('DRAFT','PENDING_APPROVAL','ENABLED','DISABLED','ARCHIVED')),
  to_state      TEXT NOT NULL CHECK (to_state IN
                 ('DRAFT','PENDING_APPROVAL','ENABLED','DISABLED','ARCHIVED')),
  actor_id      TEXT NOT NULL,
  actor_role    TEXT NOT NULL,
  approver_id   TEXT,
  approver_role TEXT,
  reason        TEXT NOT NULL,
  evidence_ref  TEXT,
  request_id    CHAR(26) NOT NULL,
  occurred_at   TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_feature_flag_event_flag_idx
  ON public.platform_feature_flag_event (flag_id, occurred_at DESC);

CREATE TRIGGER platform_feature_flag_event_append_only
  BEFORE UPDATE OR DELETE ON public.platform_feature_flag_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.platform_feature_flag_event IS
  'Append-only ADM-006 audit history. INSERT/SELECT only for gcos_app; update/delete blocked by trigger.';

-- ---------------------------------------------------------------------------
-- 5. RLS — ENABLE + FORCE with fail-closed PLATFORM scope branch.
-- ---------------------------------------------------------------------------
ALTER TABLE public.platform_feature_flag ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_feature_flag FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_feature_flag_scope_isolation ON public.platform_feature_flag;
CREATE POLICY platform_feature_flag_scope_isolation ON public.platform_feature_flag
  USING (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  );

ALTER TABLE public.platform_feature_flag_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_feature_flag_scope FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_feature_flag_scope_scope_isolation ON public.platform_feature_flag_scope;
CREATE POLICY platform_feature_flag_scope_scope_isolation ON public.platform_feature_flag_scope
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

ALTER TABLE public.platform_feature_flag_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_feature_flag_event FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS platform_feature_flag_event_scope_isolation ON public.platform_feature_flag_event;
CREATE POLICY platform_feature_flag_event_scope_isolation ON public.platform_feature_flag_event
  USING (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  );

-- ---------------------------------------------------------------------------
-- 6. Ops six-port durable support: PlatformAdmin users/settings projection.
--    Required so the PlatformAdminRepositoryPort has a genuine durable adapter
--    (no in-memory fallback) when OPS_PERSISTENCE_MODE=postgres. This is a
--    platform-governance table (no tenant_id), gated by the same fail-closed
--    platform GUCs. It does NOT grant gcos_app direct access to frozen 0007
--    platform_role / platform_session (which remain DEFINER-only).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_platform_user (
  id           TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 128),
  email        TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  role         TEXT NOT NULL CHECK (role IN
                 ('PLATFORM_OWNER','PLATFORM_ADMIN','PLATFORM_SUPPORT',
                  'PLATFORM_VIEWER','PLATFORM_SRE')),
  status       TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ops_platform_user_status_idx
  ON public.ops_platform_user (status) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.ops_platform_setting (
  key        TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 128),
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL
);

ALTER TABLE public.ops_platform_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_platform_user FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_platform_user_scope_isolation ON public.ops_platform_user;
CREATE POLICY ops_platform_user_scope_isolation ON public.ops_platform_user
  USING (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  );

ALTER TABLE public.ops_platform_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_platform_setting FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_platform_setting_scope_isolation ON public.ops_platform_setting;
CREATE POLICY ops_platform_setting_scope_isolation ON public.ops_platform_setting
  USING (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  )
  WITH CHECK (
    current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
  );

-- ---------------------------------------------------------------------------
-- 7. Least-privilege grants. No DELETE; append-only event trigger guards writes.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.platform_feature_flag,
              public.platform_feature_flag_scope,
              public.platform_feature_flag_event,
              public.ops_platform_user,
              public.ops_platform_setting FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.platform_feature_flag,
              public.platform_feature_flag_scope,
              public.platform_feature_flag_event,
              public.ops_platform_user,
              public.ops_platform_setting FROM gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.platform_feature_flag,
                                public.platform_feature_flag_scope,
                                public.ops_platform_user,
                                public.ops_platform_setting TO gcos_app;
GRANT SELECT, INSERT ON public.platform_feature_flag_event TO gcos_app;

COMMIT;
