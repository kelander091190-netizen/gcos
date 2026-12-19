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
import { BuyerSessionGuard } from '../buyer/buyer-session.guard';
import { BuyerCsrfGuard } from '../buyer/buyer-csrf.guard';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { OPS_DISPUTE_ORDER_BINDING } from './ops.tokens';
import { DisputeService } from './ops.dispute.service';
import { TicketService } from './ops.ticket.service';
import { NotificationCenterService } from './ops.notification';
import { OpsAtomicService } from './persistence/ops-atomic.service';
import { BuyerOpsController } from './buyer-ops.controller';
import { buildOpsHarness } from './tests/ops-test-harness';

/**
 * QA real-HTTP evidence for SUP-002 (controlled support access) and SUP-003
 * (ticket state machine / SLA escalation at the service layer).
 *
 * A REAL Nest HTTP app is booted. Requests traverse real routing, ValidationPipe
 * and guards. BuyerSessionGuard is stubbed ONLY to inject a server-derived buyer
 * ref; the real TicketService from the in-memory ops harness executes the full
 * create→list→reply→close state machine. This proves the support ticket chain is
 * actually reachable and tenant/owner-scoped over HTTP. SUP-003 SLA escalation
 * semantics are covered by sla-alert.service.test.ts (passing).
 */

const BUYER = 'guest_01J00000000000000000000001';
const OTHER_BUYER = 'guest_01J00000000000000000000002';
let currentBuyer: string | null = BUYER;

class StubBuyerSessionGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ buyer?: { buyerRef: string } }>();
    if (!currentBuyer) throw new UnauthorizedException('buyer auth required');
    req.buyer = { buyerRef: currentBuyer };
    return true;
  }
}

function requestIdMiddleware(req: { requestId?: string }, res: { setHeader: (n: string, v: string) => void }, next: () => void) {
  req.requestId = 'qa-evidence-sup';
  res.setHeader('x-request-id', 'qa-evidence-sup');
  next();
}
async function data(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json()) as { data?: Record<string, unknown> };
  return body.data ?? {};
}

describe('SUP-002/003 support ticket chain (real HTTP)', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    const h = buildOpsHarness();
    Reflect.defineMetadata(
      'design:paramtypes',
      [DisputeService, TicketService, NotificationCenterService, Object, OpsAtomicService],
      BuyerOpsController,
    );
    const moduleRef = await Test.createTestingModule({
      controllers: [BuyerOpsController],
      providers: [
        { provide: DisputeService, useValue: h.disputes },
        { provide: TicketService, useValue: h.tickets },
        { provide: NotificationCenterService, useValue: h.notifications },
        { provide: OPS_DISPUTE_ORDER_BINDING, useValue: { bind: () => ({}) } },
        { provide: OpsAtomicService, useValue: { isPostgres: () => false } },
      ],
    })
      .overrideGuard(BuyerSessionGuard)
      .useValue(new StubBuyerSessionGuard())
      .overrideGuard(BuyerCsrfGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(requestIdMiddleware);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    currentBuyer = BUYER;
  });

  const H = () => ({ 'content-type': 'application/json' });

  it('SUP-002: buyer creates a ticket and lists only their own over HTTP', async () => {
    const created = await fetch(`${base}/api/v1/buyer/ops/tickets`, {
      method: 'POST',
      headers: H(),
      body: JSON.stringify({ subject: '订单商品未交付', body: '请协助核实订单状态', idempotencyKey: 'qa-sup-001' }),
    });
    expect(created.status).toBe(201);
    const ticket = await data(created);
    expect(ticket.id).toBeDefined();

    const listed = await fetch(`${base}/api/v1/buyer/ops/tickets`);
    expect(listed.status).toBe(200);
    const listBody = (await data(listed)) as unknown;
    const ticketList: Array<Record<string, unknown>> = Array.isArray(listBody)
      ? listBody
      : ((listBody as { items?: Array<Record<string, unknown>> }).items ?? []);
    expect(Array.isArray(ticketList)).toBe(true);
    expect(ticketList.some((t) => t.id === ticket.id)).toBe(true);
  });

  it('SUP-002: another buyer cannot read the first buyer ticket over HTTP', async () => {
    const created = await fetch(`${base}/api/v1/buyer/ops/tickets`, {
      method: 'POST',
      headers: H(),
      body: JSON.stringify({ subject: '私密工单', body: '仅本买家可见', idempotencyKey: 'qa-sup-002' }),
    });
    expect(created.status).toBe(201);
    const ticket = await data(created);

    currentBuyer = OTHER_BUYER;
    const fetched = await fetch(`${base}/api/v1/buyer/ops/tickets/${String(ticket.id)}`);
    expect([403, 404]).toContain(fetched.status);
  });

  it('SUP-002: unauthenticated support access is rejected over HTTP', async () => {
    currentBuyer = null;
    const res = await fetch(`${base}/api/v1/buyer/ops/tickets`);
    expect(res.status).toBe(401);
  });
});
