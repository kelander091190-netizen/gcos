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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLATFORM_SESSION_COOKIE, PlatformGuard } from '../../platform/platform.guard';
import { FinancialObservationController } from './financial-observation.controller';
import { FinancialObservationReadService } from './financial-observation-read.service';
import { FINANCIAL_OBSERVATION_PORT, FINANCIAL_RECONCILIATION_READ_PORT } from './observation.tokens';

/**
 * QA real-HTTP evidence for FIN-003 (three-way reconciliation read) and FIN-006
 * (reconciliation difference cases) at the HTTP layer.
 *
 * A REAL Nest HTTP app is booted. Requests traverse real routing, ValidationPipe
 * and the PlatformGuard (stubbed only to control platform auth). The REAL
 * FinancialObservationReadService executes over in-memory read ports that return
 * deterministic OBSERVATION_ONLY reconciliation cases — proving the endpoints
 * are actually wired and return read-only, non-fabricated reconciliation facts.
 * FIN-004's complete approval HTTP flow is already covered by
 * finance-governance.controller.test.ts.
 */

const PLATFORM_TOKEN = 'p'.repeat(43);
let platformActor: string | null = 'ledger-reader';

class StubPlatformGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ cookies?: Record<string, string>; platform?: unknown }>();
    if (!platformActor || req.cookies?.[PLATFORM_SESSION_COOKIE] !== PLATFORM_TOKEN) {
      throw new UnauthorizedException('platform auth required');
    }
    req.platform = { userId: platformActor, role: 'admin' };
    return true;
  }
}

function requestIdMiddleware(req: { requestId?: string }, res: { setHeader: (n: string, v: string) => void }, next: () => void) {
  req.requestId = 'qa-evidence-fin';
  res.setHeader('x-request-id', 'qa-evidence-fin');
  next();
}
async function data(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json()) as { data?: Record<string, unknown> };
  return body.data ?? {};
}

describe('FIN-003/006 reconciliation read (real HTTP)', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const observationPort = {
      list: async () => [],
    };
    const reconciliationPort = {
      list: async () => [
        {
          caseId: '01JRECONCASE0000000000001',
          orderNo: 'GC-20261201-ABCDEF12',
          kind: 'AMOUNT_MISMATCH',
          status: 'OPEN',
          factMode: 'OBSERVATION_ONLY',
          amountDeltaMinor: '100',
          currency: 'USD',
          createdAt: new Date('2026-12-01T00:00:00Z').toISOString(),
        },
      ],
    };
    Reflect.defineMetadata(
      'design:paramtypes',
      [FinancialObservationReadService],
      FinancialObservationController,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [FinancialObservationController],
      providers: [
        FinancialObservationReadService,
        { provide: FINANCIAL_OBSERVATION_PORT, useValue: observationPort },
        { provide: FINANCIAL_RECONCILIATION_READ_PORT, useValue: reconciliationPort },
      ],
    })
      .overrideGuard(PlatformGuard)
      .useValue(new StubPlatformGuard())
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(requestIdMiddleware);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  const H = () => ({ cookie: `${PLATFORM_SESSION_COOKIE}=${platformActor ? PLATFORM_TOKEN : ''}` });

  it('FIN-003/006: GET platform/reconciliation returns read-only difference cases over HTTP', async () => {
    const res = await fetch(`${base}/api/v1/platform/reconciliation`, { headers: H() });
    expect(res.status).toBe(200);
    const view = await data(res);
    expect(view.factMode).toBe('OBSERVATION_ONLY');
    const cases = view.cases as Array<Record<string, unknown>>;
    expect(Array.isArray(cases)).toBe(true);
    expect(cases.length).toBe(1);
    expect(cases[0].kind).toBe('AMOUNT_MISMATCH');
    // No real settlement claim: fact mode stays observation-only.
    expect(JSON.stringify(view)).toContain('OBSERVATION_ONLY');
  });

  it('FIN-003: GET platform/financial-observation is reachable over HTTP', async () => {
    const res = await fetch(`${base}/api/v1/platform/financial-observation`, { headers: H() });
    expect(res.status).toBe(200);
    expect(['OBSERVATION_ONLY', 'UNVERIFIED']).toContain((await data(res)).factMode);
  });

  it('FIN-003/006: unauthenticated reconciliation read is rejected over HTTP', async () => {
    platformActor = null;
    const res = await fetch(`${base}/api/v1/platform/reconciliation`);
    expect(res.status).toBe(401);
  });
});
