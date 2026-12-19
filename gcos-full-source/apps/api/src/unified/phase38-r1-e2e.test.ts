/* eslint-disable @typescript-eslint/no-explicit-any -- dynamic HTTP envelope in acceptance harness */
import 'reflect-metadata';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SessionGuard, SESSION_COOKIE, type AuthContext } from '../auth/session.guard';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { PlatformGuard, type PlatformAuth } from '../platform/platform.guard';
import { USAGE_REPOSITORY } from './usage.repository';
import { InMemorySubscriptionRepository } from './subscription.repository';
import { InMemoryUsageRepository } from './usage-metering';
import { QuotaReservationLedger } from './authoritative-quota';
import { SubscriptionService } from './subscription.service';
import { UsageService } from './usage.service';
import { QuotaEnforcementService } from './quota-enforcement.service';
import { SubscriptionController } from './subscription.controller';
import { UsageController } from './usage.controller';
import { InternalSaasController } from './internal-saas.controller';

const TOKEN = 'm'.repeat(43);
const CSRF = 'c'.repeat(43);
const PLATFORM_TOKEN = 'p'.repeat(43);
const T_A = '01J00000000000000000000001';
const T_B = '01J00000000000000000000002';
const T_C = '01J00000000000000000000003';
const T_D = '01J00000000000000000000004';
const T_E = '01J00000000000000000000005';
const T_F = '01J00000000000000000000016';

class StubSession implements CanActivate {
  tenantId = T_A;
  authenticated = true;
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx
      .switchToHttp()
      .getRequest<{ cookies?: Record<string, string>; auth?: AuthContext }>();
    if (!this.authenticated || req.cookies?.[SESSION_COOKIE] !== TOKEN) {
      throw new UnauthorizedException('authentication required');
    }
    req.auth = {
      userId: '01J00000000000000000000099',
      tenantId: this.tenantId,
      role: 'owner',
      sessionId: 'session-r1',
    };
    return true;
  }
}
class StubMerchantGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}
class StubCsrf implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ headers?: Record<string, unknown> }>();
    if (req.headers?.['x-csrf-token'] !== CSRF) throw new UnauthorizedException('csrf required');
    return true;
  }
}
class StubPlatform implements CanActivate {
  authenticated = true;
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx
      .switchToHttp()
      .getRequest<{ cookies?: Record<string, string>; platform?: PlatformAuth }>();
    if (!this.authenticated || req.cookies?.gcos_platform_session !== PLATFORM_TOKEN) {
      throw new UnauthorizedException('platform authentication required');
    }
    req.platform = {
      userId: '01J00000000000000000000098',
      role: 'PLATFORM_OWNER',
      email: 'owner@example.invalid',
      displayName: 'R1 Owner',
      permissions: ['platform:refund:resolve'],
      sessionId: 'platform-session-r1',
    };
    return true;
  }
}

interface Envelope {
  ok?: boolean;
  data: any;
  error?: any;
}

describe('Phase38 R1 — 20 real SaaS E2E checks over NestJS HTTP', () => {
  let app: INestApplication;
  let base: string;
  let session: StubSession;
  let platform: StubPlatform;
  let subscriptions: SubscriptionService;

  const cookies = () => `${SESSION_COOKIE}=${TOKEN}`;
  const headers = () => ({
    'content-type': 'application/json',
    cookie: cookies(),
    'x-csrf-token': CSRF,
  });
  const platformHeaders = () => ({
    'content-type': 'application/json',
    cookie: `gcos_platform_session=${PLATFORM_TOKEN}`,
  });
  const bodyOf = async (res: Response): Promise<Envelope> => (await res.json()) as Envelope;

  const create = (
    _tenantId: string,
    planId: string,
    planVersion: string,
    extra: Record<string, unknown> = {},
  ) =>
    fetch(`${base}/api/v1/merchant/subscription`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ planId, planVersion, trialDays: 30, ...extra }),
    });

  const activate = (_tenantId: string, event = 'ACTIVATE') =>
    fetch(`${base}/api/v1/merchant/subscription/transitions`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ event }),
    });

  const authoritative = (_tenantId: string, metric: string) =>
    fetch(`${base}/api/v1/merchant/usage/quota?metric=${metric}`, {
      headers: { cookie: cookies() },
    });

  const businessAction = (
    tenantId: string,
    action: string,
    businessRef: string,
    simulateFailure = false,
  ) =>
    fetch(`${base}/api/v1/internal/saas/usage/business-actions`, {
      method: 'POST',
      headers: platformHeaders(),
      body: JSON.stringify({ tenantId, action, businessRef, simulateFailure }),
    });

  beforeAll(async () => {
    session = new StubSession();
    platform = new StubPlatform();
    const subRepo = new InMemorySubscriptionRepository();
    const usageRepo = new InMemoryUsageRepository();
    subscriptions = new SubscriptionService(subRepo);
    const usage = new UsageService(usageRepo, subscriptions);
    const quota = new QuotaEnforcementService(usage, new QuotaReservationLedger());

    const moduleRef = await Test.createTestingModule({
      controllers: [SubscriptionController, UsageController, InternalSaasController],
      providers: [
        { provide: USAGE_REPOSITORY, useValue: usageRepo },
        { provide: SubscriptionService, useValue: subscriptions },
        { provide: UsageService, useValue: usage },
        { provide: QuotaEnforcementService, useValue: quota },
      ],
    })
      .overrideGuard(SessionGuard)
      .useValue(session)
      .overrideGuard(MerchantRoleGuard)
      .useValue(new StubMerchantGuard())
      .overrideGuard(CsrfGuard)
      .useValue(new StubCsrf())
      .overrideGuard(PlatformGuard)
      .useValue(platform)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    app.setGlobalPrefix('api/v1');
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  beforeEach(() => {
    session.tenantId = T_A;
    session.authenticated = true;
    platform.authenticated = true;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('01 standard plan creates a subscription from the server catalogue', async () => {
    session.tenantId = T_A;
    const res = await create(T_A, 'starter', 'v1');
    expect(res.status).toBe(201);
    const body = await bodyOf(res);
    expect(body.data.subscription.plan).toMatchObject({ planId: 'starter', version: 'v1' });
    expect(body.data.subscription.plan.usageLimits).toMatchObject({ api_calls: 1000 });
    expect(body.data.simulation.mode).toBe('INTERNAL_SIMULATION');
  });

  it('02 premium plan creates a subscription with its own server quota', async () => {
    session.tenantId = T_B;
    const res = await create(T_B, 'growth', 'v1');
    expect(res.status).toBe(201);
    const body = await bodyOf(res);
    expect(body.data.subscription.plan.usageLimits).toMatchObject({
      API_CALLS: 5000,
      video_publish: 2,
    });
  });

  it('03 forged entitlements are ignored by create', async () => {
    session.tenantId = T_C;
    await create(T_C, 'starter', 'v1', { entitlements: ['PRIORITY_SUPPORT', 'W3_PUBLISH'] });
    const check = await fetch(
      `${base}/api/v1/merchant/subscription/entitlement?feature=PRIORITY_SUPPORT`,
      {
        headers: { cookie: cookies() },
      },
    );
    expect((await bodyOf(check)).data.decision.code).toBe('NOT_ENTITLED');
  });

  it('04 forged usageLimits are ignored by create', async () => {
    session.tenantId = T_D;
    await create(T_D, 'starter', 'v1', { usageLimits: { api_calls: 999999 } });
    const body = await bodyOf(await authoritative(T_D, 'api_calls'));
    expect(body.data.quotaLimit).toBe(1000);
    expect(body.data.source).toBe('SERVER_AUTHORITATIVE');
  });

  it('05 unknown planId is rejected', async () => {
    session.tenantId = '01J0000000000000000000000A';
    const res = await create('01J0000000000000000000000A', 'not_a_plan', 'v1');
    expect([400, 422]).toContain(res.status);
  });

  it('06 disabled plan cannot create a subscription', async () => {
    session.tenantId = '01J0000000000000000000000B';
    const res = await create('01J0000000000000000000000B', 'legacy', 'v1');
    expect(res.status).toBe(403);
  });

  it('07 upgrade takes the target snapshot from the server catalogue', async () => {
    session.tenantId = T_A;
    await activate(T_A);
    const res = await fetch(`${base}/api/v1/merchant/subscription/plan-change`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        targetPlanId: 'growth',
        targetVersion: 'v1',
        direction: 'UPGRADE',
        entitlements: [],
      }),
    });
    expect(res.status).toBe(201);
    const body = await bodyOf(res);
    expect(body.data.result.subscription.plan.planId).toBe('growth');
    expect(body.data.result.subscription.plan.entitlements).toContain('PRIORITY_SUPPORT');
  });

  it('08 downgrade revokes entitlements using the catalogue target', async () => {
    session.tenantId = T_B;
    await activate(T_B);
    const res = await fetch(`${base}/api/v1/merchant/subscription/plan-change`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ targetPlanId: 'core', targetVersion: 'v2', direction: 'DOWNGRADE' }),
    });
    expect(res.status).toBe(201);
    const body = await bodyOf(res);
    expect(body.data.result.subscription.plan.entitlements).toEqual([]);
    const check = await fetch(
      `${base}/api/v1/merchant/subscription/entitlement?feature=PRIORITY_SUPPORT`,
      {
        headers: { cookie: cookies() },
      },
    );
    expect((await bodyOf(check)).data.decision.code).toBe('NOT_ENTITLED');
  });

  it('09 expired subscription denies entitlement', async () => {
    const tenant = '01J0000000000000000000000C';
    session.tenantId = tenant;
    await fetch(`${base}/api/v1/merchant/subscription`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ planId: 'starter', planVersion: 'v1', trialDays: 1 }),
    });
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const res = await fetch(
      `${base}/api/v1/merchant/subscription/entitlement?feature=export_csv&at=${encodeURIComponent(future)}`,
      { headers: { cookie: cookies() } },
    );
    expect((await bodyOf(res)).data.decision.code).toBe('EXPIRED_SUBSCRIPTION');
  });

  it('10 trusted internal renewal event updates the subscription', async () => {
    const tenant = '01J0000000000000000000000D';
    session.tenantId = tenant;
    await create(tenant, 'starter', 'v1');
    await activate(tenant);
    await activate(tenant, 'RENEW_START');
    const res = await fetch(`${base}/api/v1/internal/saas/subscription/renewal-events`, {
      method: 'POST',
      headers: platformHeaders(),
      body: JSON.stringify({
        tenantId: tenant,
        event: 'RENEW_SUCCEEDED',
        source: 'INTERNAL_SIMULATION',
        factMode: 'INTERNAL_SIMULATION',
        eventKey: 'EVT_R1_10',
        billingPeriodKey: '2027-01',
        nextExpiresAt: '2027-02-28T23:59:59.000Z',
      }),
    });
    expect(res.status).toBe(201);
    const body = await bodyOf(res);
    expect(body.data.result.code).toBe('RENEWAL_APPLIED');
    expect(body.data.result.subscription.billingPeriodKey).toBe('2027-01');
  });

  it('11 merchant cannot submit a renewal success fact', async () => {
    const tenant = '01J0000000000000000000000E';
    session.tenantId = tenant;
    await create(tenant, 'starter', 'v1');
    const res = await fetch(`${base}/api/v1/merchant/subscription/renewals`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        event: 'RENEW_SUCCEEDED',
        eventKey: 'FORGED',
        billingPeriodKey: '2027-01',
        nextExpiresAt: '2027-02-28T23:59:59.000Z',
      }),
    });
    expect([400, 403, 409, 422]).toContain(res.status);
    const events = await bodyOf(
      await fetch(`${base}/api/v1/merchant/subscription/events`, {
        headers: { cookie: cookies() },
      }),
    );
    expect(events.data.some((e: { event: string }) => e.event === 'RENEW_SUCCEEDED')).toBe(false);
  });

  it('12 replayed trusted renewal is ignored without a second audit row', async () => {
    const tenant = '01J0000000000000000000000F';
    session.tenantId = tenant;
    await create(tenant, 'starter', 'v1');
    await activate(tenant);
    await activate(tenant, 'RENEW_START');
    const payload = {
      tenantId: tenant,
      event: 'RENEW_SUCCEEDED',
      source: 'OUTBOX_CONSUMER',
      factMode: 'INTERNAL_SIMULATION',
      eventKey: 'EVT_R1_12',
      billingPeriodKey: '2027-03',
      nextExpiresAt: '2027-04-30T23:59:59.000Z',
    };
    await fetch(`${base}/api/v1/internal/saas/subscription/renewal-events`, {
      method: 'POST',
      headers: platformHeaders(),
      body: JSON.stringify(payload),
    });
    const replay = await fetch(`${base}/api/v1/internal/saas/subscription/renewal-events`, {
      method: 'POST',
      headers: platformHeaders(),
      body: JSON.stringify(payload),
    });
    expect((await bodyOf(replay)).data.result.code).toBe('DUPLICATE_EVENT');
    const events = await bodyOf(
      await fetch(`${base}/api/v1/merchant/subscription/events`, {
        headers: { cookie: cookies() },
      }),
    );
    const successes = (events.data as unknown as Array<{ event: string }>).filter(
      (e) => e.event === 'RENEW_SUCCEEDED',
    );
    expect(successes).toHaveLength(1);
  });

  it('13 successful trusted business action meters exactly one server-derived unit', async () => {
    const tenant = '01J00000000000000000000010';
    session.tenantId = tenant;
    await create(tenant, 'growth', 'v1');
    await activate(tenant);
    const res = await businessAction(tenant, 'VIDEO_PUBLISH', 'VIDEO_R1_13');
    expect(res.status).toBe(201);
    expect((await bodyOf(res)).data.metering.status).toBe('RECORDED');
    const quota = await bodyOf(await authoritative(tenant, 'video_publish'));
    expect(quota.data.used).toBe(1);
  });

  it('14 failed business action releases reservation and meters zero', async () => {
    const tenant = '01J00000000000000000000011';
    session.tenantId = tenant;
    await create(tenant, 'growth', 'v1');
    await activate(tenant);
    const res = await businessAction(tenant, 'VIDEO_PUBLISH', 'VIDEO_R1_14_FAIL', true);
    expect([400, 422]).toContain(res.status);
    const quota = await bodyOf(await authoritative(tenant, 'video_publish'));
    expect(quota.data.used).toBe(0);
  });

  it('15 replayed business action is idempotent', async () => {
    const tenant = '01J00000000000000000000012';
    session.tenantId = tenant;
    await create(tenant, 'growth', 'v1');
    await activate(tenant);
    expect(
      (await bodyOf(await businessAction(tenant, 'POST_PUBLISH', 'POST_R1_15'))).data.metering
        .status,
    ).toBe('RECORDED');
    expect(
      (await bodyOf(await businessAction(tenant, 'POST_PUBLISH', 'POST_R1_15'))).data.metering
        .status,
    ).toBe('DUPLICATE_IGNORED');
    expect((await bodyOf(await authoritative(tenant, 'post_publish'))).data.used).toBe(1);
  });

  it('16 quota overflow rejects the business action', async () => {
    const tenant = '01J00000000000000000000013';
    session.tenantId = tenant;
    await create(tenant, 'growth', 'v1');
    await activate(tenant);
    expect((await businessAction(tenant, 'VIDEO_PUBLISH', 'VIDEO_R1_16_A')).status).toBe(201);
    expect((await businessAction(tenant, 'VIDEO_PUBLISH', 'VIDEO_R1_16_B')).status).toBe(201);
    const denied = await businessAction(tenant, 'VIDEO_PUBLISH', 'VIDEO_R1_16_C');
    expect(denied.status).toBe(403);
    expect((await bodyOf(await authoritative(tenant, 'video_publish'))).data.used).toBe(2);
  });

  it('17 concurrent requests cannot pass a near-limit quota', async () => {
    const tenant = '01J00000000000000000000014';
    session.tenantId = tenant;
    await create(tenant, 'growth', 'v1');
    await activate(tenant);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        businessAction(tenant, 'VIDEO_PUBLISH', `VIDEO_R1_17_${i}`),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 403)).toHaveLength(4);
    expect((await bodyOf(await authoritative(tenant, 'video_publish'))).data.used).toBe(2);
  });

  it('18 usage and quota stay isolated across tenants', async () => {
    session.tenantId = T_F;
    await create(T_F, 'growth', 'v1');
    await activate(T_F);
    session.tenantId = T_E;
    await create(T_E, 'growth', 'v1');
    await activate(T_E);
    await businessAction(T_F, 'VIDEO_PUBLISH', 'VIDEO_SHARED_REF');
    await businessAction(T_E, 'VIDEO_PUBLISH', 'VIDEO_SHARED_REF');
    const f = await bodyOf(await authoritative(T_F, 'video_publish'));
    const e = await bodyOf(await authoritative(T_E, 'video_publish'));
    expect(f.data.used).toBe(1);
    expect(e.data.used).toBe(1);
  });

  it('19 client-supplied quota limit is ignored on the authoritative route', async () => {
    session.tenantId = T_D;
    const body = await bodyOf(
      await fetch(`${base}/api/v1/merchant/usage/quota?metric=api_calls&limit=999999`, {
        headers: { cookie: cookies() },
      }),
    );
    expect(body.data.quotaLimit).toBe(1000);
    expect(body.data.source).toBe('SERVER_AUTHORITATIVE');
  });

  it('20 unauthorised platform identity cannot emit a trusted fact', async () => {
    platform.authenticated = false;
    const res = await fetch(`${base}/api/v1/internal/saas/usage/business-actions`, {
      method: 'POST',
      headers: platformHeaders(),
      body: JSON.stringify({ tenantId: T_A, action: 'VIDEO_PUBLISH', businessRef: 'VIDEO_R1_20' }),
    });
    expect(res.status).toBe(401);
  });
});
