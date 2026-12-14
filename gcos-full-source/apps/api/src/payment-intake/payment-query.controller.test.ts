import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { PaymentQueryController } from './payment-query.controller';

const originalToken = process.env.PAYMENT_EVENT_INTAKE_TOKEN;
afterEach(() => {
  if (originalToken === undefined) delete process.env.PAYMENT_EVENT_INTAKE_TOKEN;
  else process.env.PAYMENT_EVENT_INTAKE_TOKEN = originalToken;
});

const INTENT = '01J0000000000000000000000P';
const TENANT = '01J0000000000000000000000A';

function controller() {
  const query = {
    getStatus: vi.fn(async () => ({ found: false, state: null })),
    getTimeline: vi.fn(async () => []),
    getDetail: vi.fn(async () => ({ found: false, state: null })),
  };
  return {
    controller: new PaymentQueryController(query as never),
    query,
  };
}

describe('PaymentQueryController (read-only routes, token-gated)', () => {
  it('C1 fails closed when no internal token is configured', async () => {
    delete process.env.PAYMENT_EVENT_INTAKE_TOKEN;
    const { controller: c, query } = controller();
    await expect(c.detail(INTENT, TENANT, 'token')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(c.status(INTENT, TENANT, 'token')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(c.timeline(INTENT, TENANT, 'token')).rejects.toBeInstanceOf(ForbiddenException);
    expect(query.getDetail).not.toHaveBeenCalled();
    expect(query.getStatus).not.toHaveBeenCalled();
    expect(query.getTimeline).not.toHaveBeenCalled();
  });

  it('C2 rejects wrong token and invalid ids without querying', async () => {
    process.env.PAYMENT_EVENT_INTAKE_TOKEN = 'correct-token';
    const { controller: c, query } = controller();
    await expect(c.detail(INTENT, TENANT, 'wrong-token')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(c.detail(INTENT, '', 'correct-token')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(c.timeline('', TENANT, 'correct-token')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(query.getDetail).not.toHaveBeenCalled();
    expect(query.getTimeline).not.toHaveBeenCalled();
  });

  it('C3 with valid token, all three routes delegate with (tenant_id, payment_intent_id)', async () => {
    process.env.PAYMENT_EVENT_INTAKE_TOKEN = 'correct-token';
    const { controller: c, query } = controller();

    await c.detail(INTENT, TENANT, 'correct-token');
    await c.status(INTENT, TENANT, 'correct-token');
    await c.timeline(INTENT, TENANT, 'correct-token');

    expect(query.getDetail).toHaveBeenCalledWith(TENANT, INTENT);
    expect(query.getStatus).toHaveBeenCalledWith(TENANT, INTENT);
    expect(query.getTimeline).toHaveBeenCalledWith(TENANT, INTENT);
  });
});
