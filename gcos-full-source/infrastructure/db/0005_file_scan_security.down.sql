-- Rollback for 0005_file_scan_security.sql.
--
-- SECURITY REQUIREMENT: rollback MUST NOT restore download permission to unscanned files.
-- Therefore we demote any non-clean/quarantined state to 'failed' BEFORE narrowing the CHECK
-- constraints, so no file becomes 'available' via rollback. Legacy files isolated by the
-- forward migration stay non-downloadable (become 'failed').

BEGIN;

-- 1. Demote every file that is not a verified clean/available file to 'failed'.
--    This includes quarantined/scanning/blocked (all non-downloadable) and any residual
--    pending. Only genuine available+clean files remain downloadable after rollback.
UPDATE file_object
   SET status = 'failed',
       scan_status = 'pending',
       updated_at = now()
 WHERE NOT (status = 'available' AND scan_status = 'clean');

-- 2. Drop scan-result audit table + policies.
DROP POLICY IF EXISTS scan_result_isolation ON scan_result;
DROP TABLE IF EXISTS scan_result;

-- 3. Drop added columns + index.
DROP INDEX IF EXISTS file_object_final_key_uq;
ALTER TABLE file_object
  DROP COLUMN IF EXISTS upload_attempt,
  DROP COLUMN IF EXISTS incoming_version_id,
  DROP COLUMN IF EXISTS final_object_key,
  DROP COLUMN IF EXISTS final_version_id,
  DROP COLUMN IF EXISTS final_sha256,
  DROP COLUMN IF EXISTS final_size_bytes,
  DROP COLUMN IF EXISTS scan_engine_version,
  DROP COLUMN IF EXISTS scan_signature_version,
  DROP COLUMN IF EXISTS scan_result_detail,
  DROP COLUMN IF EXISTS scan_job_id,
  DROP COLUMN IF EXISTS scanned_at;

-- 4. Narrow CHECK constraints back to the original v2.2 file_object domains.
ALTER TABLE file_object DROP CONSTRAINT IF EXISTS file_object_status_check;
ALTER TABLE file_object ADD CONSTRAINT file_object_status_check
  CHECK (status IN ('pending', 'available', 'failed'));

ALTER TABLE file_object DROP CONSTRAINT IF EXISTS file_object_scan_status_check;
ALTER TABLE file_object ADD CONSTRAINT file_object_scan_status_check
  CHECK (scan_status IN ('pending', 'clean', 'skipped'));

COMMIT;
