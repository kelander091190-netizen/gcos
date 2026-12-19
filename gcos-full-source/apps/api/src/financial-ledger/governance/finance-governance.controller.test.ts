import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AllExceptionsFilter } from '../../common/all-exceptions.filter';
import { SessionGuard } from '../../auth/session.guard';
import { MerchantRoleGuard } from '../../auth/merchant-role.guard';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import type { Pool } from 'pg';
import { FinanceGovernanceController } from './finance-governance.controller';
import { FinanceGovernanceService } from './finance-governance.service';
import { FinanceExportService } from './finance-export.service';

/**
 * FIN-004 HTTP evidence for the complete approval flow. The service uses the
 * same append-only fake store; guards are stubbed to inject server-derived
 * merchant/platform actors. The test proves the two roles are distinct and
 * that a decision is persisted and readable through the API.
 */
const APP = '01J00000000000000000000001';
const MERCHANT = '01J00000000000000000000002';
const REVIEWER = '01J00000000000000000000003';

let merchantActor: string | null = MERCHANT;
let platformActor: string | null = REVIEWER;

class StubMerchantGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ auth?: unknown }>();
    if (!merchantActor) throw new UnauthorizedException('merchant required');
    req.auth = { userId: merchantActor, tenantId: '01JTENANT0000000000000001' };
    return true;
  }
}

class StubPlatformGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ platform?: unknown }>();
    if (!platformActor) throw new UnauthorizedException('platform required');
    req.platform = { userId: platformActor };
    return true;
  }
}

function fakePool(): Pool {
  const events: Array<{ principal: string; resultRef: string }> = [];
  return {
    async query(sql: string, params: unknown[]) {
      if (sql.includes('INSERT INTO public.ops_idempotency_request')) {
        events.push({ principal: String(params[1]), resultRef: String(params[4]) });
        return { rows: [], rowCount: 1 };
      }
      const principal = String(params[0]);
      return {
        rows: events
          .filter((e) => e.principal === principal)
          .map((e) => ({ result_ref: e.resultRef })),
        rowCount: 0,
      };
    },
  } as unknown as Pool;
}

function requestIdMiddleware(req: { header: (n: string) => string | undefined; requestId?: string }, res: { setHeader: (n: string, v: string) => void }, next: () => void) {
  req.requestId = 'fin-004-request';
  res.setHeader('x-request-id', 'fin-004-request');
  next();
}

async function jsonData(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json()) as { data?: Record<string, unknown> };
  return body.data ?? {};
}

describe('FIN-004 finance approval complete HTTP flow', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const pool = fakePool();
    Reflect.defineMetadata('design:paramtypes', [FinanceGovernanceService, FinanceExportService], FinanceGovernanceController);
    const moduleRef = await Test.createTestingModule({
      controllers: [FinanceGovernanceController],
      providers: [
        { provide: FinanceGovernanceService, useFactory: () => new FinanceGovernanceService(pool) },
        { provide: FinanceExportService, useValue: { exportPeriod: vi.fn() } },
      ],
    })
      .overrideGuard(SessionGuard)
      .useValue(new StubMerchantGuard())
      .overrideGuard(MerchantRoleGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(CommercialPlatformGuard)
      .useValue(new StubPlatformGuard())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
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
    merchantActor = MERCHANT;
    platformActor = REVIEWER;
  });

  it('creates, decides, reads and locks through the two guarded roles', async () => {
    const created = await fetch(`${base}/api/v1/merchant/finance/approval-requests`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ applicationId: APP, period: '2026-12' }),
    });
    expect(created.status).toBe(201);
    expect(await jsonData(created)).toMatchObject({ status: 'REQUESTED', requested_by: MERCHANT });

    const decided = await fetch(`${base}/api/v1/platform/finance/approvals/${APP}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE', reason: 'separation of duties verified' }),
    });
    expect(decided.status).toBe(200);
    expect(await jsonData(decided)).toMatchObject({ status: 'APPROVED', reviewer_id: REVIEWER });

    const read = await fetch(`${base}/api/v1/platform/finance/approvals/${APP}`);
    expect(read.status).toBe(200);
    expect(await jsonData(read)).toMatchObject({ status: 'APPROVED' });

    const locked = await fetch(`${base}/api/v1/platform/finance/periods/2026-12/lock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: 'LOCKED' }),
    });
    expect(locked.status).toBe(200);
    expect(await jsonData(locked)).toMatchObject({ state: 'LOCKED' });
  });

  it('rejects a missing platform actor before any decision', async () => {
    platformActor = null;
    const res = await fetch(`${base}/api/v1/platform/finance/approvals/${APP}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE', reason: 'unauthenticated' }),
    });
    expect(res.status).toBe(401);
  });
});
