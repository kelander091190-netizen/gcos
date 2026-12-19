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
import type { Pool } from 'pg';
import { ok } from '@gcos/shared';
import { PLATFORM_SESSION_COOKIE } from '../platform/platform.guard';
import { CommercialPlatformGuard } from '../platform/commercial-platform.guard';
import { SessionGuard } from '../auth/session.guard';
import { OPS_READ_STORE } from '../ops/persistence/postgres-ops-read.store';
import {
  MerchantReportingController,
  PlatformReportingController,
} from './reporting.controller';
import { ReportingService } from './reporting.service';

/**
 * AN-003 real-HTTP evidence for the platform operations report endpoints.
 *
 * A REAL Nest HTTP app is booted. Requests traverse real routing, ValidationPipe
 * (UTC range / report DTO validation) and the CommercialPlatformGuard (stubbed
 * only to control platform-auth state). The REAL ReportingService executes over
 * deterministic fake pools that record SQL, proving the endpoints actually call
 * the two read-only DEFINER functions (gcos_platform_dashboard /
 * gcos_platform_report_aggregates) and the read-only Ops snapshot, and never
 * claim real settlement/revenue. This upgrades the prior static/mock-only
 * evidence to the HTTP layer.
 */

const PLATFORM_TOKEN = 'p'.repeat(43);
let platformActor: string | null = 'platform-reviewer';

class StubCommercialPlatformGuard implements CanActivate {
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

function reportingPool(): { pool: Pool; sql: string[] } {
  const sql: string[] = [];
  const client = {
    query: async (text: string) => {
      sql.push(text);
      if (text === 'SELECT 1') return { rows: [] };
      if (text.includes('gcos_platform_dashboard')) {
        return {
          rows: [
            {
              data: {
                merchant_total: 5,
                merchant_active: 4,
                merchant_suspended: 1,
                store_total: 6,
                product_published: 7,
                order_total: 8,
                order_mock_paid: 3,
                payment_mode: 'MOCK_PAYMENT',
              },
            },
          ],
        };
      }
      if (text.includes('gcos_platform_report_aggregates')) {
        return {
          rows: [
            {
              data: {
                status_distribution: { paid: 3 },
                amount_by_currency: [{ currency: 'USD', amount_minor: '3000', count: 3 }],
                daily_series: [],
              },
            },
          ],
        };
      }
      return { rows: [] };
    },
    release: () => undefined,
  };
  return {
    pool: {
      query: (text: string) => client.query(text),
      connect: async () => client,
    } as unknown as Pool,
    sql,
  };
}

function requestIdMiddleware(
  req: { requestId?: string },
  res: { setHeader: (n: string, v: string) => void },
  next: () => void,
) {
  req.requestId = 'qa-evidence-an003';
  res.setHeader('x-request-id', 'qa-evidence-an003');
  next();
}

async function data(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json()) as { data?: Record<string, unknown> };
  return body.data ?? {};
}

describe('AN-003 platform operations report (real HTTP)', () => {
  let app: INestApplication;
  let base: string;
  let sql: string[];

  beforeAll(async () => {
    const { pool, sql: recorded } = reportingPool();
    sql = recorded;
    const opsRead = {
      mode: 'memory' as const,
      snapshot: async () => ({
        disputes: { OPEN: 2 },
        tickets: { OPEN: 1 },
        notifications: { total: 3, unread: 1 },
        outbox: { PENDING: 1, SENT: 2, DEAD_LETTER: 1 },
        lastErrorReasons: [{ reason: 'LOCAL_SINK_UNAVAILABLE', count: 1 }],
      }),
    };
    Reflect.defineMetadata(
      'design:paramtypes',
      [ReportingService],
      PlatformReportingController,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [PlatformReportingController, MerchantReportingController],
      providers: [
        {
          provide: ReportingService,
          useFactory: () => new ReportingService(pool, opsRead as never, pool),
        },
        { provide: OPS_READ_STORE, useValue: opsRead },
      ],
    })
      .overrideGuard(CommercialPlatformGuard)
      .useValue(new StubCommercialPlatformGuard())
      .overrideGuard(SessionGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(requestIdMiddleware);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  const H = () => ({ cookie: `${PLATFORM_SESSION_COOKIE}=${platformActor ? PLATFORM_TOKEN : ''}` });

  it('AN-003: GET platform/reports/overview reads both DEFINER functions over HTTP', async () => {
    const res = await fetch(
      `${base}/api/v1/platform/reports/overview?from=2026-12-01T00:00:00Z&to=2026-12-08T00:00:00Z`,
      { headers: H() },
    );
    expect(res.status).toBe(200);
    const view = await data(res);
    expect(view.scope).toBe('PLATFORM');
    const metrics = view.metrics as Record<string, unknown>;
    expect(metrics).toBeDefined();
    expect(sql.some((s) => s.includes('gcos_platform_dashboard'))).toBe(true);
    expect(sql.some((s) => s.includes('gcos_platform_report_aggregates'))).toBe(true);
    // Read-only and fail-closed: unavailable facts are explicit, never zero/fabricated.
    expect(JSON.stringify(view)).toContain('NOT_AVAILABLE');
  });

  it('AN-003: GET platform/ops/governance is read-only NOOP over HTTP', async () => {
    const res = await fetch(`${base}/api/v1/platform/ops/governance`, { headers: H() });
    expect(res.status).toBe(200);
    const view = await data(res);
    expect(JSON.stringify(view)).toContain('NOOP');
  });

  it('AN-003: unauthenticated report access is rejected over HTTP', async () => {
    platformActor = null;
    const res = await fetch(
      `${base}/api/v1/platform/reports/overview?from=2026-12-01T00:00:00Z&to=2026-12-08T00:00:00Z`,
    );
    expect(res.status).toBe(401);
  });
});
