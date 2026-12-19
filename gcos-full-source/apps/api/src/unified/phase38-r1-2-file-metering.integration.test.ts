/* eslint-disable @typescript-eslint/no-explicit-any -- S3 stub dispatches heterogeneous commands */
/**
 * Phase38 R1.2 — REAL FileService metering on PG16 through a NestJS TestingModule.
 *
 * The objects under test are resolved from the container (`moduleRef.get`), not
 * constructed directly, and the metering bridge is asserted to be enabled. The
 * S3 client is a real S3Client (so presigning works) whose `send` is stubbed;
 * all business writes, quota reservations, confirmations and usage events go
 * to the real PostgreSQL database through DatabaseQuotaRepository.
 *
 * Requires SUB_RENEW_PG16_TEST_URL. SUBSCRIPTION_PERSISTENCE_MODE=postgres is
 * set BEFORE compile() so the bridge and the UnifiedModule repositories bind
 * to the PG-backed implementation.
 */
import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { forwardRef } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';

import { DATABASE_POOL, DatabaseModule } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { UnifiedModule } from './unified.module';
import { FileModule } from '../files/file.module';
import { MinioModule, S3_BUCKET, S3_CLIENT } from '../files/minio.module';
import { FileService } from '../files/file.service';
import { FileQuotaService } from '../files/file-quota.service';
import { ScanQueueService } from '../files/scan-queue';
import { RATE_LIMIT_STORE } from '../common/rate-limit/rate-limit-tokens';
import { InMemoryRateLimitStore } from '../common/rate-limit/rate-limit-store';
import { RateLimitModule } from '../common/rate-limit/rate-limit.module';
import { BusinessMeteringBridge } from './business-metering.bridge';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';

const URL = process.env.SUB_RENEW_PG16_TEST_URL;
const describePg = URL ? describe : describe.skip;

const T = '01J00000000000000000000F12';
const U = '01J00000000000000000000V12';
const SUB = '01J00000000000000000000S12';
const BUCKET = 'gcos-r1-2-test';

interface StoredObject {
  readonly bytes: Buffer;
  readonly contentType: string;
  readonly versionId: string;
}

const cleanBytes = () => Buffer.from('R1.2 clean plain text payload for metering.\n');
const sha256Of = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describePg('Phase38 R1.2 real FileService metering (NestJS + PG16)', () => {
  let pool: Pool;
  let moduleRef: TestingModule;
  let files: FileService;
  let bridge: BusinessMeteringBridge;
  let quota: FileQuotaService;
  let s3: S3Client;

  const objects = new Map<string, StoredObject>();
  let headMode: 'ok' | 'not-found' | 'no-version' = 'ok';
  let failGetObject = false;

  beforeAll(async () => {
    // Must happen BEFORE compile(): BusinessMeteringBridge and the
    // UnifiedModule repository factories read this switch at construction.
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';

    pool = new Pool({ connectionString: URL, max: 20 });
    await pool.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,$2,'x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [U, 'r12-file-metering@example.invalid'],
    );
    await pool.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
       VALUES ($1,$2,'R12_FILE_METERING','active',now()) ON CONFLICT (id) DO NOTHING`,
      [T, U],
    );
    // core@v1 publishes a real file_storage_mb limit in the server catalogue.
    await pool.query(
      `INSERT INTO public.merchant_subscription
         (id,tenant_id,plan_id,plan_version,features,entitlements,usage_limits,
          allow_pause,allow_downgrade,state,effective_from)
       VALUES ($1,$2,'core','v1','[]'::jsonb,'[]'::jsonb,
               '{"file_storage_mb":100,"API_CALLS":1000}'::jsonb,
               true,true,'ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, T],
    );

    s3 = new S3Client({
      region: 'us-east-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    // Presigning uses client.config/middlewareStack (untouched); only object IO
    // is stubbed. No MinIO network dependency.
    vi.spyOn(s3, 'send').mockImplementation(async (command: any) => {
      if (command instanceof HeadObjectCommand) {
        if (headMode === 'not-found') throw new Error('NoSuchKey');
        const stored = objects.get(String(command.input.Key ?? ''));
        if (!stored) throw new Error('NoSuchKey');
        return {
          VersionId: headMode === 'no-version' ? undefined : stored.versionId,
          ContentLength: stored.bytes.length,
          ContentType: stored.contentType,
        } as never;
      }
      if (command instanceof GetObjectCommand) {
        if (failGetObject) throw new Error('GetObjectUnavailable');
        const stored = objects.get(String(command.input.Key ?? ''));
        if (!stored) throw new Error('NoSuchKey');
        return { Body: Readable.from([stored.bytes]) } as never;
      }
      throw new Error('unsupported S3 command');
    });

    moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        RateLimitModule,
        MinioModule,
        UnifiedModule,
        forwardRef(() => FileModule),
      ],
    })
      .overrideProvider(DATABASE_POOL)
      .useValue(pool)
      .overrideProvider(PLATFORM_DATABASE_POOL)
      .useValue({ query: async () => ({ rows: [] }) } as never)
      .overrideProvider(S3_CLIENT)
      .useValue(s3)
      .overrideProvider(S3_BUCKET)
      .useValue(BUCKET)
      .overrideProvider(ScanQueueService)
      .useValue({ enqueue: async () => 'stub-job' })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new InMemoryRateLimitStore())
      .overrideProvider(BusinessMeteringBridge)
      .useFactory({
        factory: (
          injectedPool: typeof pool,
          quotaService: DbQuotaEnforcementService,
          quotaRepo: DatabaseQuotaRepository,
        ) => new BusinessMeteringBridge(injectedPool, quotaService, quotaRepo),
        inject: [DATABASE_POOL, DbQuotaEnforcementService, DatabaseQuotaRepository],
      })
      .compile();

    files = moduleRef.get(FileService);
    bridge = moduleRef.get(BusinessMeteringBridge);
    quota = moduleRef.get(FileQuotaService);
    expect(bridge.isEnabled()).toBe(true);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM public.usage_event WHERE tenant_id=$1', [T]);
    // file_security_event is append-only by design (migration 0064). The
    // security trigger correctly refuses DELETE; tests must not bypass it.
    await pool.query('DELETE FROM public.quota_reservation WHERE tenant_id=$1', [T]);
    await pool.query('DELETE FROM public.file_object WHERE tenant_id=$1', [T]);
    await pool.query('DELETE FROM public.merchant_subscription WHERE tenant_id=$1', [T]);
    await pool.query('DELETE FROM public.tenant WHERE id=$1', [T]);
    await pool.query('DELETE FROM public.app_user WHERE id=$1', [U]);
    await pool.end();
  });

  beforeEach(async () => {
    objects.clear();
    headMode = 'ok';
    failGetObject = false;
    await pool.query('DELETE FROM public.usage_event WHERE tenant_id=$1', [T]);
    // file_security_event is append-only; never DELETE it in test cleanup.
    await pool.query('DELETE FROM public.quota_reservation WHERE tenant_id=$1', [T]);
    await pool.query('DELETE FROM public.file_object WHERE tenant_id=$1', [T]);
  });

  async function newIntent(
    bytes: Buffer = cleanBytes(),
    contentType = 'text/plain',
    filename = 'meter.txt',
  ) {
    const intent = await files.createUploadIntent(U, T, {
      filename,
      contentType,
      sizeBytes: bytes.length,
      purpose: 'digital_delivery',
    });
    objects.set(intent.file.object_key, { bytes, contentType, versionId: `v1-${intent.file.id}` });
    return intent;
  }

  const confirm = (fileId: string, bytes: Buffer, contentType = 'text/plain') =>
    files.confirmUpload(U, T, fileId, {
      sizeBytes: bytes.length,
      contentType,
      sha256: sha256Of(bytes),
    });

  async function reservationState(fileId: string): Promise<string | null> {
    const r = await pool.query(
      `SELECT state FROM public.quota_reservation
        WHERE tenant_id=$1 AND idempotency_key=$2`,
      [T, `file_storage_mb:${fileId}`],
    );
    return (r.rows[0]?.state as string | undefined) ?? null;
  }

  async function usageCount(): Promise<number> {
    const r = await pool.query(
      `SELECT count(*)::int AS n FROM public.usage_event
        WHERE tenant_id=$1 AND metric='file_storage_mb'`,
      [T],
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  it('01 intent reserves + confirmed upload meters exactly one trusted usage in the business tx', async () => {
    const bytes = cleanBytes();
    const memBefore = quota.usageFor(T);
    const intent = await newIntent(bytes);
    expect(intent.upload_url).toContain('http');
    expect(await reservationState(intent.file.id)).toBe('RESERVED');
    expect(quota.usageFor(T).reservedBytes - memBefore.reservedBytes).toBe(bytes.length);

    const view = await confirm(intent.file.id, bytes);
    expect(view.status).toBe('quarantined');
    expect(view.scan_status).toBe('pending');
    expect(await reservationState(intent.file.id)).toBe('CONFIRMED');
    expect(await usageCount()).toBe(1);
    const memAfter = quota.usageFor(T);
    expect(memAfter.reservedBytes - memBefore.reservedBytes).toBe(0);
    expect(memAfter.usedBytes - memBefore.usedBytes).toBe(bytes.length);
  });

  it('02 definite failure (HEAD not found) releases reservation with zero usage', async () => {
    const bytes = cleanBytes();
    const memBefore = quota.usageFor(T);
    const intent = await newIntent(bytes);
    headMode = 'not-found';
    await expect(confirm(intent.file.id, bytes)).rejects.toThrow();
    expect(await reservationState(intent.file.id)).toBe('RELEASED');
    expect(await usageCount()).toBe(0);
    expect(quota.usageFor(T).reservedBytes - memBefore.reservedBytes).toBe(0);
  });

  it('03 definite failure (sha256 mismatch) releases reservation with zero usage', async () => {
    const bytes = cleanBytes();
    const intent = await newIntent(bytes);
    // Tamper with the CONTENT but keep the exact same byte length so the
    // size check passes and the integrity (sha256) check is the failure.
    const tampered = Buffer.from(bytes);
    tampered[0] = tampered[0] === 0x52 ? 0x53 : 0x52; // flip 'R'
    objects.set(intent.file.object_key, {
      bytes: tampered,
      contentType: 'text/plain',
      versionId: `v1-${intent.file.id}`,
    });
    await expect(confirm(intent.file.id, bytes)).rejects.toThrow(/sha256 mismatch/i);
    expect(await reservationState(intent.file.id)).toBe('RELEASED');
    expect(await usageCount()).toBe(0);
  });

  it('04 missing reservation fails closed: no usage and the business row stays pending', async () => {
    const bytes = cleanBytes();
    const intent = await newIntent(bytes);
    await pool.query(
      `DELETE FROM public.quota_reservation WHERE tenant_id=$1 AND idempotency_key=$2`,
      [T, `file_storage_mb:${intent.file.id}`],
    );
    await expect(confirm(intent.file.id, bytes)).rejects.toThrow();
    expect(await reservationState(intent.file.id)).toBeNull();
    expect(await usageCount()).toBe(0);
    expect((await files.getOwned(U, T, intent.file.id)).status).toBe('pending');
  });

  it('05 repeated confirm never double-meters and never releases a CONFIRMED reservation', async () => {
    const bytes = cleanBytes();
    const intent = await newIntent(bytes);
    await confirm(intent.file.id, bytes);
    expect(await usageCount()).toBe(1);

    await expect(confirm(intent.file.id, bytes)).rejects.toThrow(/not in pending/i);
    expect(await usageCount()).toBe(1);
    expect(await reservationState(intent.file.id)).toBe('CONFIRMED');
  });

  it('06 repeated failing confirm is idempotent: no double release, no state damage', async () => {
    const bytes = cleanBytes();
    const memBefore = quota.usageFor(T);
    const intent = await newIntent(bytes);
    const stored = objects.get(intent.file.object_key)!;
    objects.set(intent.file.object_key, {
      ...stored,
      bytes: Buffer.concat([bytes, Buffer.from('x')]),
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(confirm(intent.file.id, bytes)).rejects.toThrow(/size mismatch/i);
    }
    expect(await reservationState(intent.file.id)).toBe('RELEASED');
    expect(await usageCount()).toBe(0);
    expect((await files.getOwned(U, T, intent.file.id)).status).toBe('pending');
    // Reserved once at intent, released exactly once despite two failures.
    expect(quota.usageFor(T).reservedBytes - memBefore.reservedBytes).toBe(0);
  });

  it('07 classifyUpload violation persists a blocked file, releases and meters zero', async () => {
    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
    const intent = await newIntent(pdfBytes, 'application/pdf', 'mislabeled.txt');
    const view = await confirm(intent.file.id, pdfBytes, 'application/pdf');
    expect(view.status).toBe('quarantined');
    expect(view.scan_status).toBe('error');
    expect(await reservationState(intent.file.id)).toBe('RELEASED');
    expect(await usageCount()).toBe(0);
  });

  it('08 getSignedUrl failure releases the fresh DB reservation and leaks no memory quota', async () => {
    const bytes = cleanBytes();
    const memBefore = quota.usageFor(T);
    const originalConfig = (s3 as any).config;
    Object.defineProperty(s3, 'config', {
      configurable: true,
      get: () => {
        throw new Error('presign-failed');
      },
    });
    try {
      await expect(
        files.createUploadIntent(U, T, {
          filename: 'presign.txt',
          contentType: 'text/plain',
          sizeBytes: bytes.length,
          purpose: 'digital_delivery',
        }),
      ).rejects.toThrow();
    } finally {
      Object.defineProperty(s3, 'config', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: originalConfig,
      });
    }
    const r = await pool.query(
      `SELECT idempotency_key, state FROM public.quota_reservation
        WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 1`,
      [T],
    );
    expect(String(r.rows[0]?.idempotency_key ?? '')).toMatch(/^file_storage_mb:/);
    expect(r.rows[0]?.state).toBe('RELEASED');
    expect(quota.usageFor(T).reservedBytes - memBefore.reservedBytes).toBe(0);
  });
});
