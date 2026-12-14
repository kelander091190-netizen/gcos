-- GCOS MVP · 0001 auth + tenant migration
-- Scope: merchant signup / login / tenant / membership / dashboard ONLY.
-- NOT in scope: Payment* / ProviderEvent / Refund / Ledger (M1-A.2, NOT AUTHORIZED).
-- Frozen contract basis: docs/04_DATA_MODEL_ERD.md §2.1, docs/05_RBAC_MATRIX.md,
--   PRD v2.2 AUTH-001/AUTH-003/TEN-001/TEN-002/TEN-006.
-- Idempotent: safe to re-run. Roles/tables/policies created IF NOT EXISTS.

-- ---------------------------------------------------------------------------
-- 0. Roles (runtime app role has NO SUPERUSER / NO BYPASSRLS per M0 rules)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'gcos_app') THEN
    CREATE ROLE gcos_app LOGIN PASSWORD 'gcos_app_dev_only' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO gcos_app;

-- ---------------------------------------------------------------------------
-- 1. Global identity tables (NO tenant_id -> NO RLS; reachable by exact keys)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_user (
  id            CHAR(26)     PRIMARY KEY,
  email         TEXT         NOT NULL UNIQUE,          -- normalized lowercase
  password_hash TEXT         NOT NULL,                 -- scrypt; never plaintext
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS app_session (
  id          CHAR(26)     PRIMARY KEY,
  user_id     CHAR(26)     NOT NULL REFERENCES app_user(id),
  tenant_id   CHAR(26)     NOT NULL,                   -- server-resolved at login/register
  token_hash  TEXT         NOT NULL UNIQUE,            -- SHA-256 of bearer token
  expires_at  TIMESTAMPTZ  NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_session_user_idx ON app_session(user_id);

-- ---------------------------------------------------------------------------
-- 2. Tenant-scoped tables (tenant_id present -> RLS ENABLE + FORCE)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE tenant_status AS ENUM ('active', 'suspended', 'closed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE membership_role AS ENUM ('MERCHANT_OWNER', 'MERCHANT_STAFF', 'MERCHANT_FINANCE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS tenant (
  id            CHAR(26)      PRIMARY KEY,
  owner_user_id CHAR(26)      NOT NULL REFERENCES app_user(id),
  name          TEXT          NOT NULL,
  status        tenant_status NOT NULL DEFAULT 'active',
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS membership (
  tenant_id  CHAR(26)        NOT NULL REFERENCES tenant(id),
  user_id    CHAR(26)        NOT NULL REFERENCES app_user(id),
  role       membership_role NOT NULL DEFAULT 'MERCHANT_OWNER',
  created_at TIMESTAMPTZ     NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)   -- docs/04 §2.1 unique(tenant,user)
);

CREATE TABLE IF NOT EXISTS merchant_profile (
  tenant_id     CHAR(26)    PRIMARY KEY REFERENCES tenant(id),
  display_name  TEXT        NOT NULL,
  contact_email TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 3. Tenant context helpers (M0: ::character(26), never ::char truncation)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_tenant_id() RETURNS CHAR(26)
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::character(26);
$$;

CREATE OR REPLACE FUNCTION gcos_user_id() RETURNS CHAR(26)
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::character(26);
$$;

-- ---------------------------------------------------------------------------
-- 4. RLS: ENABLE + FORCE (defense in depth; app layer is primary boundary)
-- ---------------------------------------------------------------------------
ALTER TABLE tenant           ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant           FORCE  ROW LEVEL SECURITY;
ALTER TABLE membership       ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership       FORCE  ROW LEVEL SECURITY;
ALTER TABLE merchant_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_profile FORCE  ROW LEVEL SECURITY;

-- tenant: visible only when app.tenant_id matches its id.
DROP POLICY IF EXISTS tenant_isolation ON tenant;
CREATE POLICY tenant_isolation ON tenant
  USING (id = gcos_tenant_id())
  WITH CHECK (id = gcos_tenant_id());

-- membership: visible for the active tenant, OR to a user resolving their own
-- memberships (login bootstrap with app.user_id set, before a tenant is chosen).
DROP POLICY IF EXISTS membership_isolation ON membership;
CREATE POLICY membership_isolation ON membership
  USING (tenant_id = gcos_tenant_id() OR user_id = gcos_user_id())
  WITH CHECK (tenant_id = gcos_tenant_id() OR user_id = gcos_user_id());

-- merchant_profile: strict tenant isolation.
DROP POLICY IF EXISTS profile_isolation ON merchant_profile;
CREATE POLICY profile_isolation ON merchant_profile
  USING (tenant_id = gcos_tenant_id())
  WITH CHECK (tenant_id = gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 5. Privileges for runtime role (least privilege; no RLS bypass)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON app_user, app_session, tenant, membership, merchant_profile TO gcos_app;
GRANT USAGE ON TYPE tenant_status, membership_role TO gcos_app;

COMMENT ON TABLE app_user IS 'Global identity (PRD AUTH-001). No tenant_id, no RLS.';
COMMENT ON TABLE app_session IS 'Server-side session; stores token hash only (PRD AUTH-003).';
COMMENT ON TABLE tenant IS 'Tenant = data isolation boundary (PRD TEN-001). RLS FORCE.';
COMMENT ON TABLE membership IS 'Server-side authorization root, unique(tenant_id,user_id).';
