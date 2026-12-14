import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { PaymentInternalController } from './payment-internal.controller';

const originalToken = process.env.PAYMENT_EVENT_INTAKE_TOKEN;
afterEach(() => {
  if (originalToken === undefined) delete process.env.PAYMENT_EVENT_INTAKE_TOKEN;
  else process.env.PAYMENT_EVENT_INTAKE_TOKEN = originalToken;
});

function controller() {
  const ingest = vi.fn(async () => ({ kind: 'APPLIED' }));
  const worker = { tick: vi.fn(async () => ({ processed: 0 })), tReap: vi.fn(async () => 0) };
  return {
    controller: new PaymentInternalController({ ingest } as never, worker as never),
    ingest,
    worker,
  };
}

describe('PaymentInternalController', () => {
  it('fails closed when no internal token is configured', async () => {
    delete process.env.PAYMENT_EVENT_INTAKE_TOKEN;
    const { controller: c, ingest } = controller();
    await expect(c.ingest({ provider: 'mock-pay' }, 'token')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(ingest).not.toHaveBeenCalled();
  });

  it('rejects a wrong token without calling the intake service', async () => {
    process.env.PAYMENT_EVENT_INTAKE_TOKEN = 'correct-token';
    const { controller: c, ingest } = controller();
    await expect(c.ingest({ provider: 'mock-pay' }, 'wrong-token')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(ingest).not.toHaveBeenCalled();
  });

  it('calls intake only with the configured internal token', async () => {
    process.env.PAYMENT_EVENT_INTAKE_TOKEN = 'correct-token';
    const { controller: c, ingest } = controller();
    const body = { provider: 'mock-pay', external_event_id: 'evt-1' };
    await expect(c.ingest(body, 'correct-token')).resolves.toEqual({ kind: 'APPLIED' });
    expect(ingest).toHaveBeenCalledWith(body);
  });
});
