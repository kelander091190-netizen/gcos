/**
 * Phase38 R1.3 - REAL MediaDistributionWorker end-to-end metering acceptance.
 *
 * Real NestJS-grade objects: MediaDistributionWorker, ChannelAdapterRegistry,
 * MockChannelAdapter, BusinessMeteringBridge, DatabaseQuotaRepository,
 * DbQuotaEnforcementService, PostgreSQL 16. Only the external social platform
 * is a deterministic sandbox adapter. Every metering decision goes through the
 * real Bridge and the real quota_reservation / usage_event tables.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withTenant } from '../db/database.module';
import { MediaDistributionWorker } from '../media/distribution.worker';
import { ChannelAdapterRegistry } from '../media/channel-adapter/channel-adapter.registry';
import { MockChannelAdapter } from '../media/channel-adapter/mock-channel.adapter';
import { BusinessMeteringBridge } from './business-metering.bridge';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';
import { PostgresSubscriptionRepository } from './postgres-unified.repository';
import { SubscriptionService } from './subscription.service';
import { ACTION_METRIC, type MeteredBusinessAction } from './trusted-usage-metering';

const BASE =
  process.env.R1_3_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55434/gcos_r1_pg16_test';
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

const T = '01J00000000000000000000R51';
const OTHER = '01J00000000000000000000R52';
const USER = '01J00000000000000000000V51';
const SUB = '01J00000000000000000000S51';
const OCCURRED = '2026-12-20T10:00:00.000Z';

let seq = 0;
function ulid(): string {
  seq += 1;
  return `01J${String(seq).padStart(23, '0')}`;
}

interface SeedOptions {
  readonly caption?: string;
  readonly contentType?: string;
  readonly status?: string;
  readonly attemptCount?: number;
  readonly maxAttempts?: number;
  readonly reconciliationRequired?: boolean;
  readonly platformPostRef?: string | null;
  readonly providerKey?: string | null;
  readonly withReservation?: boolean;
  /** Provider-side state to pre-register through the real mock adapter. */
  readonly providerOutcome?: 'PUBLISHED' | 'UNKNOWN';
}

interface Seed {
  readonly id: string;
  readonly assetId: string;
  readonly accountId: string;
  readonly action: MeteredBusinessAction;
}

describe('Phase38 R1.3 real MediaDistributionWorker E2E (PG16)', () => {
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;
  let bridge: BusinessMeteringBridge;
  let mockAdapter: MockChannelAdapter;
  let worker: MediaDistributionWorker;
  let savedMode: string | undefined;

  beforeAll(async () => {
    savedMode = process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 8 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 8 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 8 });

    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r13media@example.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    for (const id of [T, OTHER]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R13_MEDIA','active',now()) ON CONFLICT (id) DO NOTHING`,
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

    const repo = new DatabaseQuotaRepository(appPool, platformPool);
    const subscriptions = new SubscriptionService(new PostgresSubscriptionRepository(appPool));
    const quota = new DbQuotaEnforcementService(appPool, subscriptions, repo);
    bridge = new BusinessMeteringBridge(appPool, quota, repo);
    expect(bridge.isEnabled()).toBe(true);

    mockAdapter = new MockChannelAdapter();
    worker = new MediaDistributionWorker(
      platformPool,
      new ChannelAdapterRegistry(mockAdapter),
      undefined,
      bridge,
    );
  });

  afterAll(async () => {
    if (!admin) return;
    await cleanup();
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.app_user WHERE id=$1', [USER]);
    await Promise.all([admin.end(), appPool.end(), platformPool.end()]);
    if (savedMode === undefined) delete process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    else process.env.SUBSCRIPTION_PERSISTENCE_MODE = savedMode;
  });

  beforeEach(async () => {
    mockAdapter.resetPublished();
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

  async function seed(options: SeedOptions = {}): Promise<Seed> {
    const id = ulid();
    const assetId = ulid();
    const versionId = ulid();
    const fileId = ulid();
    const accountId = ulid();
    const contentType = options.contentType ?? 'video/mp4';
    const action: MeteredBusinessAction = contentType.startsWith('video/')
      ? 'VIDEO_PUBLISH'
      : 'POST_PUBLISH';
    const status = options.status ?? 'QUEUED';
    const providerKey =
      options.providerKey !== undefined ? options.providerKey : `media-pub:${id}:publish`;

    // The real mock provider only remembers outcomes by idempotency key. Seed
    // that provider-side state through the real adapter so reconciliation has
    // something authoritative to query; no production code is stubbed.
    if (options.providerOutcome) {
      mockAdapter.publishReliable({
        distributionId: id,
        tenantId: T,
        attemptNo: options.attemptCount ?? 0,
        caption: options.providerOutcome === 'UNKNOWN' ? '[mock:unknown]' : 'r13 provider accepted',
        asset: null,
        channelAccountRef: {
          id: accountId,
          providerCode: 'mock_social_feed',
          externalAccountRef: null,
          displayName: 'R13 Mock',
          status: 'CONNECTED',
          grantedScopes: [],
          authMode: 'MOCK',
        },
        providerIdempotencyKey: String(providerKey ?? `media-pub:${id}:publish`),
        generation: 0,
        now: new Date().toISOString(),
      });
    }

    await admin.query(
      `INSERT INTO public.file_object
         (id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status)
       VALUES ($1,$2,$3,$4,'digital_delivery','r13.bin',$5,10,'available','clean')`,
      [fileId, T, USER, `r13/${fileId}`, contentType],
    );
    await admin.query(
      `INSERT INTO public.media_asset
         (id,tenant_id,merchant_id,title,status,current_version)
       VALUES ($1,$2,$2,'R13 asset','ACTIVE',1)`,
      [assetId, T],
    );
    await admin.query(
      `INSERT INTO public.media_asset_version
         (id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes,scan_status)
       VALUES ($1,$2,$3,$4,1,$5,'r13.bin',$6,10,'CLEAN')`,
      [versionId, assetId, T, T, fileId, contentType],
    );
    await admin.query(
      `INSERT INTO public.media_channel_account
         (id,tenant_id,merchant_id,provider_code,display_name,status,auth_mode,granted_scopes)
       VALUES ($1,$2,$2,'mock_social_feed','R13 Mock','CONNECTED','MOCK','{}')`,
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
        `r13_dist_${id}`,
        status,
        options.caption ?? 'r13 publish',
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

  async function run(
    tenantId: string | null = T,
    now = new Date(),
  ): Promise<Record<string, unknown>> {
    return (await worker.runOnce(now, { tenantId, limit: 10 })) as unknown as Record<
      string,
      unknown
    >;
  }

  async function distributionStatus(id: string): Promise<string | undefined> {
    const r = await admin.query('SELECT status FROM public.media_distribution WHERE id=$1', [id]);
    return r.rows[0]?.status as string | undefined;
  }

  async function reservationState(id: string): Promise<string | undefined> {
    const keyPrefix = 'video_publish:';
    const r = await admin.query(
      `SELECT state FROM public.quota_reservation
        WHERE tenant_id=$1 AND (idempotency_key=$2 OR idempotency_key=$3)`,
      [T, `${keyPrefix}${id}`, `post_publish:${id}`],
    );
    return r.rows[0]?.state as string | undefined;
  }

  async function usageCount(action: MeteredBusinessAction): Promise<number> {
    const r = await admin.query(
      'SELECT count(*)::int AS n FROM public.usage_event WHERE tenant_id=$1 AND metric=$2',
      [T, ACTION_METRIC[action]],
    );
    return Number(r.rows[0].n);
  }

  async function providerKey(id: string): Promise<string | null> {
    const r = await admin.query(
      'SELECT provider_idempotency_key FROM public.media_distribution WHERE id=$1',
      [id],
    );
    return (r.rows[0]?.provider_idempotency_key as string | null) ?? null;
  }

  it('01 video success: reserve -> publish -> confirm + one VIDEO_PUBLISH usage', async () => {
    const s = await seed();
    const summary = await run();
    expect(summary.succeeded).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
    expect(await usageCount('POST_PUBLISH')).toBe(0);
    expect(await providerKey(s.id)).toBe(`media-pub:${s.id}:publish`);
  });

  it('02 text success meters POST_PUBLISH, not VIDEO_PUBLISH', async () => {
    const s = await seed({ contentType: 'text/plain' });
    await run();
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('POST_PUBLISH')).toBe(1);
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('03 a completed distribution is never claimed or metered twice', async () => {
    const s = await seed();
    await run();
    const second = await run();
    expect(second.claimed).toBe(0);
    expect(second.succeeded).toBe(0);
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
  });

  it('04 retryable publish failure keeps the reservation (RETRY_WAIT)', async () => {
    const s = await seed({ caption: 'fail [mock:fail]', attemptCount: 1 });
    const summary = await run();
    expect(summary.retry_wait).toBe(1);
    expect(await reservationState(s.id)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('05 terminal failure at max attempts releases the reservation', async () => {
    const s = await seed({ caption: 'fail [mock:fail]', attemptCount: 3, maxAttempts: 3 });
    const summary = await run();
    expect(summary.dead_letter).toBe(1);
    expect(await reservationState(s.id)).toBe('RELEASED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('06 provider timeout preserves reservation and marks UNKNOWN_RESULT', async () => {
    const s = await seed({ caption: 'slow [mock:timeout]', attemptCount: 2 });
    const summary = await run();
    expect(summary.unknown_result).toBe(1);
    expect(await reservationState(s.id)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
    const r = await admin.query(
      'SELECT reconciliation_required FROM public.media_distribution WHERE id=$1',
      [s.id],
    );
    expect(r.rows[0].reconciliation_required).toBe(true);
  });

  it('07 reconciliation of a published provider confirms exactly once', async () => {
    const s = await seed({
      status: 'UNKNOWN_RESULT',
      reconciliationRequired: true,
      platformPostRef: 'mockpost_reconcile_7',
      attemptCount: 2,
      providerOutcome: 'PUBLISHED',
    });
    const result = await worker.reconcileOne(s.id, T, new Date());
    expect(result.status).toBe('RECONCILED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
    await worker.reconcileOne(s.id, T, new Date());
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('08 reconciliation that remains unknown does not release or meter', async () => {
    const s = await seed({
      status: 'UNKNOWN_RESULT',
      reconciliationRequired: true,
      platformPostRef: null,
      attemptCount: 2,
      providerOutcome: 'UNKNOWN',
    });
    const result = await worker.reconcileOne(s.id, T, new Date());
    expect(result.status).toBe('UNKNOWN_RESULT');
    expect(await reservationState(s.id)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('09 manual PUBLISHED resolution meters through the real Bridge', async () => {
    const s = await seed({
      status: 'UNKNOWN_RESULT',
      reconciliationRequired: true,
      attemptCount: 2,
    });
    const result = await worker.resolveManually(
      s.id,
      T,
      'PUBLISHED',
      'provider confirmed by support',
      'ops:r13',
      new Date(),
    );
    expect(result.status).toBe('SUCCEEDED');
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('10 manual FAILED resolution releases through the real Bridge', async () => {
    const s = await seed({
      status: 'UNKNOWN_RESULT',
      reconciliationRequired: true,
      attemptCount: 2,
    });
    const result = await worker.resolveManually(
      s.id,
      T,
      'FAILED',
      'provider denied publish',
      'ops:r13',
      new Date(),
    );
    expect(result.status).toBe('FAILED');
    expect(await reservationState(s.id)).toBe('RELEASED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('11 tenant-scoped dispatch cannot claim another tenant row', async () => {
    const s = await seed();
    const summary = await run(OTHER);
    expect(summary.claimed).toBe(0);
    expect(await distributionStatus(s.id)).toBe('QUEUED');
    expect(await reservationState(s.id)).toBe('RESERVED');
  });

  it('12 two real workers racing on one row meter exactly once', async () => {
    const s = await seed();
    const [a, b] = await Promise.all([run(), run()]);
    const succeeded = Number(a.succeeded ?? 0) + Number(b.succeeded ?? 0);
    expect(succeeded).toBe(1);
    expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('13 provider idempotency key stays stable across a retry', async () => {
    const s = await seed({ caption: 'fail [mock:fail]', attemptCount: 1 });
    await run();
    const firstKey = await providerKey(s.id);
    expect(firstKey).toBe(`media-pub:${s.id}:publish`);
    await admin.query(
      `UPDATE public.media_distribution
          SET next_attempt_at=now()-interval '1 second'
        WHERE id=$1 AND status='RETRY_WAIT'`,
      [s.id],
    );
    await run();
    expect(await providerKey(s.id)).toBe(firstKey);
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });

  it('14 stale RETRY_WAIT reservation is protected from platform expiry', async () => {
    const s = await seed({ caption: 'fail [mock:fail]', attemptCount: 1 });
    await run();
    await admin.query(
      `UPDATE public.quota_reservation
          SET created_at=now()-interval '2 hours'
        WHERE tenant_id=$1 AND idempotency_key=$2`,
      [T, `video_publish:${s.id}`],
    );
    const expired = await platformPool.query(
      "SELECT public.gcos_quota_expire_stale(now() - interval '1 hour') AS n",
    );
    expect(Number(expired.rows[0].n)).toBe(0);
    expect(await reservationState(s.id)).toBe('RESERVED');
  });

  it('15 confirmed reservation stays CONFIRMED under stale sweep', async () => {
    const s = await seed();
    await run();
    await admin.query(
      `UPDATE public.quota_reservation
          SET created_at=now()-interval '2 hours'
        WHERE tenant_id=$1 AND idempotency_key=$2`,
      [T, `video_publish:${s.id}`],
    );
    await platformPool.query("SELECT public.gcos_quota_expire_stale(now() - interval '1 hour')");
    expect(await reservationState(s.id)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(1);
  });

  it('16 missing reservation fails closed: publish is not committed as SUCCEEDED', async () => {
    const s = await seed({ withReservation: false });
    const summary = await run();
    expect(Number(summary.succeeded ?? 0)).toBe(0);
    expect(await distributionStatus(s.id)).not.toBe('SUCCEEDED');
    expect(await usageCount('VIDEO_PUBLISH')).toBe(0);
  });
});
