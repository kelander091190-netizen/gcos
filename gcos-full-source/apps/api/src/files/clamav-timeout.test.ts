import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { Pool } from 'pg';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
} from '@aws-sdk/client-s3';
import { FileService } from './file.service';
import { AuthService } from '../auth/auth.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { newUlid, type FileScanJobData } from '@gcos/shared';
import type { processScanJob as ProcessScanJobFn, ScanContext } from '@gcos/scan-core';

/**
 * SUPPLEMENT — founder pre-acceptance gap (MVP-02.1).
 *
 * The 15-test suite simulates scan-service failure with a MISSING object (test 04),
 * not with a genuine ClamAV TIMEOUT. This file adds the missing REAL timeout case:
 * a local TCP stub accepts the clamd connection and consumes INSTREAM bytes but
 * NEVER returns a verdict, driving the real socket-level timeout in scanBuffer().
 *
 * It then drives processScanJob() end-to-end against REAL PostgreSQL (RLS) + MinIO
 * (versioned) to prove fail-closed: status != available, scan_status != clean, and
 * getDownloadUrl() refuses to mint a presigned URL.
 *
 * NOTE: @gcos/scan-core is imported DYNAMICALLY after CLAMAV_* env is pointed at the
 * stub, because clamd.ts reads HOST/PORT/TIMEOUT_MS as module-load constants.
 */
const gate =
  process.env.RUN_DB_TESTS === '1' &&
  process.env.RUN_S3_TESTS === '1' &&
  process.env.RUN_SCAN_TESTS === '1';
const describeTimeout = gate ? describe : describe.skip;

const CLEAN = Buffer.from('GCOS genuine clamd timeout probe — no malware present.');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describeTimeout('ClamAV genuine socket timeout fail-closed (supplement)', () => {
  let stub: Server;
  let stubPort: number;
  let pool: Pool;
  let admin: Pool;
  let s3: S3Client;
  let bucket: string;
  let files: FileService;
  let auth: AuthService;
  let processScanJob: typeof ProcessScanJobFn;
  let ctx: ScanContext;
  const createdKeys: string[] = [];
  const savedEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    // A clamd stub: replies to zVERSION quickly, but NEVER answers zINSTREAM.
    stub = createServer((socket) => {
      socket.on('data', (chunk) => {
        if (chunk.toString('latin1').includes('zVERSION')) {
          socket.write('ClamAV 1.4.7/28191/Thu Nov 20 06:24:39 2026\n');
        }
        // zINSTREAM: intentionally no response -> real socket timeout.
      });
      socket.on('error', () => undefined);
    });
    await new Promise<void>((resolve, reject) => {
      stub.once('error', reject);
      stub.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = stub.address();
    stubPort = typeof addr === 'object' && addr ? addr.port : 0;

    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 2 });
    bucket = process.env.MINIO_BUCKET ?? 'gcos-private';
    s3 = new S3Client({
      endpoint: `http://${process.env.MINIO_ENDPOINT ?? '127.0.0.1'}:${process.env.MINIO_PORT ?? '9000'}`,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.MINIO_ROOT_USER ?? 'gcosminio',
        secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? 'gcos_minio_dev_only',
      },
    });
    files = new FileService(pool, s3, bucket, {
      enqueue: async () => '',
      onApplicationShutdown: async () => undefined,
    } as never);
    auth = new AuthService(pool);
    ctx = { pool, s3, bucket };
    await admin.query(
      'TRUNCATE scan_result, product, file_object, store, merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE',
    );

    // Point clamd at the non-responsive stub BEFORE loading the module, and shorten
    // the timeout so the real socket timeout fires quickly (not the 30s default).
    for (const k of ['CLAMAV_HOST', 'CLAMAV_PORT', 'CLAMAV_TIMEOUT_MS'])
      savedEnv[k] = process.env[k];
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(stubPort);
    process.env.CLAMAV_TIMEOUT_MS = '600';
    vi.resetModules();
    ({ processScanJob } = await import('@gcos/scan-core'));
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => stub.close(() => resolve()));
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    for (const key of createdKeys) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    }
    const listed = await s3
      .send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: 'tenants/' }))
      .catch(() => null);
    for (const v of listed?.Versions ?? []) {
      await s3
        .send(new DeleteObjectCommand({ Bucket: bucket, Key: v.Key!, VersionId: v.VersionId }))
        .catch(() => undefined);
    }
    await pool.end();
    await admin.end();
    vi.resetModules();
  });

  it('16 clamd genuine socket timeout classifies to error verdict, never clean', async () => {
    const { scanBuffer } = await import('@gcos/scan-core');
    const started = Date.now();
    const outcome = await scanBuffer(CLEAN);
    const elapsed = Date.now() - started;
    // Real timeout: waited ~configured 600ms, not an instant connection refusal.
    expect(elapsed).toBeGreaterThanOrEqual(450);
    expect(elapsed).toBeLessThan(5000);
    expect(outcome.verdict).toBe('error');
    expect(outcome.raw.toLowerCase()).toContain('timeout');
    expect(outcome.verdict).not.toBe('clean');
  });

  it('17 clamd timeout fail-closed: quarantined/error and no download URL', async () => {
    const email = `timeout-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
    const reg = await auth.register(email, 'Passw0rd!1', '超时测试商户');
    const fid = newUlid();
    const key = `tenants/${reg.view.tenant_id}/incoming/${fid}/attempt-1.txt`;
    const p = await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: CLEAN, ContentType: 'text/plain' }),
    );
    createdKeys.push(key);
    const versionId = p.VersionId!;
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes,
          status, scan_status, upload_attempt, incoming_version_id, sha256)
       VALUES ($1,$2,$3,$4,'digital_delivery','timeout.txt','text/plain',$5,'scanning','scanning',1,$6,$7)`,
      [fid, reg.view.tenant_id, reg.view.user_id, key, CLEAN.length, versionId, sha(CLEAN)],
    );
    const job: FileScanJobData = {
      fileId: fid,
      tenantId: reg.view.tenant_id,
      uploadAttempt: 1,
      objectKey: key,
      versionId,
      expectedSha256: sha(CLEAN),
      expectedSizeBytes: CLEAN.length,
      contentType: 'text/plain',
      jobId: `timeout-${fid}`,
    };
    const res = await processScanJob(ctx, job);
    expect(res.code).toBe('quarantined');
    expect(res.verdict).toBe('error');
    const st = await admin.query('SELECT status, scan_status FROM file_object WHERE id=$1', [fid]);
    expect(st.rows[0].status).toBe('quarantined');
    expect(st.rows[0].scan_status).toBe('error');
    expect(st.rows[0].status).not.toBe('available');
    expect(st.rows[0].scan_status).not.toBe('clean');
    // No presigned URL may be minted after a timeout.
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, fid),
    ).rejects.toMatchObject({ status: 400 });
  });
});
