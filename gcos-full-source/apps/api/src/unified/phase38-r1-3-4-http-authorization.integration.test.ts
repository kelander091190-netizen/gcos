import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import cookieParser from 'cookie-parser';
import {
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountSecurityService } from '../auth/account-security.service';
import { MfaEnforcementInterceptor } from '../auth/mfa-enforcement.interceptor';
import { MfaPolicyService } from '../auth/mfa-policy';
import { SessionGuard } from '../auth/session.guard';
import { StepUpService } from '../auth/step-up.service';
import { BUYER_SESSION_COOKIE } from '../buyer/buyer.constants';
import { BuyerCookieService } from '../buyer/buyer-cookie.service';
import { BuyerCsrfGuard } from '../buyer/buyer-csrf.guard';
import { BuyerSessionGuard } from '../buyer/buyer-session.guard';
import { BuyerSessionService } from '../buyer/buyer-session.service';
import { GuestOrderTrustAnchorService } from '../buyer/guest-order-trust-anchor.service';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { DATABASE_POOL } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { CreateTicketDto } from '../ops/dto/ops.dto';
import { PlatformAdminService } from '../ops/ops.admin.service';
import { OpsAuditService } from '../ops/ops.audit';
import { BuyerOpsController } from '../ops/buyer-ops.controller';
import { DisputeService } from '../ops/ops.dispute.service';
import { MerchantOpsController } from '../ops/merchant-ops.controller';
import { NotificationCenterService } from '../ops/ops.notification';
import { OpsAtomicService } from '../ops/persistence/ops-atomic.service';
import { OPS_READ_STORE, PostgresOpsReadStore } from '../ops/persistence/postgres-ops-read.store';
import { PostgresOpsStore } from '../ops/persistence/postgres-ops-store';
import {
  PostgresDisputeRepository,
  PostgresNotificationRepository,
  PostgresOpsAuditRepository,
  PostgresOutboxRepository,
  PostgresPlatformAdminRepository,
  PostgresTicketRepository,
} from '../ops/persistence/postgres-ops-repositories';
import { NoopNotificationSink } from '../ops/adapters/noop-notification.sink';
import { TrustAnchorOrderBinding } from '../ops/adapters/trust-anchor-order-binding';
import { PlatformOpsController } from '../ops/platform-ops.controller';
import { OpsTaskService } from '../ops/ops-task.service';
import { TicketService } from '../ops/ops.ticket.service';
import {
  OPS_ADMIN_REPOSITORY,
  OPS_AUDIT_REPOSITORY,
  OPS_DISPUTE_ORDER_BINDING,
  OPS_DISPUTE_REPOSITORY,
  OPS_NOTIFICATION_REPOSITORY,
  OPS_NOTIFICATION_SINK,
  OPS_OUTBOX_REPOSITORY,
  OPS_TICKET_REPOSITORY,
} from '../ops/ops.tokens';
import { PLATFORM_SESSION_COOKIE, PlatformGuard } from '../platform/platform.guard';

/**
 * Phase38 R1.3.3.4 (P1-02): REAL HTTP authorization chain.
 *
 * HTTP Request -> Controller -> Session/Buyer/Platform Guard -> RequirePlatform
 * permission -> MFA high-risk step-up interceptor -> Service -> Postgres read
 * store/repository -> DATABASE_POOL or PLATFORM_DATABASE_POOL -> PostgreSQL RLS
 * (0076/0077/0078). No guard, service or repository is mocked.
 *
 * Run gate: an isolated PG16 database with 0078 applied. Default target is the
 * dedicated gcos_r1_3_4_pg16_test database on the local isolated container.
 */
const BASE =
  process.env.R1_3_4_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_4_pg16_test';
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
};
const TENANT_SECRET_HEX =
  process.env.GCOS_TENANT_ASSERTION_SECRET ??
  'f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21';
const BUYER_SECRET_HEX =
  process.env.GCOS_BUYER_ASSERTION_SECRET ??
  '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6';

function roleUrl(role: string): string {
  const url = new URL(BASE);
  url.username = role;
  url.password = PW[role] ?? '';
  return url.toString();
}

const T_A = '01J00000000000000000000RA1';
const T_B = '01J00000000000000000000RB2';
const U_A = '01J00000000000000000000MA1';
const U_B = '01J00000000000000000000NB2';
const P_OWNER = '01J00000000000000000000PA1';
const P_VIEWER = '01J00000000000000000000PV2';
const LEGACY_U_A = '01J00000000000000000000UA1';
const LEGACY_U_B = '01J00000000000000000000UB2';
const LEGACY_P_OWNER = '01J00000000000000000000PO1';
const BUYER_A = 'guest_01J00000000000000000000RA1';
const BUYER_B = 'guest_01J00000000000000000000RB2';
const TICKET_T_A = 'r134-ticket-merchant-a';
const TICKET_T_B = 'r134-ticket-merchant-b';
const TICKET_B_A = 'r134-ticket-buyer-a';
const TICKET_B_B = 'r134-ticket-buyer-b';

const MERCHANT_TOKEN = randomBytes(32).toString('base64url');
const MERCHANT_B_TOKEN = randomBytes(32).toString('base64url');
const MERCHANT_PLATFORM_TOKEN = randomBytes(32).toString('base64url');
const BUYER_TOKEN = randomBytes(32).toString('base64url');
const BUYER_B_TOKEN = randomBytes(32).toString('base64url');
const OWNER_TOKEN = randomBytes(32).toString('base64url');
const VIEWER_TOKEN = randomBytes(32).toString('base64url');

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

interface PoolCounts {
  connect: number;
  query: number;
}

function trackPool(pool: Pool, counts: PoolCounts): Pool {
  return new Proxy(pool, {
    get(target, prop, receiver) {
      if (prop === 'connect') {
        return async (...args: unknown[]) => {
          counts.connect += 1;
          return target.connect(...(args as []));
        };
      }
      if (prop === 'query') {
        return (...args: unknown[]) => {
          counts.query += 1;
          return target.query(...(args as [string]));
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as Pool;
}

interface HttpResponse {
  status: number;
  body: Record<string, unknown>;
}

async function json(res: Response): Promise<HttpResponse> {
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** Nest/esbuild does not emit design:paramtypes; declare the real dependencies. */
function declareMetadata(): void {
  Reflect.defineMetadata('design:paramtypes', [DisputeService, TicketService, NotificationCenterService, OpsAtomicService], MerchantOpsController);
  Reflect.defineMetadata('design:paramtypes', [DisputeService, TicketService, NotificationCenterService, Object, OpsAtomicService], BuyerOpsController);
  Reflect.defineMetadata('design:paramtypes', [DisputeService, TicketService, NotificationCenterService, PlatformAdminService, OpsAuditService, OpsAtomicService, OpsTaskService], PlatformOpsController);
  Reflect.defineMetadata('design:paramtypes', [Object, OpsAuditService, NotificationCenterService], DisputeService);
  Reflect.defineMetadata('design:paramtypes', [Object, OpsAuditService, NotificationCenterService, Object], TicketService);
  Reflect.defineMetadata('design:paramtypes', [Object, Object, Object, OpsAuditService, Object], NotificationCenterService);
  Reflect.defineMetadata('design:paramtypes', [Object, OpsAuditService], PlatformAdminService);
  Reflect.defineMetadata('design:paramtypes', [Object], OpsAuditService);
  Reflect.defineMetadata('design:paramtypes', [PostgresOpsStore], OpsAtomicService);
  Reflect.defineMetadata('design:paramtypes', [Object, Object], PostgresOpsReadStore);
  Reflect.defineMetadata('design:paramtypes', [Object], SessionGuard);
  Reflect.defineMetadata('design:paramtypes', [Object, Reflector], PlatformGuard);
  Reflect.defineMetadata('design:paramtypes', [BuyerSessionService, BuyerCookieService], BuyerSessionGuard);
  Reflect.defineMetadata('design:paramtypes', [BuyerCookieService], BuyerCsrfGuard);
  Reflect.defineMetadata('design:paramtypes', [Object], AccountSecurityService);
  Reflect.defineMetadata('design:paramtypes', [AccountSecurityService], MfaPolicyService);
  Reflect.defineMetadata('design:paramtypes', [AccountSecurityService], StepUpService);
  Reflect.defineMetadata('design:paramtypes', [Object], GuestOrderTrustAnchorService);
  Reflect.defineMetadata('design:paramtypes', [GuestOrderTrustAnchorService], TrustAnchorOrderBinding);
  Reflect.defineMetadata('design:paramtypes', [CreateTicketDto, Object], MerchantOpsController.prototype.createTicket);
}

describe('Phase38 R1.3.3.4 real HTTP authorization chain (PG16)', () => {
  let app: INestApplication;
  let moduleRef: TestingModule;
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;
  let appCounts: PoolCounts;
  let platformCounts: PoolCounts;
  let base: string;
  const originalMode = process.env.OPS_PERSISTENCE_MODE;
  const originalMfaMode = process.env.MFA_ENFORCEMENT_MODE;
  const originalTenantSecret = process.env.GCOS_TENANT_ASSERTION_SECRET;
  const originalBuyerSecret = process.env.GCOS_BUYER_ASSERTION_SECRET;

  beforeAll(async () => {
    process.env.OPS_PERSISTENCE_MODE = 'postgres';
    process.env.MFA_ENFORCEMENT_MODE = 'off';
    process.env.GCOS_TENANT_ASSERTION_SECRET = TENANT_SECRET_HEX;
    process.env.GCOS_BUYER_ASSERTION_SECRET = BUYER_SECRET_HEX;
    declareMetadata();

    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 8 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });
    appCounts = { connect: 0, query: 0 };
    platformCounts = { connect: 0, query: 0 };
    const trackedApp = trackPool(appPool, appCounts);
    const trackedPlatform = trackPool(platformPool, platformCounts);
    await seed();

    moduleRef = await Test.createTestingModule({
      controllers: [MerchantOpsController, BuyerOpsController, PlatformOpsController],
      providers: [
        Reflector,
        { provide: DATABASE_POOL, useValue: trackedApp },
        { provide: PLATFORM_DATABASE_POOL, useValue: trackedPlatform },
        SessionGuard,
        PlatformGuard,
        BuyerSessionGuard,
        BuyerCsrfGuard,
        BuyerSessionService,
        BuyerCookieService,
        AccountSecurityService,
        MfaPolicyService,
        StepUpService,
        MfaEnforcementInterceptor,
        OpsAuditService,
        NotificationCenterService,
        DisputeService,
        TicketService,
        PlatformAdminService,
        OpsAtomicService,
        OpsTaskService,
        PostgresOpsStore,
        PostgresOpsReadStore,
        PostgresDisputeRepository,
        PostgresTicketRepository,
        PostgresNotificationRepository,
        PostgresOutboxRepository,
        PostgresPlatformAdminRepository,
        PostgresOpsAuditRepository,
        GuestOrderTrustAnchorService,
        TrustAnchorOrderBinding,
        NoopNotificationSink,
        { provide: OPS_DISPUTE_REPOSITORY, useExisting: PostgresDisputeRepository },
        { provide: OPS_TICKET_REPOSITORY, useExisting: PostgresTicketRepository },
        { provide: OPS_NOTIFICATION_REPOSITORY, useExisting: PostgresNotificationRepository },
        { provide: OPS_OUTBOX_REPOSITORY, useExisting: PostgresOutboxRepository },
        { provide: OPS_ADMIN_REPOSITORY, useExisting: PostgresPlatformAdminRepository },
        { provide: OPS_AUDIT_REPOSITORY, useExisting: PostgresOpsAuditRepository },
        { provide: OPS_READ_STORE, useExisting: PostgresOpsReadStore },
        { provide: OPS_DISPUTE_ORDER_BINDING, useExisting: TrustAnchorOrderBinding },
        { provide: OPS_NOTIFICATION_SINK, useExisting: NoopNotificationSink },
      ],
    }).compile();

    Reflect.defineMetadata(
      'design:paramtypes',
      [CreateTicketDto, Object],
      moduleRef.get(MerchantOpsController),
      'createTicket',
    );

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use((req: { requestId?: string }, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
      req.requestId = `r134-${randomBytes(6).toString('hex')}`;
      res.setHeader('x-request-id', req.requestId as string);
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(moduleRef.get(MfaEnforcementInterceptor));
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('HTTP_ADDRESS_UNAVAILABLE');
    base = `http://127.0.0.1:${address.port}/api/v1`;
  });

  afterAll(async () => {
    await app?.close();
    await moduleRef?.close();
    if (admin) {
      await clean();
      await admin.end();
    }
    await appPool?.end();
    await platformPool?.end();
    if (originalMode === undefined) delete process.env.OPS_PERSISTENCE_MODE;
    else process.env.OPS_PERSISTENCE_MODE = originalMode;
    if (originalMfaMode === undefined) delete process.env.MFA_ENFORCEMENT_MODE;
    else process.env.MFA_ENFORCEMENT_MODE = originalMfaMode;
    if (originalTenantSecret === undefined) delete process.env.GCOS_TENANT_ASSERTION_SECRET;
    else process.env.GCOS_TENANT_ASSERTION_SECRET = originalTenantSecret;
    if (originalBuyerSecret === undefined) delete process.env.GCOS_BUYER_ASSERTION_SECRET;
    else process.env.GCOS_BUYER_ASSERTION_SECRET = originalBuyerSecret;
  });

  beforeEach(() => {
    appCounts.connect = 0;
    appCounts.query = 0;
    platformCounts.connect = 0;
    platformCounts.query = 0;
  });

  async function seed(): Promise<void> {
    await clean();
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,$2,'x',0,now()),($3,$4,'x',0,now()),($5,$6,'x',0,now()),($7,$8,'x',0,now())
       ON CONFLICT (id) DO NOTHING`,
      [U_A, 'r134-merchant-a@e.invalid', U_B, 'r134-merchant-b@e.invalid', P_OWNER, 'r134-owner@e.invalid', P_VIEWER, 'r134-viewer@e.invalid'],
    );
    for (const [tenant, owner] of [[T_A, U_A], [T_B, U_B]]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,$3,'active',now()) ON CONFLICT (id) DO NOTHING`,
        [tenant, owner, `R134 ${tenant.slice(-2)}`],
      );
    }
    await admin.query(
      `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
       VALUES ($1,$2,'MERCHANT_OWNER',now()),($3,$4,'MERCHANT_OWNER',now())
       ON CONFLICT (tenant_id,user_id) DO NOTHING`,
      [T_A, U_A, T_B, U_B],
    );
    await admin.query(
      `INSERT INTO public.app_session (id,user_id,tenant_id,token_hash,expires_at,created_at)
       VALUES ($1,$2,$3,$4,now() + interval '1 hour',now()),($5,$6,$7,$8,now() + interval '1 hour',now())
       ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000SA1', U_A, T_A, tokenHash(MERCHANT_TOKEN),
       '01J00000000000000000000SB2', U_B, T_B, tokenHash(MERCHANT_B_TOKEN)],
    );
    await admin.query(
      `INSERT INTO public.buyer_session
         (id,token_hash,csrf_hash,buyer_ref,risk_state,expires_at,created_at,updated_at)
       VALUES ($1,$2,$3,$4,'active',now() + interval '1 hour',now(),now()),
              ($5,$6,$7,$8,'active',now() + interval '1 hour',now(),now())
       ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000BA1', tokenHash(BUYER_TOKEN), tokenHash('csrf-a'), BUYER_A,
       '01J00000000000000000000BB2', tokenHash(BUYER_B_TOKEN), tokenHash('csrf-b'), BUYER_B],
    );
    await admin.query(
      `INSERT INTO public.platform_role (user_id,role,display_name,created_at)
       VALUES ($1,'PLATFORM_OWNER','R134 Owner',now()),($2,'PLATFORM_VIEWER','R134 Viewer',now())
       ON CONFLICT (user_id) DO NOTHING`,
      [P_OWNER, P_VIEWER],
    );
    await admin.query(
      `INSERT INTO public.platform_session (id,user_id,token_hash,expires_at,created_at)
       VALUES ($1,$2,$3,now() + interval '1 hour',now()),
              ($4,$5,$6,now() + interval '1 hour',now()),
              ($7,$8,$9,now() + interval '1 hour',now())
       ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000SO1', P_OWNER, tokenHash(OWNER_TOKEN),
       '01J00000000000000000000SV2', P_VIEWER, tokenHash(VIEWER_TOKEN),
       '01J00000000000000000000SM1', U_A, tokenHash(MERCHANT_PLATFORM_TOKEN)],
    );
    await admin.query(
      `INSERT INTO public.ops_ticket
         (id,owner_scope,owner_id,tenant_id,subject,body,status,created_at,updated_at)
       VALUES ($1,'MERCHANT',$2,$2,'own A','merchant A body','OPEN',now(),now()),
              ($3,'MERCHANT',$4,$4,'own B','merchant B body','OPEN',now(),now()),
              ($5,'BUYER',$6,NULL,'buyer A','buyer A body','OPEN',now(),now()),
              ($7,'BUYER',$8,NULL,'buyer B','buyer B body','OPEN',now(),now())
       ON CONFLICT (id) DO NOTHING`,
      [TICKET_T_A, T_A, TICKET_T_B, T_B, TICKET_B_A, BUYER_A, TICKET_B_B, BUYER_B],
    );
  }

  async function clean(): Promise<void> {
    await admin.query(`DELETE FROM public.ops_ticket_reply WHERE ticket_id IN (SELECT id FROM public.ops_ticket WHERE subject = 'forged' OR body = 'forged body')`);
    await admin.query(`DELETE FROM public.ops_ticket WHERE subject = 'forged' OR body = 'forged body'`);
    await admin.query(`DELETE FROM public.ops_ticket_reply WHERE ticket_id = ANY($1::text[])`, [[TICKET_T_A, TICKET_T_B, TICKET_B_A, TICKET_B_B]]);
    await admin.query(`DELETE FROM public.ops_ticket WHERE id = ANY($1::text[])`, [[TICKET_T_A, TICKET_T_B, TICKET_B_A, TICKET_B_B]]);
    await admin.query(`DELETE FROM public.app_session WHERE user_id = ANY($1::char(26)[])`, [[U_A, U_B, LEGACY_U_A, LEGACY_U_B]]);
    await admin.query(`DELETE FROM public.buyer_session WHERE buyer_ref = ANY($1::text[])`, [[BUYER_A, BUYER_B]]);
    await admin.query(`DELETE FROM public.platform_session WHERE user_id = ANY($1::char(26)[])`, [[P_OWNER, P_VIEWER, U_A, LEGACY_P_OWNER, LEGACY_U_A]]);
    await admin.query(`DELETE FROM public.platform_role WHERE user_id = ANY($1::char(26)[])`, [[P_OWNER, P_VIEWER, LEGACY_P_OWNER]]);
    await admin.query(`DELETE FROM public.membership WHERE tenant_id = ANY($1::char(26)[])`, [[T_A, T_B]]);
    await admin.query(`DELETE FROM public.tenant WHERE id = ANY($1::char(26)[])`, [[T_A, T_B]]);
    await admin.query(`DELETE FROM public.app_user WHERE id = ANY($1::char(26)[])`, [[U_A, U_B, P_OWNER, P_VIEWER, LEGACY_U_A, LEGACY_U_B, LEGACY_P_OWNER]]);
  }

  function merchantCookie(token = MERCHANT_TOKEN): string {
    return `gcos_session=${token}`;
  }
  function buyerCookie(token = BUYER_TOKEN): string {
    return `${BUYER_SESSION_COOKIE}=${token}`;
  }
  function platformCookie(token = OWNER_TOKEN): string {
    return `${PLATFORM_SESSION_COOKIE}=${token}`;
  }

  it('HA-01 unauthenticated platform governance read is rejected', async () => {
    const res = await json(await fetch(`${base}/platform/ops/tickets`));
    expect([401, 403]).toContain(res.status);
  });

  it('HA-02 merchant principal without platform permission is rejected', async () => {
    const res = await json(await fetch(`${base}/platform/ops/tickets`, {
      headers: { cookie: `${merchantCookie()}; ${platformCookie(MERCHANT_PLATFORM_TOKEN)}` },
    }));
    expect([401, 403]).toContain(res.status);
  });

  it('HA-03 buyer principal cannot authenticate platform governance', async () => {
    const res = await json(await fetch(`${base}/platform/ops/tickets`, {
      headers: { cookie: buyerCookie() },
    }));
    expect([401, 403]).toContain(res.status);
  });

  it('HA-04 client-supplied platform role field is ignored and denied', async () => {
    const res = await json(await fetch(`${base}/platform/ops/users/${U_A}/role`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${merchantCookie()}; ${platformCookie(VIEWER_TOKEN)}`,
      },
      body: JSON.stringify({ role: 'PLATFORM_OWNER', reason: 'forged role field' }),
    }));
    expect(res.status).toBe(403);
  });

  it('HA-05 high-risk platform mutation without MFA step-up is denied', async () => {
    const res = await json(await fetch(`${base}/platform/ops/users/${U_A}/role`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: platformCookie() },
      body: JSON.stringify({ role: 'PLATFORM_ADMIN', reason: 'no step up' }),
    }));
    expect(res.status).toBe(403);
  });

  it('HA-06 legal platform owner read succeeds through PLATFORM_DATABASE_POOL', async () => {
    const res = await json(await fetch(`${base}/platform/ops/tickets`, {
      headers: { cookie: platformCookie() },
    }));
    expect(res.status).toBe(200);
    expect(platformCounts.connect).toBeGreaterThan(0);
    expect((res.body.data as unknown[]).length).toBe(4);
  });

  it('HA-07 merchant reads own ticket through DATABASE_POOL and signed tenant assertion', async () => {
    const res = await json(await fetch(`${base}/merchant/ops/tickets/${TICKET_T_A}`, {
      headers: { cookie: merchantCookie() },
    }));
    expect(res.status).toBe(200);
    expect(appCounts.connect).toBeGreaterThan(0);
    expect(platformCounts.connect).toBe(0);
    expect(((res.body.data as { subject: string }).subject)).toBe('own A');
  });

  it('HA-08 merchant cannot read another tenant ticket', async () => {
    const res = await json(await fetch(`${base}/merchant/ops/tickets/${TICKET_T_B}?tenantId=${T_A}&ownerId=${T_A}`, {
      headers: { cookie: merchantCookie() },
    }));
    expect([403, 404]).toContain(res.status);
    expect(platformCounts.connect).toBe(0);
  });

  it('HA-09 buyer reads own ticket through DATABASE_POOL and signed buyer assertion', async () => {
    const res = await json(await fetch(`${base}/buyer/ops/tickets/${TICKET_B_A}`, {
      headers: { cookie: buyerCookie() },
    }));
    expect(res.status).toBe(200);
    expect(appCounts.connect).toBeGreaterThan(0);
    expect(platformCounts.connect).toBe(0);
    expect(((res.body.data as { subject: string }).subject)).toBe('buyer A');
  });

  it('HA-10 buyer cannot read another buyer ticket', async () => {
    const res = await json(await fetch(`${base}/buyer/ops/tickets/${TICKET_B_B}?buyerRef=${BUYER_A}&ownerId=${BUYER_A}`, {
      headers: { cookie: buyerCookie() },
    }));
    expect([403, 404]).toContain(res.status);
    expect(platformCounts.connect).toBe(0);
  });

  it('HA-11 forged body identity fields are rejected by strict DTO validation', async () => {
    const res = await json(await fetch(`${base}/merchant/ops/tickets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: merchantCookie() },
      body: JSON.stringify({ subject: 'forged', body: 'forged body', tenantId: T_B, ownerId: T_B }),
    }));
    expect(res.status, JSON.stringify(res.body)).toBe(400);
  });

  it('HA-12 raw GUC forgery on the ordinary app role cannot bypass 0076/0077/0078', async () => {
    const client: PoolClient = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id',$1,true)`, [T_B]);
      await client.query(`SELECT set_config('app.user_id',$1,true)`, [U_B]);
      await client.query(`SELECT set_config('app.buyer_ref',$1,true)`, [BUYER_B]);
      await client.query(`SELECT set_config('app.platform_ops_scope','1',true)`);
      await client.query(`SELECT set_config('app.platform_actor_id','forged',true)`);
      const tickets = await client.query(`SELECT id FROM public.ops_ticket`);
      const disputes = await client.query(`SELECT id FROM public.ops_dispute`);
      await client.query('ROLLBACK');
      expect(tickets.rows).toHaveLength(0);
      expect(disputes.rows).toHaveLength(0);
    } finally {
      client.release();
    }
  });

  it('HA-13 high-risk interceptor metadata is present on the real handler', () => {
    const reflector = new Reflector();
    const actual = reflector.get<string>('phase18_high_risk_step_up', PlatformOpsController.prototype.userRole);
    expect(actual).toBe('privilege_elevation');
  });
});
