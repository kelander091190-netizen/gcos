-- GCOS Phase31 0049 UP — merchant operating configuration.
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Scope discipline:
--   * Additive to 0001-0048. No frozen migration (0006/0013/0014/0014a/0015/
--     0023/0028/0030/0042/0043/0044/0045/0046/0047/0048) is modified.
--   * One configuration document per tenant: tenant_id is the PRIMARY KEY and
--     also the RLS boundary. JSONB document is opaque to the DB (object only);
--     no money amount, payment state or ledger field is introduced.
--   * version is an application-managed optimistic lock: the writer MUST use
--     UPDATE ... SET config = $1, version = version + 1, updated_by = $2,
--     updated_at = now() WHERE tenant_id = $3 AND version = $expected AND
--     assert one affected row. No trigger silently bumps version.
--   * IDENTITY_ENTITY_ALIGNMENT_POLICY_001: identity belongs to the Identity
--     domain. updated_by references the existing identity primary key
--     public.app_user(id) (0001). No identity_account / identity_entity or any
--     other identity table is created in the merchant domain.
--
-- Tables / RLS:
--   * merchant_operating_config — tenant_id PK, ENABLE + FORCE RLS,
--     SELECT/INSERT/UPDATE (no DELETE: configuration is never hard-deleted).
--
-- Dependencies: 0001 (tenant, app_user, gcos_tenant_id).
-- Down: 0049_phase31_merchant_operating_config.down.sql (strict reverse).
-- Execution policy: file creation only; NOT applied to any isolated database.
--   data-integrity-impl performs isolated PG16 Up/Down + RLS verification.

BEGIN;

CREATE TABLE IF NOT EXISTS public.merchant_operating_config (
  tenant_id   CHAR(26) PRIMARY KEY REFERENCES public.tenant(id),
  config      JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(config) = 'object'),
  version     BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by  CHAR(26) NOT NULL REFERENCES public.app_user(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS merchant_operating_config_updated_idx
  ON public.merchant_operating_config (updated_at DESC);

COMMENT ON TABLE public.merchant_operating_config IS
  'Per-tenant operating configuration document with application-managed optimistic version. No payment/ledger fields.';
COMMENT ON COLUMN public.merchant_operating_config.version IS
  'Optimistic lock: writer must match the expected version in WHERE and increment by one; no DB trigger mutates it.';
COMMENT ON COLUMN public.merchant_operating_config.updated_by IS
  'Existing public.app_user identity that performed the last write; no merchant-domain identity table exists.';

ALTER TABLE public.merchant_operating_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_operating_config FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_operating_config_tenant_isolation ON public.merchant_operating_config;
CREATE POLICY merchant_operating_config_tenant_isolation ON public.merchant_operating_config
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

REVOKE ALL ON public.merchant_operating_config FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_operating_config FROM gcos_app;

GRANT SELECT, INSERT, UPDATE ON public.merchant_operating_config TO gcos_app;

COMMIT;
