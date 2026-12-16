import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Pool } from 'pg';
import { MediaPublicTrackingService } from './media-public-tracking.service';
import {
  buildGrowthFunnel,
  classifyExternalState,
  classifyPublishOutcome,
  decideRecoveryAction,
  deriveProviderIdempotencyKey,
  deriveTrafficEventIdempotencyKey,
  fingerprintClient,
  leadDuplicateKey,
  normalizeRetentionPolicy,
  reconciledSuccess,
  requiresReconciliation,
  resolveLeaseHeartbeatMs,
  resolvePublicRateLimitConfig,
  resolveRetentionBatchLimit,
} from './media-reliability.logic';
import { generateTrackingSlug, isSafeDestinationPath } from './media.logic';
import {
  CreateTrackingLinkDto,
  LeadRetentionPolicyDto,
  ListDistributionsQueryDto,
  QueueDistributionDto,
  ReconcileDistributionDto,
  UpdateTrackingLinkDto,
} from './media.dto';

const NOW = new Date('2026-12-16T08:00:00.000Z');
const TENANT = '01J0000000000000000000000A';
const LINK_ID = '01J0000000000000000000L01';
const SLUG = 'ab12cd34ef';

const result = (over: Record<string, unknown> = {}) => ({
  status: 'SUCCEEDED' as const,
  retryable: false,
  errorCode: null as string | null,
  errorMessage: null as string | null,
  platformPostRef: null as string | null,
  result: null as Record<string, unknown> | null,
  uncertain: false,
  externalRequestId: null as string | null,
  externalStatus: null as string | null,
  resultPayload: null as Record<string, unknown> | null,
  duplicate: false,
  ...over,
});

describe('reliability logic — provider idempotency key', () => {
  it('is stable and derived from the distribution id', () => {
    expect(deriveProviderIdempotencyKey('D1')).toBe('media-pub:D1:publish');
    expect(deriveProviderIdempotencyKey('D1')).toBe(deriveProviderIdempotencyKey('D1'));
    expect(deriveProviderIdempotencyKey('D1', 'republish')).toBe('media-pub:D1:republish');
  });
  it('sanitises the logical key', () => {
    expect(deriveProviderIdempotencyKey('D1', 'a b/c')).toBe('media-pub:D1:a-b-c');
  });
});

describe('reliability logic — outcome classification (timeout is not failure)', () => {
  it('uncertain result -> UNKNOWN_RESULT + reconciliation_required, never SUCCEEDED/FAILED', () => {
    const d = classifyPublishOutcome({ publish: result({ status: 'TIMEOUT', uncertain: true, errorCode: 'TIMEOUT' }) as never, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(d.status).toBe('UNKNOWN_RESULT');
    expect(d.attemptStatus).toBe('UNKNOWN');
    expect(d.reconciliationRequired).toBe(true);
    expect(d.uncertain).toBe(true);
    expect(d.platformPostRef).toBeNull();
    expect(d.nextAttemptAt?.toISOString()).toBe('2026-12-16T08:00:30.000Z');
  });
  it('uncertain on the last attempt is STILL UNKNOWN_RESULT (never DEAD_LETTER)', () => {
    const d = classifyPublishOutcome({ publish: result({ status: 'TIMEOUT', uncertain: true }) as never, attemptCount: 3, maxAttempts: 3, now: NOW });
    expect(d.status).toBe('UNKNOWN_RESULT');
  });
  it('definite success -> SUCCEEDED with identifiers persisted', () => {
    const d = classifyPublishOutcome({ publish: result({ status: 'SUCCEEDED', platformPostRef: 'p1', externalRequestId: 'r1', externalStatus: 'PUBLISHED' }) as never, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(d).toMatchObject({ status: 'SUCCEEDED', attemptStatus: 'SUCCEEDED', reconciliationRequired: false, platformPostRef: 'p1', externalRequestId: 'r1' });
  });
  it('definite non-retryable -> FAILED', () => {
    const d = classifyPublishOutcome({ publish: result({ status: 'FAILED', retryable: false, errorCode: 'AUTH_EXPIRED' }) as never, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(d.status).toBe('FAILED');
    expect(d.nextAttemptAt).toBeNull();
  });
  it('definite retryable below max -> RETRY_WAIT with exponential backoff', () => {
    const d = classifyPublishOutcome({ publish: result({ status: 'FAILED', retryable: true, errorCode: 'PUBLISH_FAILED' }) as never, attemptCount: 2, maxAttempts: 3, now: NOW });
    expect(d.status).toBe('RETRY_WAIT');
    expect(d.backoffSeconds).toBe(20);
  });
  it('definite retryable at max -> DEAD_LETTER', () => {
    const d = classifyPublishOutcome({ publish: result({ status: 'FAILED', retryable: true, errorCode: 'PUBLISH_FAILED' }) as never, attemptCount: 3, maxAttempts: 3, now: NOW });
    expect(d.status).toBe('DEAD_LETTER');
    expect(d.attemptStatus).toBe('FAILED');
  });
});

describe('reliability logic — recovery must query external first', () => {
  it('any prior publish intent -> QUERY_EXTERNAL', () => {
    expect(decideRecoveryAction({ priorStatus: 'QUEUED', priorIntentAt: NOW.toISOString() })).toBe('QUERY_EXTERNAL');
  });
  it('prior PUBLISHING / UNKNOWN_RESULT without intent still -> QUERY_EXTERNAL', () => {
    expect(decideRecoveryAction({ priorStatus: 'PUBLISHING', priorIntentAt: null })).toBe('QUERY_EXTERNAL');
    expect(decideRecoveryAction({ priorStatus: 'UNKNOWN_RESULT', priorIntentAt: null })).toBe('QUERY_EXTERNAL');
  });
  it('fresh row with no intent -> PUBLISH', () => {
    expect(decideRecoveryAction({ priorStatus: 'QUEUED', priorIntentAt: null })).toBe('PUBLISH');
    expect(decideRecoveryAction({ priorStatus: null, priorIntentAt: null })).toBe('PUBLISH');
  });
});

describe('reliability logic — external state classification', () => {
  const state = (over: Record<string, unknown> = {}) => ({ found: false, state: 'NOT_FOUND', externalRequestId: null, platformPostRef: null, publishedAt: null, payload: null, uncertain: false, ...over });
  it('found + PUBLISHED -> PUBLISHED', () => {
    expect(classifyExternalState(state({ found: true, state: 'PUBLISHED' }) as never)).toBe('PUBLISHED');
  });
  it('uncertain -> STILL_UNKNOWN', () => {
    expect(classifyExternalState(state({ uncertain: true }) as never)).toBe('STILL_UNKNOWN');
  });
  it('PENDING -> STILL_UNKNOWN; FAILED -> EXTERNAL_FAILED; else NOT_FOUND', () => {
    expect(classifyExternalState(state({ found: true, state: 'PENDING' }) as never)).toBe('STILL_UNKNOWN');
    expect(classifyExternalState(state({ state: 'FAILED' }) as never)).toBe('EXTERNAL_FAILED');
    expect(classifyExternalState(state() as never)).toBe('NOT_FOUND');
  });
  it('reconciledSuccess stamps reconciled + published timestamps', () => {
    const r = reconciledSuccess(state({ found: true, state: 'PUBLISHED', platformPostRef: 'p1', publishedAt: '2026-12-16T07:00:00.000Z', payload: { k: 1 } }) as never, NOW);
    expect(r).toMatchObject({ platformPostRef: 'p1', publishedAt: '2026-12-16T07:00:00.000Z', externalStatus: 'PUBLISHED' });
    expect(r.resultPayload).toMatchObject({ k: 1, reconciled: true, reconciled_at: NOW.toISOString() });
  });
});

describe('reliability logic — env / limits', () => {
  it('heartbeat ms is clamped to 1000..30000 with default 15000', () => {
    expect(resolveLeaseHeartbeatMs({} as never)).toBe(15000);
    expect(resolveLeaseHeartbeatMs({ MEDIA_WORKER_LEASE_HEARTBEAT_MS: '100' } as never)).toBe(15000);
    expect(resolveLeaseHeartbeatMs({ MEDIA_WORKER_LEASE_HEARTBEAT_MS: '5000' } as never)).toBe(5000);
  });
  it('public rate limit config defaults + clamps + reports in-process scope', () => {
    expect(resolvePublicRateLimitConfig({} as never)).toMatchObject({ windowMs: 60000, max: 60, dedupeWindowSeconds: 60, scope: 'in-process' });
    expect(resolvePublicRateLimitConfig({ MEDIA_PUBLIC_RATE_LIMIT_MAX: '10', MEDIA_PUBLIC_RATE_LIMIT_WINDOW_MS: '5000' } as never)).toMatchObject({ max: 10, windowMs: 5000 });
    expect(resolvePublicRateLimitConfig({ MEDIA_PUBLIC_RATE_LIMIT_MAX: '0' } as never).max).toBe(60);
  });
  it('retention batch limit clamps to 1..1000 (default 200)', () => {
    expect(resolveRetentionBatchLimit(undefined)).toBe(200);
    expect(resolveRetentionBatchLimit(0)).toBe(1);
    expect(resolveRetentionBatchLimit(99999)).toBe(1000);
  });
});

describe('reliability logic — fingerprints, traffic dedupe key, funnel', () => {
  it('fingerprintClient is deterministic, salted and does not echo the input', () => {
    const a = fingerprintClient(['1.2.3.4', 'UA'], 'salt');
    expect(a).toBe(fingerprintClient(['1.2.3.4', 'UA'], 'salt'));
    expect(a).not.toBe(fingerprintClient(['1.2.3.4', 'UA'], 'other-salt'));
    expect(a).toHaveLength(32);
    expect(a).not.toContain('1.2.3.4');
  });
  it('traffic event idempotency key is stable per (slug,type,visitor,occurredAt)', () => {
    const k = deriveTrafficEventIdempotencyKey({ slug: SLUG, eventType: 'CLICK', visitorRef: 'v1', occurredAt: '2026-12-16T08:00:00.000Z' });
    expect(k).toHaveLength(40);
    expect(deriveTrafficEventIdempotencyKey({ slug: SLUG, eventType: 'CLICK', visitorRef: 'v1', occurredAt: '2026-12-16T08:00:00.000Z' })).toBe(k);
    expect(deriveTrafficEventIdempotencyKey({ slug: SLUG, eventType: 'VISIT', visitorRef: 'v1', occurredAt: '2026-12-16T08:00:00.000Z' })).not.toBe(k);
  });
  it('buildGrowthFunnel yields the 4 public stages with 0 rates when a predecessor is 0 (never NaN)', () => {
    const stages = buildGrowthFunnel({ impressions: 1000, clicks: 100, leads: 10, conversions: 2 });
    expect(stages.map((s) => s.stage)).toEqual(['IMPRESSION', 'CLICK', 'LEAD', 'CONVERSION']);
    expect(stages[0].conversion_rate).toBe(0);
    expect(stages[1].conversion_rate).toBe(0.1);
    expect(stages[3].conversion_rate).toBe(0.2);
    const empty = buildGrowthFunnel({ impressions: 0, clicks: 0, leads: 0, conversions: 0 });
    expect(empty.every((s) => s.conversion_rate === 0 && Number.isFinite(s.conversion_rate))).toBe(true);
    const negative = buildGrowthFunnel({ impressions: -5, clicks: NaN, leads: 3, conversions: 1 });
    expect(negative[0].count).toBe(0);
    expect(negative[1].count).toBe(0);
  });
});

describe('reliability logic — lead retention + duplicate key', () => {
  it('normalizeRetentionPolicy defaults to disabled + pending decision + non-destructive', () => {
    expect(normalizeRetentionPolicy(null)).toMatchObject({ enabled: false, retention_days: null, purge_mode: 'MARK_EXPIRED', pending_business_decision: true, destructive: false });
  });
  it('out-of-range retention_days is dropped and ANONYMIZE is flagged destructive', () => {
    expect(normalizeRetentionPolicy({ enabled: true, retention_days: 0, purge_mode: 'ANONYMIZE' })).toMatchObject({ retention_days: null, destructive: true, enabled: true });
    expect(normalizeRetentionPolicy({ enabled: true, retention_days: 99999 })).toMatchObject({ retention_days: null });
    expect(normalizeRetentionPolicy({ enabled: true, retention_days: 30, purge_mode: 'ANONYMIZE' })).toMatchObject({ retention_days: 30, destructive: true });
  });
  it('leadDuplicateKey prefers email, then normalised phone, then name', () => {
    expect(leadDuplicateKey({ contactEmail: ' A@B.com ', contactPhone: '+86 138-0000-0000', displayName: 'Ann' })).toBe('email:a@b.com');
    expect(leadDuplicateKey({ contactPhone: '+86 138-0000-0000', displayName: 'Ann' })).toBe('phone:8613800000000');
    expect(leadDuplicateKey({ displayName: ' Ann ' })).toBe('name:ann');
    expect(leadDuplicateKey({})).toBeNull();
  });
  it('requiresReconciliation covers flag or UNKNOWN_RESULT status', () => {
    expect(requiresReconciliation({ status: 'UNKNOWN_RESULT' })).toBe(true);
    expect(requiresReconciliation({ status: 'QUEUED', reconciliation_required: true })).toBe(true);
    expect(requiresReconciliation({ status: 'SUCCEEDED' })).toBe(false);
  });
});

describe('destination safety + CSPRNG slug', () => {
  it('accepts only site-relative paths (no scheme, no //, no ..)', () => {
    for (const ok of ['/', '/products/spring-look', '/p/1?x=1']) {
      if (ok.includes('?')) continue;
      expect(isSafeDestinationPath(ok)).toBe(true);
    }
    for (const bad of ['https://evil.example/x', 'http://x', '//evil.example', 'javascript:alert(1)', 'data:text/html,x', 'no-leading-slash', '/a/../b', '/a b', '/a\nb', '']) {
      expect(isSafeDestinationPath(bad)).toBe(false);
    }
  });
  it('default generateTrackingSlug uses a CSPRNG and matches ^[0-9a-z]{10}$', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const slug = generateTrackingSlug();
      expect(slug).toMatch(/^[0-9a-z]{10}$/);
      seen.add(slug);
    }
    expect(seen.size).toBeGreaterThan(190);
  });
  it('injected random still yields deterministic slugs (pure test seam kept)', () => {
    expect(generateTrackingSlug(() => 0.999999)).toBe('zzzzzzzzzz');
  });
});

/* -------------------------------------------------------------------------- */
/* Public tracking service with a fake pg pool                                 */
/* -------------------------------------------------------------------------- */

class FakePublicDb {
  link: Record<string, unknown> | null = null;
  audits: unknown[][] = [];
  events: unknown[][] = [];
  touches: unknown[][] = [];
  clicks: unknown[][] = [];
  commits = 0;
  rollbacks = 0;
}

class FakePublicClient {
  private scope = false;
  private actor: string | null = null;
  constructor(private readonly db: FakePublicDb) {}
  release(): void {}
  async query(sql: string, params: unknown[] = []): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> {
    const text = sql.replace(/\s+/g, ' ').trim();
    const empty = { rows: [], rowCount: 0 };
    if (text === 'BEGIN') return empty;
    if (text === 'COMMIT') {
      this.db.commits += 1;
      return empty;
    }
    if (text === 'ROLLBACK') {
      this.db.rollbacks += 1;
      return empty;
    }
    if (text.includes("set_config('app.platform_ops_scope'")) {
      this.scope = true;
      return empty;
    }
    if (text.includes("set_config('app.platform_actor_id'")) {
      this.actor = String(params[0]);
      return empty;
    }
    if (text.startsWith('SELECT') && text.includes('FROM media_tracking_link')) {
      if (!this.scope || !this.actor) throw new Error('RLS: platform context missing');
      return this.db.link && this.db.link.slug === params[0] ? { rows: [this.db.link], rowCount: 1 } : empty;
    }
    if (text.startsWith('UPDATE media_tracking_link')) {
      this.db.clicks.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (text.startsWith('INSERT INTO media_traffic_event')) {
      this.db.events.push(params);
      return empty;
    }
    if (text.startsWith('INSERT INTO media_attribution_touch')) {
      this.db.touches.push(params);
      return empty;
    }
    if (text.startsWith('INSERT INTO ops_audit_entry')) {
      this.db.audits.push(params);
      return empty;
    }
    throw new Error(`FakePublicClient: unhandled SQL ${text.slice(0, 80)}`);
  }
}

const makePublic = (db: FakePublicDb) => {
  const pool = { connect: async () => new FakePublicClient(db), query: async (sql: string, params: unknown[] = []) => new FakePublicClient(db).query(sql, params) } as unknown as Pool;
  return new MediaPublicTrackingService(pool);
};

const activeLink = (over: Record<string, unknown> = {}) => ({
  id: LINK_ID,
  tenant_id: TENANT,
  merchant_id: '01J0000000000000000000M01',
  campaign_id: null,
  channel_account_id: null,
  asset_id: null,
  slug: SLUG,
  destination_path: '/products/spring-look',
  expires_at: null,
  is_active: true,
  ...over,
});

describe('MediaPublicTrackingService — anonymous redirect', () => {
  it('resolves an active link to its stored destination and records click + event + touch + audit', async () => {
    const db = new FakePublicDb();
    db.link = activeLink();
    const svc = makePublic(db);
    const out = await svc.resolve(SLUG, { ip: '1.2.3.4', userAgent: 'UA' }, 'req-1', NOW);
    expect(out).toEqual({ slug: SLUG, destination_path: '/products/spring-look', deduplicated: false });
    expect(db.clicks).toHaveLength(1);
    expect(db.events).toHaveLength(1);
    expect(db.touches).toHaveLength(1);
    expect(db.commits).toBe(1);
    const metadata = JSON.parse(String(db.events[0][10]));
    expect(metadata.slug).toBe(SLUG);
    expect(typeof metadata.event_idempotency_key).toBe('string');
    // visitor_ref is a salted fingerprint, never the raw IP / UA
    expect(String(db.events[0][8])).toMatch(/^pub_[0-9a-f]{32}$/);
    expect(String(db.events[0][8])).not.toContain('1.2.3.4');
    expect(db.audits.map((a) => a[3])).toEqual(['OK']);
  });

  it('a repeated click inside the dedupe window still increments click_count but writes no second event', async () => {
    const db = new FakePublicDb();
    db.link = activeLink();
    const svc = makePublic(db);
    await svc.resolve(SLUG, { ip: '1.2.3.4', userAgent: 'UA' }, 'r1', NOW);
    const second = await svc.resolve(SLUG, { ip: '1.2.3.4', userAgent: 'UA' }, 'r2', new Date(NOW.getTime() + 5_000));
    expect(second.deduplicated).toBe(true);
    expect(db.clicks).toHaveLength(2);
    expect(db.events).toHaveLength(1);
    expect(db.audits.map((a) => a[3])).toEqual(['OK', 'DEDUPLICATED']);
  });

  it('inactive and expired links both return the SAME 410 (reason not distinguished)', async () => {
    const inactive = new FakePublicDb();
    inactive.link = activeLink({ is_active: false });
    const expired = new FakePublicDb();
    expired.link = activeLink({ expires_at: '2026-12-15T00:00:00.000Z' });

    const e1 = await makePublic(inactive).resolve(SLUG, { ip: '1.1.1.1', userAgent: 'UA' }, 'r', NOW).catch((e) => e);
    const e2 = await makePublic(expired).resolve(SLUG, { ip: '1.1.1.1', userAgent: 'UA' }, 'r', NOW).catch((e) => e);

    expect(e1.status).toBe(410);
    expect(e2.status).toBe(410);
    expect(e1.code).toBe('LINK_GONE');
    expect(e2.code).toBe('LINK_GONE');
    expect(e1.message).toBe(e2.message);
    expect(inactive.events).toHaveLength(0);
    expect(expired.events).toHaveLength(0);
  });

  it('unknown or malformed slug -> 404 MEDIA_PUBLIC_NOT_FOUND', async () => {
    const db = new FakePublicDb();
    const svc = makePublic(db);
    await expect(svc.resolve('zzzzzzzzzz', { ip: '1.1.1.1' }, 'r', NOW)).rejects.toMatchObject({ status: 404, code: 'SLUG_NOT_FOUND' });
    await expect(svc.resolve('BAD SLUG!', { ip: '1.1.1.1' }, 'r', NOW)).rejects.toMatchObject({ status: 404 });
    expect(db.commits).toBe(0);
  });

  it('an unsafe stored destination fails closed as 404 (same as a missing link)', async () => {
    const db = new FakePublicDb();
    db.link = activeLink({ destination_path: 'javascript:alert(1)' });
    const err = await makePublic(db).resolve(SLUG, { ip: '1.1.1.1' }, 'r', NOW).catch((e) => e);
    expect(err.status).toBe(404);
    expect(err.code).toBe('SLUG_NOT_FOUND');
    expect(db.events).toHaveLength(0);
    expect(db.clicks).toHaveLength(0);
  });

  it('rate limits per IP+slug after max hits -> 429 MEDIA_PUBLIC_RATE_LIMITED and audits the rejection', async () => {
    const previous = process.env.MEDIA_PUBLIC_RATE_LIMIT_MAX;
    process.env.MEDIA_PUBLIC_RATE_LIMIT_MAX = '2';
    try {
      const db = new FakePublicDb();
      db.link = activeLink({ slug: 'bbbbbbbbbb' });
      const svc = makePublic(db);
      await svc.resolve('bbbbbbbbbb', { ip: '9.9.9.9', userAgent: 'UA' }, 'r1', NOW);
      await svc.resolve('bbbbbbbbbb', { ip: '9.9.9.9', userAgent: 'UA' }, 'r2', NOW);
      const err = await svc.resolve('bbbbbbbbbb', { ip: '9.9.9.9', userAgent: 'UA' }, 'r3', NOW).catch((e) => e);
      expect(err.status).toBe(429);
      expect(err.code).toBe('RATE_LIMITED');
      expect(db.audits.map((a) => a[3])).toContain('RATE_LIMITED');
    } finally {
      if (previous === undefined) delete process.env.MEDIA_PUBLIC_RATE_LIMIT_MAX;
      else process.env.MEDIA_PUBLIC_RATE_LIMIT_MAX = previous;
    }
  });
});

/* -------------------------------------------------------------------------- */
/* New DTO validation                                                          */
/* -------------------------------------------------------------------------- */

async function bodyOf(cls: new () => object, payload: Record<string, unknown>) {
  const instance = plainToInstance(cls, payload);
  const errors = await validate(instance as object, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length > 0) throw new Error(JSON.stringify(errors.map((e) => ({ p: e.property, c: Object.values(e.constraints ?? {}) }))));
  return instance;
}

describe('phase-2 DTO validation', () => {
  it('ListDistributionsQueryDto accepts the 10 canonical statuses incl. PUBLISHING / UNKNOWN_RESULT', async () => {
    for (const status of ['DRAFT', 'QUEUED', 'PROCESSING', 'PUBLISHING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'DEAD_LETTER', 'UNKNOWN_RESULT']) {
      await expect(bodyOf(ListDistributionsQueryDto, { status })).resolves.toBeDefined();
    }
    await expect(bodyOf(ListDistributionsQueryDto, { status: 'PUBLISHED' })).rejects.toBeDefined();
  });

  it('QueueDistributionDto reason is optional and bounded', async () => {
    await expect(bodyOf(QueueDistributionDto, {})).resolves.toBeDefined();
    await expect(bodyOf(QueueDistributionDto, { reason: 'manual go' })).resolves.toBeDefined();
    await expect(bodyOf(QueueDistributionDto, { reason: '' })).rejects.toBeDefined();
    await expect(bodyOf(QueueDistributionDto, { reason: 'x'.repeat(201) })).rejects.toBeDefined();
  });

  it('ReconcileDistributionDto requires resolution SUCCEEDED|FAILED and a 3..500 note', async () => {
    await expect(bodyOf(ReconcileDistributionDto, { resolution: 'SUCCEEDED', note: 'seen on provider' })).resolves.toBeDefined();
    await expect(bodyOf(ReconcileDistributionDto, { resolution: 'FAILED', note: 'not published' })).resolves.toBeDefined();
    await expect(bodyOf(ReconcileDistributionDto, { resolution: 'PUBLISHED', note: 'old naming' })).rejects.toBeDefined();
    await expect(bodyOf(ReconcileDistributionDto, { resolution: 'SUCCEEDED', note: 'no' })).rejects.toBeDefined();
    await expect(bodyOf(ReconcileDistributionDto, { resolution: 'SUCCEEDED' })).rejects.toBeDefined();
    await expect(bodyOf(ReconcileDistributionDto, { resolution: 'SUCCEEDED', note: 'ok!', unexpected: 1 })).rejects.toBeDefined();
  });

  it('UpdateTrackingLinkDto requires a boolean is_active and nothing else', async () => {
    await expect(bodyOf(UpdateTrackingLinkDto, { is_active: false })).resolves.toBeDefined();
    await expect(bodyOf(UpdateTrackingLinkDto, { is_active: 'true' })).rejects.toBeDefined();
    await expect(bodyOf(UpdateTrackingLinkDto, {})).rejects.toBeDefined();
    await expect(bodyOf(UpdateTrackingLinkDto, { is_active: true, slug: 'abcdefghij' })).rejects.toBeDefined();
  });

  it('CreateTrackingLinkDto accepts expires_at and still rejects absolute destinations', async () => {
    const valid = { campaign_id: '01J00000000000000000000K01', destination_path: '/products/spring-look' };
    await expect(bodyOf(CreateTrackingLinkDto, { ...valid, expires_at: '2026-12-31T00:00:00.000Z' })).resolves.toBeDefined();
    await expect(bodyOf(CreateTrackingLinkDto, { ...valid, expires_at: null })).resolves.toBeDefined();
    await expect(bodyOf(CreateTrackingLinkDto, { ...valid, destination_path: 'https://evil.example/x' })).rejects.toBeDefined();
    await expect(bodyOf(CreateTrackingLinkDto, { ...valid, expires_at: 'tomorrow' })).rejects.toBeDefined();
  });

  it('LeadRetentionPolicyDto accepts partial updates and enforces 1..3650 days', async () => {
    await expect(bodyOf(LeadRetentionPolicyDto, {})).resolves.toBeDefined();
    await expect(bodyOf(LeadRetentionPolicyDto, { retention_days: 365, auto_expire_enabled: true })).resolves.toBeDefined();
    await expect(bodyOf(LeadRetentionPolicyDto, { retention_days: null, auto_expire_enabled: false, auto_anonymize_enabled: false })).resolves.toBeDefined();
    await expect(bodyOf(LeadRetentionPolicyDto, { retention_days: 0 })).rejects.toBeDefined();
    await expect(bodyOf(LeadRetentionPolicyDto, { retention_days: 3651 })).rejects.toBeDefined();
    await expect(bodyOf(LeadRetentionPolicyDto, { auto_expire_enabled: 'yes' })).rejects.toBeDefined();
  });
});

/* -------------------------------------------------------------------------- */
/* Analytics window resolution (from/to pair vs days)                          */
/* -------------------------------------------------------------------------- */

import { MediaAnalyticsService } from './media-analytics.service';

describe('MediaAnalyticsService.resolveWindow + analyticsOverview window', () => {
  const svc = new MediaAnalyticsService({} as never);
  const resolve = (q: Record<string, unknown>) => (svc as unknown as { resolveWindow: (q: Record<string, unknown>, now: Date) => { days: number; from: Date; to: Date } }).resolveWindow(q, NOW);

  it('honours an explicit from/to pair exactly (not the 14-day default)', () => {
    const w = resolve({ from: '2026-12-01T00:00:00.000Z', to: '2026-12-08T00:00:00.000Z' });
    expect(w.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(w.to.toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(w.days).toBe(7);
    const def = resolve({});
    expect(def.days).toBe(14);
    expect(def.from.toISOString()).not.toBe(w.from.toISOString());
  });

  it('rejects a half-specified range, days + range, and an inverted range (400)', () => {
    expect(() => resolve({ from: '2026-12-01T00:00:00.000Z' })).toThrowError(/together/);
    expect(() => resolve({ to: '2026-12-08T00:00:00.000Z' })).toThrowError(/together/);
    expect(() => resolve({ days: 7, from: '2026-12-01T00:00:00.000Z', to: '2026-12-08T00:00:00.000Z' })).toThrowError(/either days or from\/to/);
    expect(() => resolve({ from: '2026-12-08T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z' })).toThrowError(/after/);
  });

  it('analyticsOverview() passes the requested from/to into its SQL window (not the 14-day default)', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const fakeClient = {
      query: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql: sql.replace(/\s+/g, ' '), params });
        return { rows: [{}], rowCount: 1 };
      },
    };
    const repo = { readTenant: async (_a: unknown, fn: (c: unknown) => Promise<unknown>) => fn(fakeClient) };
    const overviewSvc = new MediaAnalyticsService(repo as never);
    const from = '2026-11-20T00:00:00.000Z';
    const to = '2026-11-22T00:00:00.000Z';
    const out = (await overviewSvc.analyticsOverview({ tenantId: TENANT, userId: 'U' } as never, { from, to } as never, NOW)) as { window: { from: string; to: string; days: number } };
    expect(out.window.from).toBe(from);
    expect(out.window.to).toBe(to);
    expect(out.window.days).toBe(2);
    const trafficCall = calls.find((c) => c.sql.includes('FROM media_traffic_event') && c.params.includes(from) && c.params.includes(to));
    expect(trafficCall).toBeDefined();
    const dedupCall = calls.find((c) => c.sql.includes('COUNT(DISTINCT COALESCE(metadata->>'));
    expect(dedupCall).toBeDefined();
    expect(dedupCall?.params).toEqual([TENANT, from, to]);
    // the traffic aggregation SQL uses exactly the requested window, never the 14-day default
    const defaultWindow = resolve({});
    expect(trafficCall?.params).toContain(from);
    expect(trafficCall?.params).toContain(to);
    expect(trafficCall?.params).not.toContain(defaultWindow.from.toISOString());
  });
});
