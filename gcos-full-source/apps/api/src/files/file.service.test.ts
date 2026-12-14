import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { Job, Worker as BullWorker } from 'bullmq';
import {
  S3Client,
  DeleteObjectCommand,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectVersionsCommand,
} from '@aws-sdk/client-s3';
import { FileService } from './file.service';
import { ScanQueueService } from './scan-queue';
import { AuthService } from '../auth/auth.service';
import { ProductService } from '../product/product.service';
import { StoreService } from '../store/store.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { FILE_SCAN_QUEUE, newUlid, type FileScanJobData } from '@gcos/shared';
import { processScanJob, type ScanContext } from '@gcos/scan-core';
import type { CreateStoreDto } from '../store/store.dto';
import type { CreateProductDto } from '../product/product.dto';

interface RegResult {
  view: { user_id: string; tenant_id: string };
}
interface StatusRow {
  status: string;
  scan_status: string;
}

/**
 * REAL integration tests for MVP-02.1 file security.
 * Requires: RUN_DB_TESTS=1 RUN_S3_TESTS=1 RUN_SCAN_TESTS=1
 * Uses REAL PostgreSQL (gcos_test, RLS), REAL MinIO (versioned private bucket),
 * REAL ClamAV (clamd TCP), REAL Redis/BullMQ. NO mocks.
 */
const gate =
  process.env.RUN_DB_TESTS === '1' &&
  process.env.RUN_S3_TESTS === '1' &&
  process.env.RUN_SCAN_TESTS === '1';
const describeScan = gate ? describe : describe.skip;

const CLEAN = Buffer.from('GCOS clean integration payload — no malware present.');
const EICAR = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describeScan('FileService security integration (real PG + MinIO + ClamAV + BullMQ)', () => {
  let pool: Pool;
  let admin: Pool;
  let s3: S3Client;
  let bucket: string;
  let queue: ScanQueueService;
  let worker: BullWorker<FileScanJobData, Record<string, unknown>>;
  let ctx: ScanContext;
  let files: FileService;
  let auth: AuthService;
  let products: ProductService;
  let stores: StoreService;
  const createdKeys: string[] = [];
  const seen: Array<{ job: FileScanJobData; result: unknown }> = [];

  beforeAll(() => {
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
    ctx = { pool, s3, bucket };
    queue = new ScanQueueService();
    files = new FileService(pool, s3, bucket, queue);
    auth = new AuthService(pool);
    stores = new StoreService(pool);
    products = new ProductService(pool, files, {
      check: async () => ({ category: null, status: 'allowed', policyVersion: 'test' }),
    } as never);
    // Real BullMQ Worker consuming the same queue the API produces to.
    worker = new BullWorker<FileScanJobData, Record<string, unknown>>(
      FILE_SCAN_QUEUE,
      async (job: Job<FileScanJobData>) => {
        const result = await processScanJob(ctx, job.data);
        seen.push({ job: job.data, result });
        return { jobId: job.id, ...result } as Record<string, unknown>;
      },
      {
        connection: {
          host: process.env.REDIS_HOST ?? 'localhost',
          port: Number(process.env.REDIS_PORT ?? '6379'),
          maxRetriesPerRequest: null,
        },
        concurrency: 2,
      },
    );
    worker.on('failed', (job, err) => {
      // eslint-disable-next-line no-console
      console.error(`[test-worker] job ${job?.id} failed: ${err.message}`);
    });
  });

  afterAll(async () => {
    await worker.close();
    await queue.onApplicationShutdown();
    for (const key of createdKeys) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    }
    // clean versioned leftovers
    for (const prefix of ['tenants/', 'gcos-verify/']) {
      const listed = await s3
        .send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: prefix }))
        .catch(() => null);
      for (const v of listed?.Versions ?? []) {
        await s3
          .send(new DeleteObjectCommand({ Bucket: bucket, Key: v.Key!, VersionId: v.VersionId }))
          .catch(() => undefined);
      }
    }
    await pool.end();
    await admin.end();
  });

  beforeEach(async () => {
    seen.length = 0;
    await admin.query(
      'TRUNCATE scan_result, product, file_object, store, merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE',
    );
  });

  const uniq = (t: string) => `${t}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
  async function register() {
    return auth.register(uniq('u'), 'Passw0rd!1', '安全测试商户');
  }
  async function uploadBytes(key: string, contentType: string, bytes: Buffer): Promise<string> {
    const r = await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType }),
    );
    createdKeys.push(key);
    return r.VersionId!;
  }
  async function uploadConfirm(
    reg: RegResult,
    bytes: Buffer,
    contentType: string,
    purpose: 'digital_delivery' | 'product_cover',
  ) {
    const intent = await files.createUploadIntent(reg.view.user_id, reg.view.tenant_id, {
      filename: 'f.bin',
      contentType,
      sizeBytes: bytes.length,
      purpose,
    });
    await uploadBytes(intent.file.object_key, contentType, bytes);
    const confirmed = await files.confirmUpload(
      reg.view.user_id,
      reg.view.tenant_id,
      intent.file.id,
      {
        sizeBytes: bytes.length,
        contentType,
      },
    );
    return { intent, confirmed };
  }
  async function waitStatus(
    fileId: string,
    wanted: string[],
    timeoutMs = 20000,
  ): Promise<StatusRow> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const row = await admin.query('SELECT status, scan_status FROM file_object WHERE id=$1', [
        fileId,
      ]);
      if (row.rows[0] && wanted.includes(row.rows[0].status)) return row.rows[0];
      await new Promise((r) => setTimeout(r, 200));
    }
    const row = await admin.query('SELECT status, scan_status FROM file_object WHERE id=$1', [
      fileId,
    ]);
    throw new Error(`timeout waiting for ${wanted}, got ${JSON.stringify(row.rows[0])}`);
  }
  async function makeProduct(reg: RegResult, fileId: string) {
    const store = await stores.create(reg.view.user_id, reg.view.tenant_id, {
      name: 'Store',
      slug: `s-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    } as CreateStoreDto);
    return products.create(reg.view.user_id, reg.view.tenant_id, {
      storeId: store.id,
      name: 'P',
      amountMinor: 100,
      pricingCurrency: 'USD',
      type: 'digital',
      status: 'active',
      digitalFileId: fileId,
    } as CreateProductDto);
  }
  /** Seed a file directly in 'scanning' state with real MinIO bytes, WITHOUT enqueueing. */
  async function seedScanningFile(reg: RegResult, bytes: Buffer, contentType: string) {
    const fid = newUlid();
    const key = `tenants/${reg.view.tenant_id}/incoming/${fid}/attempt-1.txt`;
    const p = await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType }),
    );
    createdKeys.push(key);
    const versionId = p.VersionId!;
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes,
          status, scan_status, upload_attempt, incoming_version_id, sha256)
       VALUES ($1,$2,$3,$4,'digital_delivery','seed.txt',$5,$6,'scanning','scanning',1,$7,$8)`,
      [
        fid,
        reg.view.tenant_id,
        reg.view.user_id,
        key,
        contentType,
        bytes.length,
        versionId,
        sha(bytes),
      ],
    );
    return { fid, key, versionId };
  }

  it('01 clean file scans to available/clean (real ClamAV)', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    expect(confirmed.status).toBe('quarantined');
    const st = await waitStatus(confirmed.id, ['available']);
    expect(st.scan_status).toBe('clean');
    const row = await admin.query(
      'SELECT final_object_key, final_version_id, scan_engine_version, scan_signature_version FROM file_object WHERE id=$1',
      [confirmed.id],
    );
    expect(row.rows[0].final_object_key).toContain('/final/');
    expect(row.rows[0].final_version_id).toBeTruthy();
    expect(row.rows[0].scan_engine_version).toMatch(/^\d+\.\d+/);
    expect(row.rows[0].scan_signature_version).toMatch(/^\d+$/);
  });

  it('02 EICAR detected by real ClamAV -> blocked/infected (record verdict)', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, EICAR, 'text/plain', 'digital_delivery');
    const st = await waitStatus(confirmed.id, ['blocked']);
    expect(st.scan_status).toBe('infected');
    const detail = await admin.query('SELECT scan_result_detail FROM file_object WHERE id=$1', [
      confirmed.id,
    ]);
    expect((detail.rows[0].scan_result_detail as string).toLowerCase()).toContain('eicar');
  });

  it('03 infected file cannot be downloaded', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, EICAR, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['blocked']);
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, confirmed.id),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('04 scan-service failure (unreadable object) fails closed -> error, not downloadable', async () => {
    const reg = await register();
    const { fid, versionId } = await seedScanningFile(reg, CLEAN, 'text/plain');
    // Real attempt/version passes the stale guard, but the object key cannot be read
    // -> fail-closed to quarantined/error (simulates scan service being unable to read).
    const job: FileScanJobData = {
      fileId: fid,
      tenantId: reg.view.tenant_id,
      uploadAttempt: 1,
      objectKey: `tenants/${reg.view.tenant_id}/incoming/${fid}/missing-${Date.now()}.txt`,
      versionId,
      expectedSha256: sha(CLEAN),
      expectedSizeBytes: CLEAN.length,
      contentType: 'text/plain',
      jobId: `bogus-${fid}`,
    };
    const res = await processScanJob(ctx, job);
    expect(res.code).toBe('quarantined');
    const st = await admin.query('SELECT status, scan_status FROM file_object WHERE id=$1', [fid]);
    expect(st.rows[0].status).toBe('quarantined');
    expect(st.rows[0].scan_status).toBe('error');
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, fid),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('05 duplicate/replayed scan callback is idempotent', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    const row = await admin.query(
      'SELECT upload_attempt, incoming_version_id FROM file_object WHERE id=$1',
      [confirmed.id],
    );
    const job: FileScanJobData = {
      fileId: confirmed.id,
      tenantId: reg.view.tenant_id,
      uploadAttempt: Number(row.rows[0].upload_attempt),
      objectKey: `tenants/${reg.view.tenant_id}/incoming/${confirmed.id}/attempt-1.txt`,
      versionId: row.rows[0].incoming_version_id,
      expectedSha256: sha(CLEAN),
      expectedSizeBytes: CLEAN.length,
      contentType: 'text/plain',
      jobId: `scan-${confirmed.id}-a1-v${row.rows[0].incoming_version_id}`,
    };
    await processScanJob(ctx, job);
    const second = await processScanJob(ctx, job);
    expect(second.code).toBe('duplicate');
    const n = await admin.query('SELECT count(*)::int AS n FROM scan_result WHERE file_id=$1', [
      confirmed.id,
    ]);
    expect(n.rows[0].n).toBe(1);
  });

  it('06 forged scan result (wrong attempt/version) is rejected', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    // Forged job with a fake version must be discarded (stale), never flip state.
    const forged: FileScanJobData = {
      fileId: confirmed.id,
      tenantId: reg.view.tenant_id,
      uploadAttempt: 1,
      objectKey: `tenants/${reg.view.tenant_id}/incoming/${confirmed.id}/attempt-1.txt`,
      versionId: 'forged-version',
      expectedSha256: sha(CLEAN),
      expectedSizeBytes: CLEAN.length,
      contentType: 'text/plain',
      jobId: `forged-${confirmed.id}`,
    };
    const res = await processScanJob(ctx, forged);
    expect(res.code).toBe('stale');
    const st = await admin.query('SELECT status, scan_status FROM file_object WHERE id=$1', [
      confirmed.id,
    ]);
    expect(st.rows[0].status).toBe('available');
    expect(st.rows[0].scan_status).toBe('clean');
  });

  it('07 old scan job cannot overwrite a newer upload attempt', async () => {
    const reg = await register();
    const { fid } = await seedScanningFile(reg, CLEAN, 'text/plain');
    // Force into an isolated state then rescan (attempt 2).
    await admin.query(
      `UPDATE file_object SET status='blocked', scan_status='infected' WHERE id=$1`,
      [fid],
    );
    const rescanned = await files.rescan(reg.view.user_id, reg.view.tenant_id, fid);
    expect(rescanned.upload_attempt).toBe(2);
    // Old attempt-1 job must be stale.
    const old: FileScanJobData = {
      fileId: fid,
      tenantId: reg.view.tenant_id,
      uploadAttempt: 1,
      objectKey: `tenants/${reg.view.tenant_id}/incoming/${fid}/attempt-1.txt`,
      versionId: 'old-version',
      expectedSha256: sha(CLEAN),
      expectedSizeBytes: CLEAN.length,
      contentType: 'text/plain',
      jobId: `old-${fid}`,
    };
    const res = await processScanJob(ctx, old);
    expect(res.code).toBe('stale');
    // Let the rescan's attempt-2 job settle so no job dangles into the next test.
    await waitStatus(fid, ['available', 'blocked', 'quarantined']);
  });

  it('08 scanning/quarantined file cannot be downloaded', async () => {
    const reg = await register();
    const { fid } = await seedScanningFile(reg, CLEAN, 'text/plain');
    // A file in scanning state (not yet clean) must not yield a download URL.
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, fid),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('09 cross-tenant download is denied', async () => {
    const a = await register();
    const b = await register();
    const { confirmed } = await uploadConfirm(a, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    await makeProduct(a, confirmed.id);
    await expect(
      files.getDownloadUrl(b.view.user_id, b.view.tenant_id, confirmed.id),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('10 file with no product association cannot be downloaded', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, confirmed.id),
    ).rejects.toMatchObject({ status: 400 });
    await makeProduct(reg, confirmed.id);
    const dl = await files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, confirmed.id);
    expect(dl.download_url).toContain('X-Amz-Signature');
  });

  it('11 legacy unscanned (isolated) file cannot be downloaded', async () => {
    const reg = await register();
    const { fid } = await seedScanningFile(reg, CLEAN, 'text/plain');
    // Simulate a legacy row isolated by migration 0005 (no real scan record).
    await admin.query(
      `UPDATE file_object SET status='quarantined', scan_status='pending', final_object_key=NULL, final_version_id=NULL WHERE id=$1`,
      [fid],
    );
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, fid),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('12 overwriting incoming object does not contaminate the scanned version', async () => {
    const reg = await register();
    const { fid, key, versionId } = await seedScanningFile(reg, CLEAN, 'text/plain');
    // Overwrite the SAME incoming key with infected bytes -> new version exists.
    await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: EICAR, ContentType: 'text/plain' }),
    );
    // The job pins the original clean version; scanning must use it, not the overwritten one.
    const job: FileScanJobData = {
      fileId: fid,
      tenantId: reg.view.tenant_id,
      uploadAttempt: 1,
      objectKey: key,
      versionId,
      expectedSha256: sha(CLEAN),
      expectedSizeBytes: CLEAN.length,
      contentType: 'text/plain',
      jobId: `scan-${fid}`,
    };
    const res = await processScanJob(ctx, job);
    expect(res.code).toBe('available');
    const row = await admin.query(
      'SELECT final_object_key, final_sha256 FROM file_object WHERE id=$1',
      [fid],
    );
    expect(row.rows[0].final_sha256).toBe(sha(CLEAN));
    expect(row.rows[0].final_sha256).not.toBe(sha(EICAR));
  });

  it('13 final bytes equal scanned bytes; final key is server-only (no browser PUT)', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    const row = await admin.query(
      'SELECT final_object_key, final_version_id, final_sha256, final_size_bytes FROM file_object WHERE id=$1',
      [confirmed.id],
    );
    const obj = await s3.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: row.rows[0].final_object_key,
        VersionId: row.rows[0].final_version_id,
      }),
    );
    const chunks: Buffer[] = [];
    for await (const c of obj.Body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(c));
    const finalBytes = Buffer.concat(chunks);
    expect(sha(finalBytes)).toBe(row.rows[0].final_sha256);
    expect(finalBytes.length).toBe(CLEAN.length);
    // Upload intent must only ever target an incoming key, never final.
    const intent = await files.createUploadIntent(reg.view.user_id, reg.view.tenant_id, {
      filename: 'x.txt',
      contentType: 'text/plain',
      sizeBytes: CLEAN.length,
      purpose: 'digital_delivery',
    });
    expect(intent.file.object_key).toContain('/incoming/');
    expect(intent.file.object_key).not.toContain('/final/');
  });

  it('14 skipped is never clean / never downloadable', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    // Forcing scan_status='skipped' makes download fail (skipped never equals clean).
    await admin.query(`UPDATE file_object SET scan_status='skipped' WHERE id=$1`, [confirmed.id]);
    await expect(
      files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, confirmed.id),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      files.assertAttachable(reg.view.tenant_id, confirmed.id, 'digital_delivery'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('15 download URL pins the exact final VersionId', async () => {
    const reg = await register();
    const { confirmed } = await uploadConfirm(reg, CLEAN, 'text/plain', 'digital_delivery');
    await waitStatus(confirmed.id, ['available']);
    await makeProduct(reg, confirmed.id);
    const row = await admin.query('SELECT final_version_id FROM file_object WHERE id=$1', [
      confirmed.id,
    ]);
    const dl = await files.getDownloadUrl(reg.view.user_id, reg.view.tenant_id, confirmed.id);
    expect(dl.download_url).toContain('versionId=');
    expect(dl.download_url).toContain(encodeURIComponent(row.rows[0].final_version_id));
  });
});
