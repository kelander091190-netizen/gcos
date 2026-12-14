-- GCOS D-domain identity persistence schema (entity / person / KYB / KYC / review).
-- FILE CREATION ONLY -- NOT EXECUTED -- NO DATABASE CONNECTION.
-- This migration is deliberately NOT registered in any migration ledger control
-- file. Frozen migrations 0001-0027 remain byte-identical.
--
-- Security model:
--   * Tenant rows are visible only with transaction-local app.tenant_id bound by
--     withTenant()/withAuthenticatedTenant() and enforced by FORCE ROW LEVEL
--     SECURITY plus an explicit tenant predicate in every adapter query.
--   * Cross-tenant platform reads require BOTH an authenticated platform actor
--     (server-side PlatformGuard) and two explicit SET LOCAL GUCs:
--       app.identity_platform_review = '1'
--       app.platform_actor_id        = <server-resolved platform user id>
--     Writes are rejected while the platform-review flag is present.
--   * Review history / decisions / evidence / access audit are append-only:
--     no UPDATE/DELETE grant and a BEFORE UPDATE OR DELETE guard trigger.
--   * Encrypted object rows carry AES-256-GCM iv/auth_tag/ciphertext. Raw
--     identity document numbers and raw birth dates are never stored.
--   * Nothing here grants payment, settlement, payout or Provider capability.

BEGIN;

-- Fail-closed platform review context: both GUCs must be explicitly set in the
-- current transaction. GUCs set with SET LOCAL revert at COMMIT/ROLLBACK.
CREATE OR REPLACE FUNCTION public.gcos_identity_platform_review_visible()
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $fn$
  SELECT current_setting('app.identity_platform_review', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
$fn$;

REVOKE ALL ON FUNCTION public.gcos_identity_platform_review_visible() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_identity_platform_review_visible() TO gcos_app;

CREATE OR REPLACE FUNCTION public.gcos_identity_append_only_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  RAISE EXCEPTION 'IDENTITY_APPEND_ONLY_VIOLATION'
    USING ERRCODE = '42501';
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_identity_append_only_guard() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Merchant / creator subject profiles
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.identity_entity (
  id                  CHAR(26)    PRIMARY KEY,
  tenant_id           CHAR(26)    NOT NULL,
  subject_type        TEXT        NOT NULL DEFAULT 'ENTITY',
  legal_name          TEXT        NOT NULL,
  registration_number TEXT,
  country_code        CHAR(2)     NOT NULL,
  registered_address  TEXT        NOT NULL,
  contact_email       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_entity_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_entity_subject_chk
    CHECK (subject_type IN ('ENTITY', 'SOLE_PROPRIETOR', 'INDIVIDUAL_CREATOR')),
  CONSTRAINT identity_entity_name_chk CHECK (length(legal_name) BETWEEN 1 AND 160),
  CONSTRAINT identity_entity_country_chk CHECK (country_code ~ '^[A-Z]{2}$')
);

CREATE TABLE IF NOT EXISTS public.identity_person (
  id                  CHAR(26)    PRIMARY KEY,
  tenant_id           CHAR(26)    NOT NULL,
  display_name        TEXT        NOT NULL,
  nationality         CHAR(2),
  masked_birth_date   TEXT,
  external_subject_ref TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_person_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_person_name_chk CHECK (length(display_name) BETWEEN 1 AND 120),
  -- Raw birth dates / document numbers are structurally excluded.
  CONSTRAINT identity_person_masked_birth_chk
    CHECK (masked_birth_date IS NULL OR masked_birth_date ~ '^(\d{4}-\*\*|\*\*\*\*-\*\*)$')
);

CREATE TABLE IF NOT EXISTS public.identity_person_relationship (
  id          CHAR(26)    PRIMARY KEY,
  tenant_id   CHAR(26)    NOT NULL,
  entity_id   CHAR(26)    NOT NULL,
  person_id   CHAR(26)    NOT NULL,
  role        TEXT        NOT NULL,
  scope       TEXT,
  valid_from  DATE,
  valid_to    DATE,
  status      TEXT        NOT NULL DEFAULT 'ACTIVE',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_relationship_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_relationship_entity_fk
    FOREIGN KEY (tenant_id, entity_id) REFERENCES public.identity_entity (tenant_id, id),
  CONSTRAINT identity_relationship_person_fk
    FOREIGN KEY (tenant_id, person_id) REFERENCES public.identity_person (tenant_id, id),
  CONSTRAINT identity_relationship_role_chk
    CHECK (role IN ('UBO', 'DIRECTOR', 'LEGAL_REPRESENTATIVE',
                    'AUTHORIZED_REPRESENTATIVE', 'CONTROL_PERSON', 'OTHER')),
  CONSTRAINT identity_relationship_status_chk
    CHECK (status IN ('ACTIVE', 'INACTIVE', 'EXPIRED')),
  CONSTRAINT identity_relationship_window_chk
    CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);

-- ---------------------------------------------------------------------------
-- Review cases, evidence, decisions and append-only history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.identity_case (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL,
  type          TEXT        NOT NULL,
  subject_type  TEXT        NOT NULL,
  subject_id    CHAR(26)    NOT NULL,
  state         TEXT        NOT NULL,
  policy_version INTEGER    NOT NULL DEFAULT 1,
  evidence_ids  TEXT[]      NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_case_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_case_type_chk CHECK (type IN ('KYB', 'KYC')),
  CONSTRAINT identity_case_subject_chk CHECK (subject_type IN ('ENTITY', 'PERSON')),
  CONSTRAINT identity_case_policy_chk CHECK (policy_version >= 1)
);

CREATE TABLE IF NOT EXISTS public.identity_kyb_submission (
  tenant_id             CHAR(26)    PRIMARY KEY,
  entity_id             CHAR(26)    NOT NULL,
  case_id               CHAR(26)    NOT NULL,
  review_state          TEXT        NOT NULL,
  submission_count      INTEGER     NOT NULL DEFAULT 1,
  last_submitted_at     TIMESTAMPTZ NOT NULL,
  last_submission_note  TEXT,
  last_evidence_sha256  CHAR(64)    NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_kyb_entity_fk
    FOREIGN KEY (tenant_id, entity_id) REFERENCES public.identity_entity (tenant_id, id),
  CONSTRAINT identity_kyb_case_fk
    FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case (tenant_id, id),
  -- Frozen five-value review enum: no new KYB states are introduced.
  CONSTRAINT identity_kyb_state_chk
    CHECK (review_state IN ('NOT_SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_INFO')),
  CONSTRAINT identity_kyb_count_chk CHECK (submission_count >= 1),
  CONSTRAINT identity_kyb_sha_chk CHECK (last_evidence_sha256 ~ '^[0-9a-fA-F]{64}$')
);

CREATE TABLE IF NOT EXISTS public.identity_evidence (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL,
  case_id       CHAR(26)    NOT NULL,
  document_type TEXT        NOT NULL,
  object_id     CHAR(26)    NOT NULL,
  object_ref    TEXT        NOT NULL,
  sha256        CHAR(64)    NOT NULL,
  size_bytes    INTEGER     NOT NULL,
  content_type  TEXT        NOT NULL,
  version       INTEGER     NOT NULL DEFAULT 1,
  policy_version INTEGER    NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_evidence_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_evidence_case_fk
    FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case (tenant_id, id),
  CONSTRAINT identity_evidence_sha_chk CHECK (sha256 ~ '^[0-9a-fA-F]{64}$'),
  CONSTRAINT identity_evidence_size_chk CHECK (size_bytes > 0)
);

CREATE TABLE IF NOT EXISTS public.identity_decision (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL,
  case_id       CHAR(26)    NOT NULL,
  outcome       TEXT        NOT NULL,
  reason_code   TEXT,
  actor_ref     CHAR(26)    NOT NULL,
  policy_version INTEGER    NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_decision_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_decision_case_fk
    FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case (tenant_id, id),
  CONSTRAINT identity_decision_outcome_chk
    CHECK (outcome IN ('APPROVED', 'REJECTED', 'NEEDS_INFO', 'VERIFIED', 'WITHDRAWN'))
);

CREATE TABLE IF NOT EXISTS public.identity_review_history (
  id          CHAR(26)    PRIMARY KEY,
  tenant_id   CHAR(26)    NOT NULL,
  case_id     CHAR(26)    NOT NULL,
  action      TEXT        NOT NULL,
  from_state  TEXT,
  to_state    TEXT,
  actor_ref   CHAR(26)    NOT NULL,
  reason_code TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_history_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_history_case_fk
    FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case (tenant_id, id),
  CONSTRAINT identity_history_action_chk
    CHECK (action IN ('MERCHANT_SUBMITTED', 'MERCHANT_SUPPLEMENTED', 'MERCHANT_APPEALED',
                      'PLATFORM_NEEDS_INFO', 'PLATFORM_APPROVED', 'PLATFORM_REJECTED',
                      'KYC_OPENED', 'KYC_SUBMITTED', 'KYC_SUPPLEMENTED', 'KYC_APPEALED',
                      'KYC_NEEDS_INFO', 'KYC_VERIFIED',
                      'KYC_REJECTED', 'KYC_EXPIRED', 'KYC_SUSPENDED', 'KYC_WITHDRAWN'))
);

-- ---------------------------------------------------------------------------
-- Encrypted document objects and access audit
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.identity_encrypted_object (
  object_id     CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL,
  case_id       CHAR(26)    NOT NULL,
  purpose       TEXT        NOT NULL,
  object_ref    TEXT        NOT NULL,
  sha256        CHAR(64)    NOT NULL,
  size_bytes    INTEGER     NOT NULL,
  content_type  TEXT        NOT NULL,
  version       INTEGER     NOT NULL DEFAULT 1,
  policy_version INTEGER    NOT NULL DEFAULT 1,
  status        TEXT        NOT NULL DEFAULT 'METADATA_RECORDED',
  iv            BYTEA,
  auth_tag      BYTEA,
  ciphertext    BYTEA,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_object_tenant_id_uq UNIQUE (tenant_id, object_id),
  CONSTRAINT identity_object_case_fk
    FOREIGN KEY (tenant_id, case_id) REFERENCES public.identity_case (tenant_id, id),
  CONSTRAINT identity_object_purpose_chk
    CHECK (purpose IN ('KYB_VERIFICATION', 'KYC_VERIFICATION', 'RISK_REVIEW')),
  CONSTRAINT identity_object_type_chk
    CHECK (content_type IN ('application/json', 'application/pdf', 'image/png', 'image/jpeg')),
  CONSTRAINT identity_object_status_chk
    CHECK (status IN ('METADATA_RECORDED', 'STORED_ENCRYPTED', 'DELETE_REQUESTED')),
  CONSTRAINT identity_object_sha_chk CHECK (sha256 ~ '^[0-9a-fA-F]{64}$'),
  CONSTRAINT identity_object_size_chk CHECK (size_bytes > 0),
  CONSTRAINT identity_object_envelope_chk CHECK (
    (status = 'METADATA_RECORDED' AND iv IS NULL AND auth_tag IS NULL AND ciphertext IS NULL) OR
    (status = 'STORED_ENCRYPTED' AND octet_length(iv) = 12 AND octet_length(auth_tag) = 16
     AND octet_length(ciphertext) > 0) OR
    (status = 'DELETE_REQUESTED')
  ),
  -- Ref scheme is never a public/signed URL.
  CONSTRAINT identity_object_ref_chk CHECK (object_ref LIKE 'identity-db://%')
);

CREATE TABLE IF NOT EXISTS public.identity_access_audit (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL,
  actor_ref     CHAR(26)    NOT NULL,
  action        TEXT        NOT NULL,
  object_id     CHAR(26),
  case_id       CHAR(26),
  purpose       TEXT,
  result        TEXT        NOT NULL,
  policy_version INTEGER    NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT identity_audit_tenant_id_uq UNIQUE (tenant_id, id),
  CONSTRAINT identity_audit_action_chk
    CHECK (action IN ('VIEW', 'DOWNLOAD', 'EXPORT', 'VERIFY', 'DELETE_REQUEST')),
  CONSTRAINT identity_audit_result_chk
    CHECK (result IN ('ALLOWED_METADATA', 'DENIED_BY_POLICY',
                      'NOT_SUPPORTED_IN_SOURCE_IMPL', 'REQUESTED'))
);

-- ---------------------------------------------------------------------------
-- Indexes (idempotent)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS identity_entity_tenant_idx
  ON public.identity_entity (tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS identity_person_tenant_idx
  ON public.identity_person (tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS identity_relationship_tenant_entity_idx
  ON public.identity_person_relationship (tenant_id, entity_id);
CREATE INDEX IF NOT EXISTS identity_relationship_tenant_person_idx
  ON public.identity_person_relationship (tenant_id, person_id);
CREATE INDEX IF NOT EXISTS identity_case_tenant_type_idx
  ON public.identity_case (tenant_id, type, updated_at DESC);
CREATE INDEX IF NOT EXISTS identity_case_tenant_subject_idx
  ON public.identity_case (tenant_id, subject_id);
CREATE INDEX IF NOT EXISTS identity_evidence_tenant_case_idx
  ON public.identity_evidence (tenant_id, case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS identity_decision_tenant_case_idx
  ON public.identity_decision (tenant_id, case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS identity_history_tenant_case_idx
  ON public.identity_review_history (tenant_id, case_id, created_at ASC);
CREATE INDEX IF NOT EXISTS identity_object_tenant_case_idx
  ON public.identity_encrypted_object (tenant_id, case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS identity_audit_tenant_actor_idx
  ON public.identity_access_audit (tenant_id, actor_ref, created_at ASC);

-- ---------------------------------------------------------------------------
-- RLS: tenant isolation plus explicit platform review read path
-- ---------------------------------------------------------------------------
ALTER TABLE public.identity_entity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_entity FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_entity_tenant_isolation ON public.identity_entity;
CREATE POLICY identity_entity_tenant_isolation ON public.identity_entity
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_person ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_person FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_person_tenant_isolation ON public.identity_person;
CREATE POLICY identity_person_tenant_isolation ON public.identity_person
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_person_relationship ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_person_relationship FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_relationship_tenant_isolation ON public.identity_person_relationship;
CREATE POLICY identity_relationship_tenant_isolation ON public.identity_person_relationship
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_case ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_case FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_case_tenant_isolation ON public.identity_case;
CREATE POLICY identity_case_tenant_isolation ON public.identity_case
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_kyb_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_kyb_submission FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_kyb_tenant_isolation ON public.identity_kyb_submission;
CREATE POLICY identity_kyb_tenant_isolation ON public.identity_kyb_submission
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_evidence FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_evidence_tenant_isolation ON public.identity_evidence;
CREATE POLICY identity_evidence_tenant_isolation ON public.identity_evidence
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_decision FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_decision_tenant_isolation ON public.identity_decision;
CREATE POLICY identity_decision_tenant_isolation ON public.identity_decision
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_review_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_review_history FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_history_tenant_isolation ON public.identity_review_history;
CREATE POLICY identity_history_tenant_isolation ON public.identity_review_history
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_encrypted_object ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_encrypted_object FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_object_tenant_isolation ON public.identity_encrypted_object;
CREATE POLICY identity_object_tenant_isolation ON public.identity_encrypted_object
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

ALTER TABLE public.identity_access_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identity_access_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS identity_audit_tenant_isolation ON public.identity_access_audit;
CREATE POLICY identity_audit_tenant_isolation ON public.identity_access_audit
  FOR ALL TO gcos_app
  USING (tenant_id = public.gcos_tenant_id()
         OR public.gcos_identity_platform_review_visible())
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              AND NOT public.gcos_identity_platform_review_visible());

-- ---------------------------------------------------------------------------
-- Append-only enforcement (no UPDATE / DELETE grant + trigger guard)
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS identity_evidence_append_only ON public.identity_evidence;
CREATE TRIGGER identity_evidence_append_only
  BEFORE UPDATE OR DELETE ON public.identity_evidence
  FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();
DROP TRIGGER IF EXISTS identity_decision_append_only ON public.identity_decision;
CREATE TRIGGER identity_decision_append_only
  BEFORE UPDATE OR DELETE ON public.identity_decision
  FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();
DROP TRIGGER IF EXISTS identity_history_append_only ON public.identity_review_history;
CREATE TRIGGER identity_history_append_only
  BEFORE UPDATE OR DELETE ON public.identity_review_history
  FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();
DROP TRIGGER IF EXISTS identity_audit_append_only ON public.identity_access_audit;
CREATE TRIGGER identity_audit_append_only
  BEFORE UPDATE OR DELETE ON public.identity_access_audit
  FOR EACH ROW EXECUTE FUNCTION public.gcos_identity_append_only_guard();

-- ---------------------------------------------------------------------------
-- Least privilege
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.identity_entity FROM PUBLIC;
REVOKE ALL ON public.identity_person FROM PUBLIC;
REVOKE ALL ON public.identity_person_relationship FROM PUBLIC;
REVOKE ALL ON public.identity_case FROM PUBLIC;
REVOKE ALL ON public.identity_kyb_submission FROM PUBLIC;
REVOKE ALL ON public.identity_evidence FROM PUBLIC;
REVOKE ALL ON public.identity_decision FROM PUBLIC;
REVOKE ALL ON public.identity_review_history FROM PUBLIC;
REVOKE ALL ON public.identity_encrypted_object FROM PUBLIC;
REVOKE ALL ON public.identity_access_audit FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_entity TO gcos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_person TO gcos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_person_relationship TO gcos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_case TO gcos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.identity_kyb_submission TO gcos_app;
GRANT SELECT, INSERT ON public.identity_evidence TO gcos_app;
GRANT SELECT, INSERT ON public.identity_decision TO gcos_app;
GRANT SELECT, INSERT ON public.identity_review_history TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.identity_encrypted_object TO gcos_app;
GRANT SELECT, INSERT ON public.identity_access_audit TO gcos_app;

COMMENT ON TABLE public.identity_entity IS
  'Merchant / sole proprietor / individual creator subject profile. No payment capability.';
COMMENT ON TABLE public.identity_case IS
  'KYB/KYC manual review case; state transitions are append-only in identity_review_history.';
COMMENT ON TABLE public.identity_encrypted_object IS
  'AES-256-GCM ciphertext with SHA-256 checksum; object_ref is never a public URL.';
COMMENT ON FUNCTION public.gcos_identity_platform_review_visible() IS
  'Fail-closed platform read gate: both SET LOCAL GUCs must be present in the transaction.';

COMMIT;
