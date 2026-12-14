/**
 * Shared contract between the API (queue producer) and the Worker (scan consumer).
 * MVP-02.1 file virus-scanning security. Keep API + Worker in lockstep via this module.
 *
 * Security invariant: downloadable <=> status='available' AND scan_status='clean'
 * AND a verified immutable final object exists. skipped is NEVER clean.
 */

export const FILE_SCAN_QUEUE = 'gcos-file-scan';

/** A scan job is bound to an exact upload attempt + object version. */
export interface FileScanJobData {
  fileId: string;
  tenantId: string;
  uploadAttempt: number;
  /** Source (incoming or legacy) object key to scan. */
  objectKey: string;
  /** Exact MinIO VersionId to scan — never the mutable "latest". */
  versionId: string;
  /** Expected integrity values computed by the server at confirm time. */
  expectedSha256: string;
  expectedSizeBytes: number;
  contentType: string;
  /** Idempotency key derived from file+attempt+version. */
  jobId: string;
}

/** Final immutable download key built by the server (never exposed to browser writes). */
export function finalObjectKey(tenantId: string, fileId: string, ext: string): string {
  return `tenants/${tenantId}/final/${fileId}.${ext}`;
}
