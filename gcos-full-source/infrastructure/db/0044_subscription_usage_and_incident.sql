-- GCOS second unified remaining implementation — Work package A/G/E persistence.
--
-- Adds durable structures for three previously in-memory/domain-only areas:
--   1. merchant subscription + append-only subscription event history
--   2. tenant-scoped usage metering events (idempotent by (tenant, event_id))
--   3. platform incident + append-only incident event history (SLA source data)
--
-- Scope discipline:
--   * No frozen migration (0006/0013/0014/0014a/0015/0028/0042/0043) is modified.
--   * No payment, refund, ledger, settlement or provider object is touched.
--   * Tenant tables are ENABLE + FORCE ROW LEVEL SECURITY with the same
--     app.tenant_id predicate used by 0043, so gcos_app cannot cross tenants.
--   * No money movement: usage billing remains NOT_PRICED with no monetary effect.
--
-- Execution policy: this file is applied to the ISOLATED PG16 test database only.
-- It is NOT registered in the V2 migration ledger (that control file governs
-- 0001-0026 and is untouched); the unregistered state is disclosed in the
-- delivery report rather than silently fabricated.

BEGIN;

-- 1. Merchant subscription --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_subscription (
  id             CHAR(26) PRIMARY KEY,
  tenant_id      CHAR(26) NOT NULL REFERENCES public.tenant(id),
  plan_id        TEXT NOT NULL CHECK (length(plan_id) BETWEEN 1 AND 64),
  plan_version   TEXT NOT NULL CHECK (length(plan_version) BETWEEN 1 AND 32),
  features       JSONB NOT NULL DEFAULT '[]'::JSONB CHECK (jsonb_typeof(features) = 'array'),
  entitlements   JSONB NOT NULL DEFAULT '[]'::JSONB CHECK (jsonb_typeof(entitlements) = 'array'),
  usage_limits   JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(usage_limits) = 'object'),
  allow_pause    BOOLEAN NOT NULL DEFAULT TRUE,
  allow_downgrade BOOLEAN NOT NULL DEFAULT FALSE,
  state          TEXT NOT NULL CHECK (state IN ('TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED')),
  effective_from TIMESTAMPTZ NOT NULL,
  expires_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_subscription_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_subscription_tenant_uq UNIQUE (tenant_id),
  CONSTRAINT merchant_subscription_expiry_ck CHECK (expires_at IS NULL OR expires_at > effective_from)
);

CREATE TABLE IF NOT EXISTS public.merchant_subscription_event (
  id              CHAR(26) PRIMARY KEY,
  tenant_id       CHAR(26) NOT NULL REFERENCES public.tenant(id),
  subscription_id CHAR(26) NOT NULL,
  event           TEXT NOT NULL CHECK (event IN ('CREATE','ACTIVATE','PAUSE','RESUME','CANCEL','EXPIRE')),
  from_state      TEXT CHECK (from_state IS NULL OR from_state IN ('TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED')),
  to_state        TEXT NOT NULL CHECK (to_state IN ('TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED')),
  actor_ref       TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 120),
  reason          TEXT,
  occurred_at     TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_subscription_event_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_subscription_event_sub_fk FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.merchant_subscription (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS merchant_subscription_event_tenant_idx
  ON public.merchant_subscription_event (tenant_id, occurred_at DESC);

-- 2. Usage metering ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.usage_event (
  id          CHAR(26) PRIMARY KEY,
  tenant_id   CHAR(26) NOT NULL REFERENCES public.tenant(id),
  event_id    TEXT NOT NULL CHECK (length(event_id) BETWEEN 1 AND 120),
  metric      TEXT NOT NULL CHECK (metric ~ '^[a-z0-9_.:-]{1,64}$'),
  quantity    INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT usage_event_tenant_event_uq UNIQUE (tenant_id, event_id)
);

CREATE INDEX IF NOT EXISTS usage_event_tenant_metric_idx
  ON public.usage_event (tenant_id, metric, occurred_at DESC);

-- 3. Platform incident + SLA evidence ---------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_incident (
  id         CHAR(26) PRIMARY KEY,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  severity   TEXT NOT NULL CHECK (severity IN ('SEV1','SEV2','SEV3','SEV4')),
  state      TEXT NOT NULL CHECK (state IN (
               'DETECTED','ACKNOWLEDGED','INVESTIGATING','MITIGATING',
               'RESOLVED','POSTMORTEM','CLOSED')),
  owner_ref  TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ops_incident_event (
  id          CHAR(26) PRIMARY KEY,
  incident_id CHAR(26) NOT NULL REFERENCES public.ops_incident(id),
  from_state  TEXT,
  to_state    TEXT NOT NULL,
  actor_ref   TEXT NOT NULL CHECK (length(actor_ref) BETWEEN 1 AND 120),
  reason      TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 200),
  occurred_at TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_incident_state_idx
  ON public.ops_incident (state, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_incident_event_incident_idx
  ON public.ops_incident_event (incident_id, occurred_at);

-- 4. Tenant isolation -------------------------------------------------------
ALTER TABLE public.merchant_subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription FORCE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription_event FORCE ROW LEVEL SECURITY;
ALTER TABLE public.usage_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_event FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchant_subscription_isolation ON public.merchant_subscription;
CREATE POLICY merchant_subscription_isolation ON public.merchant_subscription
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

DROP POLICY IF EXISTS merchant_subscription_event_isolation
  ON public.merchant_subscription_event;
CREATE POLICY merchant_subscription_event_isolation ON public.merchant_subscription_event
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

DROP POLICY IF EXISTS usage_event_isolation ON public.usage_event;
CREATE POLICY usage_event_isolation ON public.usage_event
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

-- 5. Least-privilege grants -------------------------------------------------
-- Append-only tables grant no UPDATE/DELETE to the application role.
REVOKE ALL ON public.merchant_subscription,
              public.merchant_subscription_event,
              public.usage_event,
              public.ops_incident,
              public.ops_incident_event
  FROM PUBLIC, gcos_test_app;

GRANT SELECT, INSERT, UPDATE ON public.merchant_subscription TO gcos_app;
GRANT SELECT, INSERT ON public.merchant_subscription_event TO gcos_app;
GRANT SELECT, INSERT ON public.usage_event TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.ops_incident TO gcos_app;
GRANT SELECT, INSERT ON public.ops_incident_event TO gcos_app;

COMMIT;
