-- GCOS MVP-02.1 — file virus scanning & download authorization security (FILE-SEC-001).
-- Approved design: docs/MVP21_FILE_SCAN_SECURITY_DESIGN.md (founder APPROVED).
--
-- Invariants (must NOT be weakened):
--   * Downloadable  <=>  status='available' AND scan_status='clean' AND final object verified.
--   * skipped / pending / error / infected are NEVER downloadable; skipped never equals clean.
--   * infected/skipped -> blocked; error/timeout/integrity-fail -> stay quarantined/failed.
--   * Object integrity: scan a specific incoming VersionId, then server-copy to an immutable
--     final key; final bytes SHA-256 + size must match the scanned version.
--   * Tenant isolation: RLS ENABLE + FORCE on all new tables; gcos_app has NO BYPASSRLS.
--   * Legacy: any file with no REAL scan record is quarantined here (no auto-download).
--   * No IEEE-754 money math; sizes use BIGINT.
--
-- This migration is additive + a controlled state transition. See .down.sql for rollback,
-- which MUST NOT restore download permission to unscanned files.

BEGIN;

-- 1. Widen status enum (TEXT CHECK) to include quarantined/scanning/blocked.
ALTER TABLE file_object DROP CONSTRAINT IF EXISTS file_object_status_check;
ALTER TABLE file_object ADD CONSTRAINT file_object_status_check
  CHECK (status IN ('pending', 'quarantined', 'scanning', 'available', 'blocked', 'failed'));

-- 2. Widen scan_status enum to include scanning/infected/error/skipped.
ALTER TABLE file_object DROP CONSTRAINT IF EXISTS file_object_scan_status_check;
ALTER TABLE file_object ADD CONSTRAINT file_object_scan_status_check
  CHECK (scan_status IN ('pending', 'scanning', 'clean', 'infected', 'error', 'skipped'));

-- 3. Add object-integrity + scan metadata columns.
--    object_key remains the SCAN SOURCE (incoming or legacy path).
--    final_object_key/final_version_id are the ONLY downloadable object (immutable, server-written).
ALTER TABLE file_object
  ADD COLUMN IF NOT EXISTS upload_attempt        INTEGER      NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS incoming_version_id   TEXT,
  ADD COLUMN IF NOT EXISTS final_object_key      TEXT,
  ADD COLUMN IF NOT EXISTS final_version_id      TEXT,
  ADD COLUMN IF NOT EXISTS final_sha256          CHAR(64),
  ADD COLUMN IF NOT EXISTS final_size_bytes      BIGINT,
  ADD COLUMN IF NOT EXISTS scan_engine_version   TEXT,
  ADD COLUMN IF NOT EXISTS scan_signature_version TEXT,
  ADD COLUMN IF NOT EXISTS scan_result_detail    TEXT,
  ADD COLUMN IF NOT EXISTS scan_job_id           TEXT,
  ADD COLUMN IF NOT EXISTS scanned_at            TIMESTAMPTZ;

-- A given final object key must be unique (defense against reuse/aliasing).
CREATE UNIQUE INDEX IF NOT EXISTS file_object_final_key_uq
  ON file_object (final_object_key) WHERE final_object_key IS NOT NULL;

-- 4. Idempotent scan-result audit table.
--    One final result per (file, upload_attempt); job_id unique prevents replay.
--    RLS tenant-scoped like all business tables.
CREATE TABLE IF NOT EXISTS scan_result (
  id                   CHAR(26)     PRIMARY KEY,
  tenant_id            CHAR(26)     NOT NULL REFERENCES tenant(id),
  file_id              CHAR(26)     NOT NULL,
  upload_attempt       INTEGER      NOT NULL,
  object_version_id    TEXT         NOT NULL,
  job_id               TEXT         NOT NULL,
  scan_status          TEXT         NOT NULL
                       CHECK (scan_status IN ('clean', 'infected', 'error', 'skipped')),
  engine_version       TEXT,
  signature_version    TEXT,
  result_detail        TEXT,
  scanned_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT scan_result_job_uq UNIQUE (job_id),
  CONSTRAINT scan_result_file_attempt_uq UNIQUE (file_id, upload_attempt),
  CONSTRAINT scan_result_id_tenant_uq UNIQUE (id, tenant_id)
);

ALTER TABLE scan_result ENABLE ROW LEVEL SECURITY;
ALTER TABLE scan_result FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'scan_result' AND policyname = 'scan_result_isolation') THEN
    CREATE POLICY scan_result_isolation ON scan_result
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS scan_result_tenant_file_idx
  ON scan_result (tenant_id, file_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON scan_result TO gcos_app;

-- 5. LEGACY QUARANTINE: no file in this DB has a real scan_result record (table just created),
--    so every previously 'available' file is unscanned -> isolate it and clear its final object.
--    This makes download impossible until a real scan passes (decision 3).
UPDATE file_object
   SET status        = 'quarantined',
       scan_status   = 'pending',
       final_object_key   = NULL,
       final_version_id   = NULL,
       final_sha256       = NULL,
       final_size_bytes   = NULL,
       scan_job_id        = NULL,
       scanned_at         = NULL,
       updated_at    = now()
 WHERE status = 'available';

COMMIT;
