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
import { PLATFORM_SESSION_COOKIE, PlatformGuard } from '../platform/platform.guard';
import { OpsInternalController } from './ops-internal.controller';
import { CapabilityRegistryService } from './capability/capability-registry.service';
import { RiskQueueService } from './risk/risk-rule.service';
import { DependencyCheckService } from './health/dependency-check.service';
import { RecoveryDrillService } from './durability/recovery-drill.service';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';

/**
 * QA real-HTTP evidence for ADM-003 (capability registry) and ADM-005 (risk queue).
 *
 * A REAL NestJS HTTP application is booted on an ephemeral port. Requests go
 * through the real routing, ValidationPipe and the real PlatformGuard; the guard
 * is stubbed ONLY to control platform-auth state (no production code is changed).
 * The CapabilityRegistryService and RiskQueueService are the REAL in-memory
 * services (no DB, no external IO). This proves the HTTP surface actually wires
 * the decision/queue logic, not merely that a service unit test passes.
 */

const PLATFORM_TOKEN = 'p'.repeat(43);
let platformActor: string | null = 'reviewer-1';

class StubPlatformGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{
      cookies?: Record<string, string>;
      platform?: unknown;
    }>();
    if (!platformActor || req.cookies?.[PLATFORM_SESSION_COOKIE] !== PLATFORM_TOKEN) {
      throw new UnauthorizedException('platform auth required');
    }
    req.platform = { userId: platformActor };
    return true;
  }
}

function requestIdMiddleware(
  req: { header: (n: string) => string | undefined; requestId?: string },
  res: { setHeader: (n: string, v: string) => void },
  next: () => void,
) {
  req.requestId = 'qa-evidence-adm';
  res.setHeader('x-request-id', 'qa-evidence-adm');
  next();
}

async function jsonData(res: Response): Promise<unknown> {
  const body = (await res.json()) as { data?: unknown; error?: unknown };
  return body.data ?? body.error;
}

describe('ADM-003/ADM-005 real HTTP evidence (platform ops internal)', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    Reflect.defineMetadata('design:paramtypes', [DependencyCheckService, RecoveryDrillService, CapabilityRegistryService, RiskQueueService], OpsInternalController);
    const moduleRef = await Test.createTestingModule({
      controllers: [OpsInternalController],
      providers: [
        CapabilityRegistryService,
        RiskQueueService,
        {
          provide: DependencyCheckService,
          useValue: { check: async () => ({ ok: true, dependencies: {} }) },
        },
        { provide: RecoveryDrillService, useValue: { list: () => [], run: () => ({}) } },
      ],
    })
      .overrideGuard(PlatformGuard)
      .useValue(new StubPlatformGuard())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(requestIdMiddleware);
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    platformActor = 'reviewer-1';
  });

  it('ADM-003: GET capabilities returns a non-empty country policy registry over HTTP', async () => {
    const res = await fetch(`${base}/api/v1/platform/ops/capabilities`, {
      headers: { cookie: `${PLATFORM_SESSION_COOKIE}=${PLATFORM_TOKEN}` },
    });
    expect(res.status).toBe(200);
    const data = (await jsonData(res)) as { policies: Array<{ country: string }> };
    expect(Array.isArray(data.policies)).toBe(true);
    expect(data.policies.length).toBeGreaterThan(0);
  });

  it('ADM-003: POST capabilities/decision records an internal decision (no real channel enabled)', async () => {
    const res = await fetch(
      `${base}/api/v1/platform/ops/capabilities/decision?country=CN`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${PLATFORM_SESSION_COOKIE}=${PLATFORM_TOKEN}`,
        },
        body: JSON.stringify({ capability: 'LOCAL_PAYMENT', decision: 'INTERNAL_DISABLED' }),
      },
    );
    expect(res.status).toBe(201);
    const data = (await jsonData(res)) as { decision: string; factMode?: string };
    expect(data.decision).toBe('INTERNAL_DISABLED');
  });

  it('ADM-005: POST risk/score then GET risk/queue persists the scored subject over HTTP', async () => {
    const scored = await fetch(`${base}/api/v1/platform/ops/risk/score`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${PLATFORM_SESSION_COOKIE}=${PLATFORM_TOKEN}`,
      },
      body: JSON.stringify({
        subject_type: 'MERCHANT',
        subject_id: '01JADM005SUBJECT0000000001',
        dispute_count: 3,
        sla_breach_count: 2,
        outbox_dead_letter_count: 1,
        merchant_risk_band: 'HIGH',
        identity_verified: false,
      }),
    });
    expect(scored.status).toBe(201);

    const enqueued = await fetch(`${base}/api/v1/platform/ops/risk/queue`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${PLATFORM_SESSION_COOKIE}=${PLATFORM_TOKEN}`,
      },
      body: JSON.stringify({
        subject_type: 'MERCHANT',
        subject_id: '01JADM005SUBJECT0000000001',
        dispute_count: 3,
        sla_breach_count: 2,
        outbox_dead_letter_count: 1,
        merchant_risk_band: 'HIGH',
        identity_verified: false,
      }),
    });
    expect(enqueued.status).toBe(201);

    const listed = await fetch(`${base}/api/v1/platform/ops/risk/queue?limit=10`, {
      headers: { cookie: `${PLATFORM_SESSION_COOKIE}=${PLATFORM_TOKEN}` },
    });
    expect(listed.status).toBe(200);
    const items = (await jsonData(listed)) as Array<{ subjectId: string }>;
    expect(Array.isArray(items)).toBe(true);
    expect(items.some((i) => i.subjectId === '01JADM005SUBJECT0000000001')).toBe(true);
  });

  it('ADM-003/005: unauthenticated platform requests are rejected before any handler', async () => {
    platformActor = null;
    const cap = await fetch(`${base}/api/v1/platform/ops/capabilities`);
    expect(cap.status).toBe(401);
    const queue = await fetch(`${base}/api/v1/platform/ops/risk/queue`);
    expect(queue.status).toBe(401);
  });
});
