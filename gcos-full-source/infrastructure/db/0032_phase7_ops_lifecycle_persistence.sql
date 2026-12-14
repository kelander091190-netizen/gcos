-- GCOS Phase 7: internal-ops business persistence + account lifecycle persistence.
-- FILE CREATION; applied only in explicitly isolated PG16 test databases.
-- Does NOT modify 0030/0031 frozen semantics. Reuses 0031 ops_outbox_entry.
--
-- Scope: INTERNAL_SIMULATION / LOCAL_ONLY. No real funds, no real identity
-- data, no external provider. Buyer disputes/tickets carry NO tenant_id and
-- are bounded by buyer_ref + scope; merchant rows carry a real tenant_id.
-- Account lifecycle rows are keyed by (tenant_id, user_id) with FORCE RLS.
--
-- gcos_app: SELECT/INSERT/UPDATE on mutable business tables (bounded columns);
-- no DELETE, no BYPASSRLS, no SUPERUSER. Audit/evidence tables are append-only.

BEGIN;

-- ---------------------------------------------------------------- Ops disputes
CREATE TABLE IF NOT EXISTS public.ops_dispute (
  id                TEXT PRIMARY KEY,
  order_no          TEXT NOT NULL,
  tenant_id         TEXT,
  buyer_ref         TEXT NOT NULL,
  reason            TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN (
    'OPEN','EVIDENCE_REQUESTED','RESPONDED','UNDER_REVIEW',
    'RESOLVED_BUYER','RESOLVED_MERCHANT','CANCELLED','CLOSED')),
  resolution_reason TEXT,
  resolved_by       TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ops_dispute_tenant_buyer_chk
    CHECK (tenant_id IS NULL OR length(tenant_id) > 0),
  CONSTRAINT ops_dispute_resolution_chk
    CHECK ((status IN ('RESOLVED_BUYER','RESOLVED_MERCHANT')) = (resolution_reason IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS ops_dispute_buyer_idx ON public.ops_dispute (buyer_ref, created_at DESC);
CREATE INDEX IF NOT EXISTS ops_dispute_tenant_idx ON public.ops_dispute (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ops_dispute_evidence (
  id            TEXT PRIMARY KEY,
  dispute_id    TEXT NOT NULL REFERENCES public.ops_dispute(id),
  author_scope  TEXT NOT NULL CHECK (author_scope IN ('BUYER','MERCHANT','PLATFORM','SYSTEM')),
  author_id     TEXT NOT NULL,
  content       TEXT NOT NULL,
  sha256        TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_dispute_evidence_idx ON public.ops_dispute_evidence (dispute_id, created_at);

-- ---------------------------------------------------------------- Ops tickets
CREATE TABLE IF NOT EXISTS public.ops_ticket (
  id           TEXT PRIMARY KEY,
  owner_scope  TEXT NOT NULL CHECK (owner_scope IN ('BUYER','MERCHANT')),
  owner_id     TEXT NOT NULL,
  tenant_id    TEXT,
  subject      TEXT NOT NULL,
  body         TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN (
    'OPEN','ASSIGNED','IN_PROGRESS','RESOLVED','CLOSED','REOPENED')),
  assignee_id  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_ticket_owner_idx ON public.ops_ticket (owner_scope, owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ops_ticket_reply (
  id           TEXT PRIMARY KEY,
  ticket_id    TEXT NOT NULL REFERENCES public.ops_ticket(id),
  author_scope TEXT NOT NULL CHECK (author_scope IN ('BUYER','MERCHANT','PLATFORM','SYSTEM')),
  author_id    TEXT NOT NULL,
  body         TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_ticket_reply_idx ON public.ops_ticket_reply (ticket_id, created_at);

-- ------------------------------------------------------------ Ops notifications
CREATE TABLE IF NOT EXISTS public.ops_notification (
  id            TEXT PRIMARY KEY,
  scope         TEXT NOT NULL CHECK (scope IN ('BUYER','MERCHANT','PLATFORM')),
  principal_id  TEXT NOT NULL,
  type          TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  source_id     TEXT,
  read_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_notification_owner_idx ON public.ops_notification (scope, principal_id, created_at DESC);

-- ------------------------------------------------------------------ Ops audit
CREATE TABLE IF NOT EXISTS public.ops_audit_entry (
  id           TEXT PRIMARY KEY,
  actor_scope  TEXT NOT NULL CHECK (actor_scope IN ('BUYER','MERCHANT','PLATFORM','SYSTEM')),
  actor_id     TEXT NOT NULL,
  actor_role   TEXT,
  action       TEXT NOT NULL,
  target       TEXT NOT NULL,
  reason       TEXT,
  result       TEXT NOT NULL DEFAULT 'success',
  request_id   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_audit_created_idx ON public.ops_audit_entry (created_at DESC);

-- ------------------------------------------------------------- Account lifecycle
CREATE TABLE IF NOT EXISTS public.account_lifecycle (
  tenant_id           TEXT NOT NULL,
  user_id             TEXT NOT NULL,
  state               TEXT NOT NULL CHECK (state IN (
    'ACTIVE','EXPORT_REQUESTED','CLOSURE_REQUESTED','VERIFIED','GRACE',
    'CLOSED','RETAINED','PURGED_ELIGIBLE')),
  export_id           TEXT,
  export_expires_at   TIMESTAMPTZ,
  export_token_hash   TEXT,
  legal_hold          BOOLEAN NOT NULL DEFAULT false,
  retention_basis     TEXT,
  closure_requested_at TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.account_lifecycle_audit (
  id          TEXT PRIMARY KEY,
  tenant_id   TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id    TEXT NOT NULL,
  actor_scope TEXT NOT NULL CHECK (actor_scope IN ('MERCHANT','PLATFORM','SYSTEM')),
  action      TEXT NOT NULL,
  from_state  TEXT NOT NULL,
  to_state    TEXT NOT NULL,
  reason      TEXT
);
CREATE INDEX IF NOT EXISTS account_lifecycle_audit_idx
  ON public.account_lifecycle_audit (tenant_id, user_id, at);

-- ---------------------------------------------------------------------- Grants
REVOKE ALL ON public.ops_dispute, public.ops_dispute_evidence,
             public.ops_ticket, public.ops_ticket_reply,
             public.ops_notification, public.ops_audit_entry,
             public.account_lifecycle, public.account_lifecycle_audit FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.ops_dispute, public.ops_ticket,
                                public.ops_notification TO gcos_app;
GRANT SELECT, INSERT ON public.ops_dispute_evidence, public.ops_ticket_reply,
                        public.ops_audit_entry, public.account_lifecycle_audit TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.account_lifecycle TO gcos_app;

-- No DELETE grant to gcos_app anywhere: append-only evidence/audit; lifecycle
-- state moves only through bounded UPDATE of the state columns.

-- ---------------------------------------------------------------- RLS lifecycle
-- Account lifecycle is tenant-scoped and must not leak across tenants. The
-- platform cross-tenant path uses a server-side-only GUC `app.platform_context`
-- set to '1' inside a trusted transaction (same shape as app.financial_platform
-- in 0024). It is never derived from request headers/query/body. No dependency
-- on 0028 identity helper functions is introduced (self-contained migration).
ALTER TABLE public.account_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_lifecycle_tenant_isolation ON public.account_lifecycle;
CREATE POLICY account_lifecycle_tenant_isolation ON public.account_lifecycle
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  )
  WITH CHECK (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  );

ALTER TABLE public.account_lifecycle_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit;
CREATE POLICY account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  )
  WITH CHECK (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  );

COMMENT ON TABLE public.ops_dispute IS
  'Phase 7 internal ops dispute HEAD state; buyer rows have NULL tenant_id, merchant rows carry tenant_id.';
COMMENT ON TABLE public.account_lifecycle IS
  'Phase 7 account lifecycle request state. Excludes statutory deadlines; permanent delete never executed by this table.';

COMMIT;
