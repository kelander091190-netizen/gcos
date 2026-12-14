import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { BUYER_SESSION_COOKIE } from './buyer.constants';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerDomainError } from './buyer.errors';
import { makeBuyerContext, makeResponseStub } from './buyer-test-utils';
import { BuyerSessionGuard } from './buyer-session.guard';
import type { BuyerSessionService } from './buyer-session.service';
import type { BuyerContext } from './buyer.types';

const buyer: BuyerContext = {
  buyerSessionId: '01J00000000000000000000000',
  buyerRef: 'guest_01J00000000000000000000001',
  appUserId: null,
  emailVerified: false,
  riskState: 'active',
  csrfHash: 'a'.repeat(64),
};

describe('BuyerSessionGuard', () => {
  it('sets req.buyer but clears any Merchant auth context', async () => {
    const resolveSession = vi.fn(async () => buyer);
    const guard = new BuyerSessionGuard(
      { resolveSession } as unknown as BuyerSessionService,
      new BuyerCookieService(),
    );
    const res = makeResponseStub();
    const req: Record<string, unknown> = {
      cookies: { [BUYER_SESSION_COOKIE]: 'a'.repeat(43) },
      requestId: 'trace-1',
      auth: { userId: 'merchant', tenantId: 'tenant', role: 'owner', sessionId: 's' },
    };
    const ok = await guard.canActivate(makeBuyerContext(req, res));
    expect(ok).toBe(true);
    expect(req.buyer).toEqual(buyer);
    expect(req.auth).toBeUndefined();
    expect(res.cleared).toHaveLength(0);
  });

  it('fails closed and clears cookies for an invalid credential', async () => {
    const resolveSession = vi.fn(async () => {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid');
    });
    const guard = new BuyerSessionGuard(
      { resolveSession } as unknown as BuyerSessionService,
      new BuyerCookieService(),
    );
    const res = makeResponseStub();
    const req: Record<string, unknown> = { cookies: {}, requestId: 'trace-2' };
    await expect(guard.canActivate(makeBuyerContext(req, res))).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(req.buyer).toBeUndefined();
    expect(res.cleared.map((entry) => entry.name)).toHaveLength(2);
  });

  it('never falls back to a Merchant session cookie', async () => {
    const resolveSession = vi.fn(async () => {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid');
    });
    const guard = new BuyerSessionGuard(
      { resolveSession } as unknown as BuyerSessionService,
      new BuyerCookieService(),
    );
    const req: Record<string, unknown> = {
      cookies: { gcos_session: 'merchant-token' },
      requestId: 'trace-3',
      auth: { userId: 'merchant' },
    };
    await expect(
      guard.canActivate(makeBuyerContext(req, makeResponseStub())),
    ).rejects.toBeInstanceOf(HttpException);
    expect(resolveSession).toHaveBeenCalledWith('');
    expect(req.buyer).toBeUndefined();
  });
});
