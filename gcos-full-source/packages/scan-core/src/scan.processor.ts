import { createHash } from 'node:crypto';
import {
  S3Client,
  GetObjectCommand,
  CopyObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { Pool } from 'pg';
import { newUlid, type FileScanJobData, finalObjectKey } from '@gcos/shared';
import { withTenant } from './db';
import { readVersion, scanBuffer, type ScanVerdict } from './clamd';

/** Runtime dependencies injected by the worker bootstrap and by integration tests. */
export interface ScanContext {
  pool: Pool;
  s3: S3Client;
  bucket: string;
}

export type ScanOutcomeCode =
  | 'available' // clean + integrity verified + final copied
  | 'blocked' // infected or skipped -> download forbidden
  | 'quarantined' // scan error / integrity fail -> fail-closed, stays isolated
  | 'stale' // job attempt/version no longer matches current upload -> discarded
  | 'duplicate'; // idempotent replay -> no state change

export interface ScanJobResult {
  code: ScanOutcomeCode;
  verdict?: ScanVerdict;
  signature?: string;
  detail: string;
}

const EXT_BY_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/json': 'json',
};

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function readVersionBytes(
  s3: S3Client,
  bucket: string,
  key: string,
  versionId: string,
): Promise<Buffer> {
  const obj = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId }),
  );
  const chunks: Buffer[] = [];
  for await (const chunk of obj.Body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

/**
 * Process one scan job against REAL PostgreSQL, MinIO and ClamAV (no mocks).
 *
 * Security sequence:
 *  1. Load current file_object row under tenant RLS.
 *  2. STALE guard: current upload_attempt + incoming_version_id MUST equal the job's,
 *     otherwise this is an old job for a replaced upload -> discard (never overwrite newer).
 *  3. IDEMPOTENCY: if scan_result already has (file_id, upload_attempt) -> duplicate, no-op.
 *  4. Read the EXACT version bytes from MinIO; verify sha256 + size (integrity, not scan).
 *  5. ClamAV INSTREAM scan -> clean | infected | error (error is fail-closed).
 *  6. clean: server-copy that exact version to immutable final key, read final back,
 *     verify final sha256 + size == scanned version, then flip DB to available/clean.
 *  7. infected/skipped -> blocked; error/integrity-fail -> quarantined.
 *  8. All writes are bound by (id, tenant, upload_attempt, incoming_version_id) in WHERE.
 */
export async function processScanJob(
  ctx: ScanContext,
  job: FileScanJobData,
): Promise<ScanJobResult> {
  const { pool, s3, bucket } = ctx;

  // 1 + 2. Load current state and reject stale jobs.
  const current = await withTenant(pool, job.tenantId, async (client) => {
    const r = await client.query(
      `SELECT upload_attempt, incoming_version_id, status, scan_status
         FROM file_object WHERE id=$1 AND tenant_id=$2`,
      [job.fileId, job.tenantId],
    );
    if ((r.rowCount ?? 0) === 0) return null;
    return r.rows[0] as {
      upload_attempt: number;
      incoming_version_id: string | null;
      status: string;
      scan_status: string;
    };
  });
  if (!current) {
    return { code: 'stale', detail: 'file_object not found (deleted or wrong tenant)' };
  }
  if (
    Number(current.upload_attempt) !== job.uploadAttempt ||
    current.incoming_version_id !== job.versionId
  ) {
    return {
      code: 'stale',
      detail: `attempt/version mismatch (db ${current.upload_attempt}/${current.incoming_version_id} vs job ${job.uploadAttempt}/${job.versionId})`,
    };
  }

  // 3. Idempotency: one final result per (file, attempt); job_id unique too.
  const already = await withTenant(pool, job.tenantId, async (client) => {
    const r = await client.query(
      `SELECT scan_status FROM scan_result WHERE file_id=$1 AND tenant_id=$2 AND upload_attempt=$3`,
      [job.fileId, job.tenantId, job.uploadAttempt],
    );
    return (r.rowCount ?? 0) > 0 ? (r.rows[0].scan_status as string) : null;
  });
  if (already) {
    return {
      code: 'duplicate',
      verdict: already as ScanVerdict,
      detail: `already recorded: ${already}`,
    };
  }

  // 3b. CAS quarantined -> scanning, bound to attempt+version. A retry that is already
  //     'scanning' is accepted; any other state means superseded -> stale.
  const marked = await withTenant(pool, job.tenantId, async (client) => {
    const r = await client.query(
      `UPDATE file_object SET status='scanning', scan_status='scanning', updated_at=now()
        WHERE id=$1 AND tenant_id=$2 AND upload_attempt=$3 AND incoming_version_id=$4
          AND status IN ('quarantined','scanning') RETURNING id`,
      [job.fileId, job.tenantId, job.uploadAttempt, job.versionId],
    );
    return (r.rowCount ?? 0) > 0;
  });
  if (!marked) {
    return { code: 'stale', detail: 'cannot mark scanning: state/attempt/version changed' };
  }

  // 4. Read exact version + integrity check (SHA-256 is integrity, NOT antivirus).
  let bytes: Buffer;
  try {
    bytes = await readVersionBytes(s3, bucket, job.objectKey, job.versionId);
  } catch (err) {
    return await failClosed(job, `object read failed: ${(err as Error).message}`, 'error');
  }
  const actualSha = sha256(bytes);
  if (actualSha !== job.expectedSha256 || bytes.length !== job.expectedSizeBytes) {
    return await failClosed(
      job,
      `integrity mismatch: sha ${actualSha} vs ${job.expectedSha256}, size ${bytes.length} vs ${job.expectedSizeBytes}`,
      'error',
    );
  }

  // 5. ClamAV scan.
  const version = await readVersion();
  const scan = await scanBuffer(bytes);
  const engineVersion = version.engine;
  const signatureVersion = version.signature;

  if (scan.verdict === 'infected') {
    return await writeVerdict(
      job,
      'infected',
      'blocked',
      scan.signature ?? scan.raw,
      engineVersion,
      signatureVersion,
    );
  }
  if (scan.verdict === 'error') {
    return await failClosed(
      job,
      `clamd error: ${scan.raw}`,
      'error',
      engineVersion,
      signatureVersion,
    );
  }

  // 6. clean -> copy exact version to immutable final key, verify final bytes.
  const ext = EXT_BY_TYPE[job.contentType] ?? 'bin';
  const destKey = finalObjectKey(job.tenantId, job.fileId, ext);
  try {
    await s3.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: destKey,
        // CopySource must reference the exact scanned version; do NOT URL-encode the separators.
        CopySource: `${bucket}/${job.objectKey}?versionId=${job.versionId}`,
      }),
    );
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: destKey }));
    const finalBytes = await readVersionBytes(s3, bucket, destKey, head.VersionId!);
    const finalSha = sha256(finalBytes);
    if (finalSha !== job.expectedSha256 || finalBytes.length !== job.expectedSizeBytes) {
      return await failClosed(
        job,
        `final object integrity mismatch: ${finalSha}/${finalBytes.length}`,
        'error',
        engineVersion,
        signatureVersion,
      );
    }
    return await writeVerdict(
      job,
      'clean',
      'available',
      scan.raw,
      engineVersion,
      signatureVersion,
      {
        finalObjectKey: destKey,
        finalVersionId: head.VersionId!,
        finalSha256: finalSha,
        finalSizeBytes: finalBytes.length,
      },
    );
  } catch (err) {
    return await failClosed(
      job,
      `final copy/verify failed: ${(err as Error).message}`,
      'error',
      engineVersion,
      signatureVersion,
    );
  }

  /** Persist a terminal verdict idempotently; state write is bound to attempt+version. */
  async function writeVerdict(
    j: FileScanJobData,
    scanStatus: ScanVerdict,
    targetStatus: 'available' | 'blocked' | 'quarantined',
    detail: string,
    engine: string | null,
    signature: string | null,
    final?: {
      finalObjectKey: string;
      finalVersionId: string;
      finalSha256: string;
      finalSizeBytes: number;
    },
  ): Promise<ScanJobResult> {
    return withTenant(pool, j.tenantId, async (client) => {
      // insert audit record (idempotent by job_id + file/attempt unique)
      await client.query(
        `INSERT INTO scan_result
           (id, tenant_id, file_id, upload_attempt, object_version_id, job_id,
            scan_status, engine_version, signature_version, result_detail, scanned_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
         ON CONFLICT (job_id) DO NOTHING`,
        [
          newUlid(),
          j.tenantId,
          j.fileId,
          j.uploadAttempt,
          j.versionId,
          j.jobId,
          scanStatus,
          engine,
          signature,
          detail.slice(0, 500),
        ],
      );
      // update file state only if attempt+version still current (stale guard at write time)
      let upd;
      if (final) {
        upd = await client.query(
          `UPDATE file_object SET
             status=$3, scan_status=$4, final_object_key=$5, final_version_id=$6,
             final_sha256=$7, final_size_bytes=$8, scan_engine_version=$9,
             scan_signature_version=$10, scan_result_detail=$11, scan_job_id=$12, scanned_at=now(),
             updated_at=now()
           WHERE id=$1 AND tenant_id=$2
             AND upload_attempt=$13 AND incoming_version_id=$14 AND status='scanning' RETURNING id`,
          [
            j.fileId,
            j.tenantId,
            targetStatus,
            scanStatus,
            final.finalObjectKey,
            final.finalVersionId,
            final.finalSha256,
            final.finalSizeBytes,
            engine,
            signature,
            detail.slice(0, 500),
            j.jobId,
            j.uploadAttempt,
            j.versionId,
          ],
        );
      } else {
        upd = await client.query(
          `UPDATE file_object SET
             status=$3, scan_status=$4, scan_engine_version=$5, scan_signature_version=$6,
             scan_result_detail=$7, scan_job_id=$8, scanned_at=now(), updated_at=now()
           WHERE id=$1 AND tenant_id=$2
             AND upload_attempt=$9 AND incoming_version_id=$10 AND status='scanning' RETURNING id`,
          [
            j.fileId,
            j.tenantId,
            targetStatus,
            scanStatus,
            engine,
            signature,
            detail.slice(0, 500),
            j.jobId,
            j.uploadAttempt,
            j.versionId,
          ],
        );
      }
      if ((upd.rowCount ?? 0) === 0) {
        return {
          code: 'stale',
          detail: 'state write rejected: attempt/version changed or not in scanning',
        };
      }
      return { code: targetStatus, verdict: scanStatus, detail };
    });
  }

  /** error/integrity fail: stay isolated (quarantined), never available. */
  async function failClosed(
    j: FileScanJobData,
    detail: string,
    _verdict: ScanVerdict,
    engine: string | null = null,
    signature: string | null = null,
  ): Promise<ScanJobResult> {
    return withTenant(pool, j.tenantId, async (client) => {
      await client.query(
        `INSERT INTO scan_result
           (id, tenant_id, file_id, upload_attempt, object_version_id, job_id,
            scan_status, engine_version, signature_version, result_detail, scanned_at)
         VALUES ($1,$2,$3,$4,$5,$6,'error',$7,$8,$9, now())
         ON CONFLICT (job_id) DO NOTHING`,
        [
          newUlid(),
          j.tenantId,
          j.fileId,
          j.uploadAttempt,
          j.versionId,
          j.jobId,
          engine,
          signature,
          detail.slice(0, 500),
        ],
      );
      const upd = await client.query(
        `UPDATE file_object SET
           status='quarantined', scan_status='error', scan_result_detail=$3,
           scan_job_id=$4, scanned_at=now(), updated_at=now()
         WHERE id=$1 AND tenant_id=$2
           AND upload_attempt=$5 AND incoming_version_id=$6 AND status='scanning' RETURNING id`,
        [j.fileId, j.tenantId, detail.slice(0, 500), j.jobId, j.uploadAttempt, j.versionId],
      );
      if ((upd.rowCount ?? 0) === 0) {
        return { code: 'stale', detail: `fail-closed write rejected (stale): ${detail}` };
      }
      return { code: 'quarantined', verdict: 'error', detail };
    });
  }
}
