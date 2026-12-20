/**
 * Phase38 R1.3.1 — real NestJS module media worker integration.
 *
 * Unlike the R1.3 worker test, this file does NOT manually construct the
 * worker. The real MediaModule (which imports the real UnifiedModule and
 * PlatformDatabaseModule) is compiled by NestJS, started, resolved through the
 * container, and shut down. Only the PostgreSQL connections are overridden
 * with explicit test pools; the worker, bridge, repository, quota service and
 * channel adapter are all container-owned real objects.
 */
import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { RATE_LIMIT_STORE } from '../common/rate-limit/rate-limit-tokens';
import { InMemoryRateLimitStore } from '../common/rate-limit/rate-limit-store';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { MediaDistributionWorker } from './distribution.worker';
import { MediaModule } from './media.module';
import { MockChannelAdapter } from './channel-adapter/mock-channel.adapter';
import { BusinessMeteringBridge } from '../unified/business-metering.bridge';
import { DatabaseQuotaRepository } from '../unified/database-quota.repository';
import { DbQuotaEnforcementService } from '../unified/db-quota-enforcement.service';
import { QuotaExpiryWorkerService } from '../unified/quota-expiry.worker';
import { UnifiedModule } from '../unified/unified.module';
import { ACTION_METRIC, type MeteredBusinessAction } from '../unified/trusted-usage-metering';

const BASE =
  process.env.R1_3_1_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_1_pg16_test';
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
};
function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = PW[role] ?? '';
  return u.toString();
}

const T = '01J00000000000000000000M61';
const OTHER = '01J00000000000000000000M62';
const USER = '01J00000000000000000000W61';
const SUB = '01J00000000000000000000S71';
const OCCURRED = '2026-12-20T12:00:00.000Z';

let appPool: Pool;
let seq = 0;
function ulid(): string {
  seq += 1;
  return `01J${String(seq).padStart(23, '0')}`;
}

@Global()
@Module({
  providers: [
    { provide: DATABASE_POOL, useFactory: () => appPool },
    { provide: RATE_LIMIT_STORE, useValue: new InMemoryRateLimitStore() },
  ],
  exports: [DATABASE_POOL, RATE_LIMIT_STORE],
})
class R131TestDbModule {}

describe('Phase38 R1.3.1 real MediaModule/UnifiedModule NestJS integration (PG16)', () => {
  let admin: Pool;
  let platformPool: Pool;
  let moduleRef: TestingModule;
  let worker: MediaDistributionWorker;
  let bridge: BusinessMeteringBridge;
  let adapter: MockChannelAdapter;
  let savedMode: string | undefined;
  let savedWorkerEnabled: string | undefined;
  let savedPlatformUrl: string | undefined;

  async function buildModule(): Promise<TestingModule> {
    if (appPool) await appPool.end().catch(() => undefined);
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 8 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 8 });

    const built = await Test.createTestingModule({
      imports: [R131TestDbModule, MediaModule, UnifiedModule],
    })
      .overrideProvider(PLATFORM_DATABASE_POOL)
      .useValue(platformPool)
      .compile();
    await built.init();
    worker = built.get(MediaDistributionWorker);
    bridge = built.get(BusinessMeteringBridge);
    adapter = built.get(MockChannelAdapter);
    return built;
  }

  beforeAll(async () => {
    savedMode = process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    savedWorkerEnabled = process.env.MEDIA_WORKER_ENABLED;
    savedPlatformUrl = process.env.PLATFORM_DATABASE_URL;
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';
    process.env.MEDIA_WORKER_ENABLED = '0';
    process.env.PLATFORM_DATABASE_URL = roleUrl('gcos_platform_app');

    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 8 });
    await admin.query(
      `INSERT INTO public.media_channel_provider
         (code,display_name,capabilities,enabled,created_at,updated_at)
       VALUES
         ('mock_social_feed','Mock Social Feed','{"text":true,"image":true,"video":true,"max_caption":2200,"schedulable":true}',true,now(),now()),
         ('mock_video_channel','Mock Video Channel','{"text":true,"image":false,"video":true,"max_caption":1500,"schedulable":true}',true,now(),now()),
         ('mock_shop_broadcast','Mock Shop Broadcast','{"text":true,"image":true,"video":false,"max_caption":500,"schedulable":false}',true,now(),now())
       ON CONFLICT (code) DO NOTHING`,
    );
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r131module@example.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    for (const id of [T, OTHER]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R131_MODULE','active',now()) ON CONFLICT (id) DO NOTHING`,
        [id, USER],
      );
      await admin.query(
        `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
         VALUES ($1,$2,'MERCHANT_OWNER',now())
         ON CONFLICT (tenant_id,user_id) DO NOTHING`,
        [id, USER],
      );
    }
    await admin.query(
      `INSERT INTO public.merchant_subscription
         (id,tenant_id,plan_id,plan_version,features,entitlements,usage_limits,
          allow_pause,allow_downgrade,state,effective_from)
       VALUES ($1,$2,'core','v1','[]'::jsonb,'[]'::jsonb,
               '{"video_publish":100,"post_publish":100,"file_storage_mb":100}'::jsonb,
               true,true,'ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, T],
    );

    moduleRef = await buildModule();
  });

  afterAll(async () => {
    if (!admin) return;
    await cleanup();
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.app_user WHERE id=$1', [USER]);
    if (moduleRef) await moduleRef.close().catch(() => undefined);
    await admin.end();
    if (savedMode === undefined) delete process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    else process.env.SUBSCRIPTION_PERSISTENCE_MODE = savedMode;
    if (savedWorkerEnabled === undefined) delete process.env.MEDIA_WORKER_ENABLED;
    else process.env.MEDIA_WORKER_ENABLED = savedWorkerEnabled;
    if (savedPlatformUrl === undefined) delete process.env.PLATFORM_DATABASE_URL;
    else process.env.PLATFORM_DATABASE_URL = savedPlatformUrl;
  });

  beforeEach(async () => {
    adapter.resetPublished();
    await cleanup();
  });

  async function cleanup(): Promise<void> {
    await admin.query('DELETE FROM public.media_traffic_event WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
    await admin.query('DELETE FROM public.media_distribution_attempt WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
    await admin.query('DELETE FROM public.media_distribution WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
    await admin.query('DELETE FROM public.media_asset_version WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
    await admin.query('DELETE FROM public.media_asset WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.file_object WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.media_channel_account WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
  }

  interface SeedOptions {
    readonly contentType?: string;
    readonly caption?: string;
    readonly status?: string;
    readonly attemptCount?: number;
    readonly maxAttempts?: number;
    readonly reconciliationRequired?: boolean;
    readonly platformPostRef?: string | null;
    readonly providerKey?: string;
    readonly providerOutcome?: 'PUBLISHED' | 'UNKNOWN';
    readonly withReservation?: boolean;
  }

  async function seed(options: SeedOptions = {}) {
    const id = ulid();
    const assetId = ulid();
    const versionId = ulid();
    const fileId = ulid();
    const accountId = ulid();
    const contentType = options.contentType ?? 'video/mp4';
    const action: MeteredBusinessAction = contentType.startsWith('video/')
      ? 'VIDEO_PUBLISH'
      : 'POST_PUBLISH';
    const providerKey = options.providerKey ?? `media-pub:${id}:publish`;

    if (options.providerOutcome) {
      adapter.publishReliable({
        distributionId: id,
        tenantId: T,
        attemptNo: options.attemptCount ?? 0,
        caption: options.providerOutcome === 'UNKNOWN' ? '[mock:unknown]' : 'provider accepted',
        asset: null,
        channelAccountRef: {
          id: accountId,
          providerCode: 'mock_social_feed',
          externalAccountRef: null,
          displayName: 'R131 Module Mock',
          status: 'CONNECTED',
          grantedScopes: [],
          authMode: 'MOCK',
        },
        providerIdempotencyKey: providerKey,
        generation: 0,
        now: new Date().toISOString(),
      });
    }

    await admin.query(
      `INSERT INTO public.file_object
         (id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status)
       VALUES ($1,$2,$3,$4,'digital_delivery','r131.bin',$5,10,'available','clean')`,
      [fileId, T, USER, `r131/${fileId}`, contentType],
    );
    await admin.query(
      `INSERT INTO public.media_asset
         (id,tenant_id,merchant_id,title,status,current_version)
       VALUES ($1,$2,$2,'R131 module asset','ACTIVE',1)`,
      [assetId, T],
    );
    await admin.query(
      `INSERT INTO public.media_asset_version
         (id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes,scan_status)
       VALUES ($1,$2,$3,$4,1,$5,'r131.bin',$6,10,'CLEAN')`,
      [versionId, assetId, T, T, fileId, contentType],
    );
    await admin.query(
      `INSERT INTO public.media_channel_account
         (id,tenant_id,merchant_id,provider_code,display_name,status,auth_mode,granted_scopes)
       VALUES ($1,$2,$2,'mock_social_feed','R131 Module Mock','CONNECTED','MOCK','{}')`,
      [accountId, T],
    );
    await admin.query(
      `INSERT INTO public.media_distribution
         (id,tenant_id,merchant_id,asset_id,channel_account_id,idempotency_key,status,
          caption,attempt_count,max_attempts,next_attempt_at,reconciliation_required,
          platform_post_ref,provider_idempotency_key)
       VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,now()-interval '1 second',$10,$11,$12)`,
      [
        id,
        T,
        assetId,
        accountId,
        `r131_module_dist_${id}`,
        options.status ?? 'QUEUED',
        options.caption ?? 'r131 module publish',
        options.attemptCount ?? 0,
        options.maxAttempts ?? 3,
        options.reconciliationRequired ?? false,
        options.platformPostRef ?? null,
        providerKey,
      ],
    );

    if (options.withReservation !== false) {
      await withTenant(appPool, { tenantId: T, userId: USER }, async (client) => {
        const handle = await bridge.reserveInTx(client, {
          tenantId: T,
          userId: USER,
          action,
          businessRef: id,
          occurredAt: OCCURRED,
          correlationId: id,
        });
        expect(handle).not.toBeNull();
      });
    }
    return { id, assetId, accountId, action };
  }

  async function run(tenantId: string | null = T) {
    return (await worker.runOnce(new Date(), { tenantId, limit: 10 })) as unknown as Record<
      string,
      unknown
    >;
  }

  async function distributionStatus(id: string): Promise<string | undefined> {
    const r = await admin.query('SELECT status FROM public.media_distribution WHERE id=$1', [id]);
    return r.rows[0]?.status as string | undefined;
  }

  async function reservationState(id: string): Promise<string | undefined> {
    const r = await admin.query(
      `SELECT state FROM public.quota_reservation
        WHERE tenant_id=$1 AND idempotency_key IN ($2,$3)`,
      [T, `video_publish:${id}`, `post_publish:${id}`],
    );
    return r.rows[0]?.state as string | undefined;
  }

  async function usageCount(action: MeteredBusinessAction): Promise<number> {
    const r = await admin.query(
      'SELECT count(*)::int AS n FROM public.usage_event WHERE tenant_id=$1 AND metric=$2',
      [T, ACTION_METRIC[action]],
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  async function providerKey(id: string): Promise<string | null> {
    const r = await admin.query(
      'SELECT provider_idempotency_key FROM public.media_distribution WHERE id=$1',
      [id],
    );
    return (r.rows[0]?.provider_idempotency_key as string | null) ?? null;
  }

  it('01 resolves real MediaModule/UnifiedModule providers through the NestJS container', () => {
    expect(worker).toBeInstanceOf(MediaDistributionWorker);
    expect(adapter).toBeInstanceOf(MockChannelAdapter);
    expect(bridge.isEnabled()).toBe(true);
    const repo = moduleRef.get(DatabaseQuotaRepository);
    expect(repo.hasPool()).toBe(true);
    expect(repo.hasExpiryPool()).toBe(true);
    expect(moduleRef.get(DbQuotaEnforcementService)).toBeInstanceOf(DbQuotaEnforcementService);
    expect(moduleRef.get(QuotaExpiryWorkerService)).toBeInstanceOf(QuotaExpiryWorkerService);
  });

  it('02 publishes successfully and confirms exactly one VIDEO_PUBLISH usage', async () => {
    const s = await seed();
    const summary = await run();
    expect(summary.succeeded).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
    expect(await usageCount('POST_PUBLISH')).toBe(0);
    expect(await providerKey(s.id)).toBe(`media-pub:${s.id}:publish`);
  });

  it('03 repeated finalization does not claim or meter a completed row twice', async () => {
    const s = await seed();
    await run();
    const second = await run();
    expect(second.claimed).toBe(0);
    expect(second.succeeded).toBe(0);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('04 retryable failure stays RETRY_WAIT and keeps the reservation', async () => {
    const s = await seed({ caption: 'fail [mock:fail]', attemptCount: 1 });
    const summary = await run();
    expect(summary.retry_wait).toBe(1);
    expect(await distributionStatus(s.id)).toBe('RETRY_WAIT');
    expect(await reservationState(s.id)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('05 terminal failure reaches DEAD_LETTER and releases the reservation', async () => {
    const s = await seed({ caption: 'fail [mock:fail]', attemptCount: 3, maxAttempts: 3 });
    const summary = await run();
    expect(summary.dead_letter).toBe(1);
    expect(await distributionStatus(s.id)).toBe('DEAD_LETTER');
    expect(await reservationState(s.id)).toBe('RELEASED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('06 unknown provider result keeps the reservation unmetered', async () => {
    const s = await seed({ caption: 'slow [mock:timeout]', attemptCount: 2 });
    const summary = await run();
    expect(summary.unknown_result).toBe(1);
    expect(await distributionStatus(s.id)).toBe('UNKNOWN_RESULT');
    expect(await reservationState(s.id)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('07 repeated reconciliation of a published provider confirms exactly once', async () => {
    const s = await seed({
      status: 'UNKNOWN_RESULT',
      reconciliationRequired: true,
      platformPostRef: 'mockpost_r131_module_7',
      attemptCount: 2,
      providerOutcome: 'PUBLISHED',
    });
    const first = await worker.reconcileOne(s.id, T, new Date());
    const second = await worker.reconcileOne(s.id, T, new Date());
    expect(first.status).toBe('RECONCILED');
    // The second pass is a benign no-op: the row is already terminal.
    expect(second.status).toBe('SKIPPED');
    // The worker reports RECONCILED; the persisted business terminal status is
    // SUCCEEDED because media_distribution_status_check has no RECONCILED value.
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('08 manual FAILED (user cancellation) releases and never meters', async () => {
    const s = await seed({
      status: 'UNKNOWN_RESULT',
      reconciliationRequired: true,
      attemptCount: 2,
    });
    const result = await worker.resolveManually(
      s.id,
      T,
      'FAILED',
      'cancelled by user',
      'ops:r131-module',
      new Date(),
    );
    expect(result.status).toBe('FAILED');
    expect(await distributionStatus(s.id)).toBe('FAILED');
    expect(await reservationState(s.id)).toBe('RELEASED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('09 two concurrent module workers with the same key meter exactly once', async () => {
    const s = await seed();
    const [a, b] = await Promise.all([run(), run()]);
    expect(Number(a.succeeded ?? 0) + Number(b.succeeded ?? 0)).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('10 tenant-scoped dispatch cannot claim another tenant distribution', async () => {
    const s = await seed();
    const summary = await run(OTHER);
    expect(summary.claimed).toBe(0);
    expect(await distributionStatus(s.id)).toBe('QUEUED');
    expect(await reservationState(s.id)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('11 missing reservation fails closed, then recovers after the reservation is restored', async () => {
    const s = await seed({ withReservation: false });
    const first = await run();
    expect(Number(first.succeeded ?? 0)).toBe(0);
    expect(await distributionStatus(s.id)).not.toBe('SUCCEEDED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);

    await withTenant(appPool, { tenantId: T, userId: USER }, async (client) => {
      const handle = await bridge.reserveInTx(client, {
        tenantId: T,
        userId: USER,
        action: s.action,
        businessRef: s.id,
        occurredAt: OCCURRED,
        correlationId: s.id,
      });
      expect(handle).not.toBeNull();
    });
    await admin.query(
      `UPDATE public.media_distribution
          SET status='QUEUED', lease_owner=NULL, lease_until=NULL,
              next_attempt_at=now()-interval '1 second'
        WHERE id=$1`,
      [s.id],
    );
    const second = await run();
    expect(second.succeeded).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('12 a newly created NestJS module recovers an expired in-flight distribution', async () => {
    const s = await seed();
    await admin.query(
      `UPDATE public.media_distribution
          SET status='PROCESSING', lease_owner='dead-worker', lease_until=now()-interval '1 minute'
        WHERE id=$1`,
      [s.id],
    );
    await moduleRef.close();
    moduleRef = await buildModule();
    const summary = await run();
    expect(summary.succeeded).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });
});
