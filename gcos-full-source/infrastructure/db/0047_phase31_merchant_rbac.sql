-- GCOS Phase31 0047 UP — merchant fine-grained RBAC (role / permission /
-- role_permission). FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Scope discipline:
--   * Additive to 0001-0046. No frozen migration (0006/0013/0014/0014a/0015/
--     0023/0028/0030/0042/0043/0044/0045/0046) is modified.
--   * membership.role (0001 membership_role enum: MERCHANT_OWNER,
--     MERCHANT_STAFF, MERCHANT_FINANCE) REMAINS THE FROZEN AUTHORITY for the
--     authoritative membership role. This migration only ADDS rows/tables:
--     no CREATE TYPE, no ALTER TYPE, no enum value redefinition, no change to
--     membership.role semantics. role_key mirrors the three canonical values
--     and permits additional additive custom keys; such keys NEVER write to
--     membership.role and NEVER grant payment/ledger capability by themselves.
--   * No payment status machine, intent whitelist, refund semantics or money
--     amount is touched. Permissions are capability strings only.
--   * IDENTITY_ENTITY_ALIGNMENT_POLICY_001: identity belongs to the Identity
--     domain. These merchant-domain RBAC tables contain NO identity table and
--     NO identity primary key of their own — only tenant_id plus TEXT
--     permission descriptors. Assignment to identities stays in 0001
--     membership (tenant_id, user_id, role).
--
-- Tables / RLS: all three tables carry tenant_id NOT NULL, ENABLE + FORCE RLS
--   with the standard gcos_tenant_id() predicate. Junction table uses composite
--   FKs back to both parents so a cross-tenant role/permission link is
--   structurally impossible.
--
-- Dependencies: 0001 (tenant, membership, gcos_tenant_id).
-- Down: 0047_phase31_merchant_rbac.down.sql (strict reverse).
-- Execution policy: file creation only; NOT applied to any isolated database.
--   data-integrity-impl performs isolated PG16 Up/Down + RLS verification.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. merchant_role (per-tenant role catalogue; additive to membership.role)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_role (
  id           CHAR(26) PRIMARY KEY,
  tenant_id    CHAR(26) NOT NULL REFERENCES public.tenant(id),
  role_key     TEXT NOT NULL
               CHECK (role_key IN ('MERCHANT_OWNER','MERCHANT_STAFF','MERCHANT_FINANCE')
                      OR role_key ~ '^[A-Z][A-Z0-9_]{2,63}$'),
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 120),
  description  TEXT,
  is_system    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_role_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_role_tenant_key_uq UNIQUE (tenant_id, role_key)
);

CREATE INDEX IF NOT EXISTS merchant_role_tenant_idx
  ON public.merchant_role (tenant_id, role_key);

COMMENT ON TABLE public.merchant_role IS
  'Additive per-tenant RBAC role catalogue. membership.role from 0001 stays the frozen authoritative role enum; this table does not redefine it.';
COMMENT ON COLUMN public.merchant_role.role_key IS
  'MERCHANT_OWNER/STAFF/FINANCE mirror 0001 values; extra keys are additive custom roles and never mutate membership.role.';

-- ---------------------------------------------------------------------------
-- 2. merchant_permission (capability bits; no money semantics)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_permission (
  id            CHAR(26) PRIMARY KEY,
  tenant_id     CHAR(26) NOT NULL REFERENCES public.tenant(id),
  permission_key TEXT NOT NULL
                 CHECK (permission_key ~ '^[a-z][a-z0-9_.:-]{1,63}$'),
  description   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_permission_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_permission_tenant_key_uq UNIQUE (tenant_id, permission_key)
);

CREATE INDEX IF NOT EXISTS merchant_permission_tenant_idx
  ON public.merchant_permission (tenant_id, permission_key);

COMMENT ON TABLE public.merchant_permission IS
  'Capability strings for merchant UI/API authorization only; no payment, refund or ledger capability is defined here.';

-- ---------------------------------------------------------------------------
-- 3. merchant_role_permission (junction; composite FKs bind tenant)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_role_permission (
  tenant_id     CHAR(26) NOT NULL REFERENCES public.tenant(id),
  role_id       CHAR(26) NOT NULL,
  permission_id CHAR(26) NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, role_id, permission_id),
  CONSTRAINT merchant_role_permission_role_fk FOREIGN KEY (tenant_id, role_id)
    REFERENCES public.merchant_role (tenant_id, id),
  CONSTRAINT merchant_role_permission_permission_fk FOREIGN KEY (tenant_id, permission_id)
    REFERENCES public.merchant_permission (tenant_id, id)
);

COMMENT ON TABLE public.merchant_role_permission IS
  'Role-to-capability mapping. DELETE is granted only for revoking a mapping; no identity rows are stored here.';

-- ---------------------------------------------------------------------------
-- 4. RLS — ENABLE + FORCE on all three tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.merchant_role ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_role FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_role_tenant_isolation ON public.merchant_role;
CREATE POLICY merchant_role_tenant_isolation ON public.merchant_role
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.merchant_permission ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_permission FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_permission_tenant_isolation ON public.merchant_permission;
CREATE POLICY merchant_permission_tenant_isolation ON public.merchant_permission
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.merchant_role_permission ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_role_permission FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_role_permission_tenant_isolation ON public.merchant_role_permission;
CREATE POLICY merchant_role_permission_tenant_isolation ON public.merchant_role_permission
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 5. Least-privilege grants — no DELETE on role/permission catalogues
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.merchant_role FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_permission FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_role_permission FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_role FROM gcos_app;
REVOKE ALL ON public.merchant_permission FROM gcos_app;
REVOKE ALL ON public.merchant_role_permission FROM gcos_app;

GRANT SELECT, INSERT, UPDATE ON public.merchant_role TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.merchant_permission TO gcos_app;
GRANT SELECT, INSERT, DELETE ON public.merchant_role_permission TO gcos_app;

COMMIT;
