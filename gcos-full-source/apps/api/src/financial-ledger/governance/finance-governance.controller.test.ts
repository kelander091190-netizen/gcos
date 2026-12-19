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

interface GovernanceEventRow {
  principal: string;
  key: string;
  resultRef: string;
}

interface GovernanceStore {
  events: GovernanceEventRow[];
  decisions: Set<string>;
  periodGuards: Set<string>;
}

function cloneStore(source: GovernanceStore): GovernanceStore {
  return {
    events: [...source.events],
    decisions: new Set(source.decisions),
    periodGuards: new Set(source.periodGuards),
  };
}

/**
 * HTTP-level fake pool compatible with the P0-03 transactional service
 * contract: it supports BEGIN/COMMIT/ROLLBACK, advisory locks, guard claims
 * and append-only audit writes. Assertions below remain unchanged; this only
 * restores the fake DB surface the service now requires.
 */
function fakePool(): Pool {
  const global: GovernanceStore = { events: [], decisions: new Set(), periodGuards: new Set() };
  const active: GovernanceStore[] = [];
  let working: GovernanceStore | null = null;
  const ok = { rows: [] as Array<Record<string, unknown>>, rowCount: 0 };

  const visible = (): GovernanceStore[] => [global, ...active.filter((s) => s !== working)];

  const query = async (sql: string, params: unknown[] = []) => {
    const w = working ?? global;

    if (sql === 'BEGIN') {
      working = cloneStore(global);
      active.push(working);
      return ok;
    }
    if (sql === 'COMMIT') {
      if (working) {
        global.events = [...working.events];
        global.decisions = new Set(working.decisions);
        global.periodGuards = new Set(working.periodGuards);
        active.splice(active.indexOf(working), 1);
      }
      working = null;
      return ok;
    }
    if (sql === 'ROLLBACK') {
      if (working) active.splice(active.indexOf(working), 1);
      working = null;
      return ok;
    }
    if (sql.includes('pg_advisory_xact_lock')) {
      return ok;
    }
    if (sql.includes('finance_governance_decision_guard')) {
      const app = String(params[0]);
      if (visible().some((s) => s.decisions.has(app))) {
        return { rows: [], rowCount: 0 };
      }
      w.decisions.add(app);
      return { rows: [{ application_id: app }], rowCount: 1 };
    }
    if (sql.includes('finance_governance_period_guard')) {
      const key = `${String(params[0])}:${String(params[1])}`;
      if (visible().some((s) => s.periodGuards.has(key))) {
        return { rows: [], rowCount: 0 };
      }
      w.periodGuards.add(key);
      return { rows: [{ period: params[0] }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.ops_idempotency_request')) {
      const principal = String(params[1]);
      const key = String(params[2]);
      if (
        visible().some((s) => s.events.some((e) => e.principal === principal && e.key === key))
      ) {
        return { rows: [], rowCount: 0 };
      }
      w.events.push({ principal, key, resultRef: String(params[4]) });
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }

    const source = working ?? global;
    return {
      rows: source.events
        .filter((e) => e.principal === String(params[0]))
        .map((e) => ({ result_ref: e.resultRef })),
      rowCount: 0,
    };
  };

  return {
    query,
    connect: async () => ({ query, release: () => undefined }),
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
