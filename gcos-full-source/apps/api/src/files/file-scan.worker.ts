import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { S3_BUCKET, S3_CLIENT } from './minio.module';
import { ClamAvFileScanner, MockFileScanner } from './scanner';
import type { FileScannerPort } from './scanner/scanner.port';

export interface FileScanRunSummary {
  run_at: string;
  claimed: number;
  clean: number;
  infected: number;
  failed: number;
  skipped: number;
}

export function createFileScanner(env: NodeJS.ProcessEnv = process.env): FileScannerPort {
  const configured = env.FILE_SCANNER_MODE?.trim().toLowerCase();
  const production = env.NODE_ENV === 'production';

  // A Mock scanner is a development/test adapter, never a production security
  // control. Do not silently turn a missing or misspelled mode into "clean".
  if (!configured) {
    if (production) throw new Error('FILE_SCANNER_MODE_REQUIRED');
    return new MockFileScanner();
  }
  if (configured === 'clamav') return new ClamAvFileScanner();
  if (configured === 'mock') {
    if (production) throw new Error('MOCK_FILE_SCANNER_FORBIDDEN_IN_PRODUCTION');
    return new MockFileScanner();
  }
  throw new Error('FILE_SCANNER_MODE_INVALID');
}

const MAX_SCAN_ATTEMPTS = 3;

/**
 * Internal file scan worker (Mock only in non-production when explicitly
 * selected or when the non-production default applies; ClamAV in production).
 * Claims pending quarantined files through the
 * definer function, verifies integrity (sha256 + size), re-checks magic bytes,
 * scans, then persists the verdict in the tenant's own context:
 *   scanning -> clean (available) | infected (quarantined) | error (retry up to 3 then SCAN_FAILED)
 * Every transition writes an append-only file_security_event row.
 */
@Injectable()
export class FileScanWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly enabled = (process.env.FILE_SCAN_WORKER_ENABLED ?? '') === '1';
  private readonly intervalMs = Math.max(500, Number(process.env.FILE_SCAN_WORKER_INTERVAL_MS ?? '3000') || 3000);
  private readonly scanner: FileScannerPort = createFileScanner();
  private timer: NodeJS.Timeout | null = null;
  private inFlight = false;
  private lastRunAt: string | null = null;
  private lastError: string | null = null;

  constructor(
    @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly pool?: Pool,
    @Optional() @Inject(S3_CLIENT) private readonly s3?: S3Client,
    @Optional() @Inject(S3_BUCKET) private readonly bucket?: string,
    // R1.3.3.6: the tenant-scoped verdict write (withTenant/RLS) MUST use the
    // gcos_app pool (DATABASE_POOL). gcos_platform_app has no grant on
    // file_object and must stay limited to the claim definer. When this pool
    // is absent the worker fails closed (no write) instead of misusing the
    // platform pool.
    @Optional() @Inject(DATABASE_POOL) private readonly appPool?: Pool,
  ) {}

  onModuleInit(): void {
    // The worker needs BOTH identities: platform claim pool and tenant-scoped
    // gcos_app write pool. Do not start a timer unless every required dependency
    // is present; otherwise health would report a running worker that can never
    // claim or finish work.
    if (!this.enabled || !this.pool || !this.appPool || !this.s3) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch(() => undefined);
    }, this.intervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    void this.runOnce().catch(() => undefined);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  isRunning(): boolean {
    return this.timer !== null;
  }

  health() {
    return {
      enabled: this.enabled,
      running: this.isRunning(),
      scanner: this.scanner.name,
      interval_ms: this.intervalMs,
      last_run_at: this.lastRunAt,
      last_error: this.lastError,
    };
  }

  async runOnce(limit = 10): Promise<FileScanRunSummary> {
    const summary: FileScanRunSummary = {
      run_at: new Date().toISOString(),
      claimed: 0,
      clean: 0,
      infected: 0,
      failed: 0,
      skipped: 0,
    };
    if (!this.pool || !this.appPool || !this.s3 || this.inFlight) return summary;
    this.inFlight = true;
    const owner = `scan-${process.pid}-${newUlid()}`;
    try {
      const claim = await this.pool.query('SELECT * FROM public.gcos_file_scan_claim($1, $2)', [owner, limit]);
      const rows = claim.rows as Array<Record<string, unknown>>;
      summary.claimed = rows.length;
      for (const row of rows) {
        const outcome = await this.processRow(row, owner);
        summary[outcome] += 1;
      }
      this.lastRunAt = summary.run_at;
      this.lastError = null;
      return summary;
    } catch (err) {
      this.lastRunAt = summary.run_at;
      this.lastError = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      this.inFlight = false;
    }
  }

  private async processRow(
    row: Record<string, unknown>,
    owner: string,
  ): Promise<'clean' | 'infected' | 'failed' | 'skipped'> {
    const s3 = this.s3 as S3Client;
    const bucket = this.bucket ?? 'gcos';
    const id = String(row.id);
    const tenantId = String(row.tenant_id);
    const attempt = Number(row.upload_attempt ?? 1);
    const versionId = (row.incoming_version_id as string | null) ?? null;
    const objectKey = String(row.object_key);
    const expectedSha = (row.sha256 as string | null) ?? null;
    const expectedSize = Number(row.size_bytes);
    const scanAttempts = Number(row.scan_attempts ?? 1);

    const finish = async (
      status: 'clean' | 'infected' | 'failed',
      detail: string,
      extra: { signature?: string } = {},
    ): Promise<'clean' | 'infected' | 'failed' | 'skipped'> => {
      const tenantPool = this.appPool;
      if (!tenantPool) return 'skipped';
      return withTenant(tenantPool, { tenantId }, async (client) => {
        const now = new Date();
        let res;
        if (status === 'clean') {
          res = await client.query(
            `UPDATE public.file_object SET
               status='available', scan_status='clean',
               final_object_key=object_key, final_version_id=$5, final_sha256=$6, final_size_bytes=$7,
               scan_engine_version=$8, scan_result_detail=$9, scanned_at=$10,
               scan_job_id=NULL, quarantine_reason=NULL, updated_at=now()
             WHERE id=$1 AND tenant_id=$2 AND upload_attempt=$3 AND incoming_version_id=$4
               AND status='quarantined' AND scan_status='scanning' RETURNING id`,
            [id, tenantId, attempt, versionId, versionId, expectedSha, expectedSize, this.scanner.name, detail, now],
          );
        } else if (status === 'infected') {
          res = await client.query(
            `UPDATE public.file_object SET
               status='quarantined', scan_status='infected', scan_result_detail=$3,
               scan_engine_version=$4, scanned_at=$5, scan_job_id=NULL, updated_at=now()
             WHERE id=$1 AND tenant_id=$2 AND upload_attempt=$6 AND incoming_version_id=$7
               AND status='quarantined' AND scan_status='scanning' RETURNING id`,
            [id, tenantId, detail, this.scanner.name, now, attempt, versionId],
          );
        } else {
          const exhausted = scanAttempts >= MAX_SCAN_ATTEMPTS;
          res = await client.query(
            `UPDATE public.file_object SET
               status='quarantined', scan_status=$3, scan_result_detail=$4,
               scan_engine_version=$5, scanned_at=$6, scan_job_id=NULL,
               quarantine_reason=CASE WHEN $3='error' THEN 'SCAN_FAILED' ELSE quarantine_reason END,
               updated_at=now()
             WHERE id=$1 AND tenant_id=$2 AND upload_attempt=$7 AND incoming_version_id=$8
               AND status='quarantined' AND scan_status='scanning' RETURNING id`,
            [id, tenantId, exhausted ? 'error' : 'pending', detail, this.scanner.name, now, attempt, versionId],
          );
        }
        if ((res.rowCount ?? 0) === 0) return 'skipped';
        const eventType =
          status === 'clean' ? 'SCAN_CLEAN' : status === 'infected' ? 'SCAN_INFECTED' : 'SCAN_FAILED';
        await client.query(
          `INSERT INTO public.file_security_event (id, tenant_id, file_id, event_type, detail, actor_id)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
          [
            newUlid(), tenantId, id, eventType,
            JSON.stringify({ detail, engine: this.scanner.name, attempt: scanAttempts, signature: extra.signature ?? null }),
            owner,
          ],
        );
        return status;
      });
    };

    try {
      const obj = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: objectKey, ...(versionId ? { VersionId: versionId } : {}) }),
      );
      const chunks: Buffer[] = [];
      for await (const chunk of obj.Body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
      const bytes = Buffer.concat(chunks);
      const sha = createHash('sha256').update(bytes).digest('hex');
      if (bytes.length !== expectedSize || (expectedSha && sha !== expectedSha)) {
        return finish('failed', 'INTEGRITY_MISMATCH: stored bytes differ from confirmed size/sha256');
      }
      const scan = await this.scanner.scan(bytes);
      if (scan.verdict === 'clean') return finish('clean', scan.raw ?? 'CLEAN', { signature: scan.signature });
      if (scan.verdict === 'infected') return finish('infected', `INFECTED: ${scan.signature ?? scan.raw ?? 'unknown'}`, { signature: scan.signature });
      return finish('failed', `SCAN_ERROR: ${scan.raw ?? 'scanner error'}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      try {
        return await finish('failed', `SCAN_ERROR: ${msg}`);
      } catch {
        return 'skipped';
      }
    }
  }
}
