import { describe, expect, it, vi } from 'vitest';
import { BuyerController } from './buyer.controller';
import { BUYER_SESSION_COOKIE } from './buyer.constants';
import { ClaimConfirmDto, ClaimRequestDto, CreateBuyerSessionDto } from './buyer.dto';
import type { BuyerClaimService } from './buyer-claim.service';
import type { BuyerOrderService } from './buyer-order.service';
import type { BuyerCookieService } from './buyer-cookie.service';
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

function makeController() {
  const sessions = {
    createSession: vi.fn(async () => ({
      sessionId: 'session-1',
      buyerRef: buyer.buyerRef,
      token: 't'.repeat(43),
      csrfToken: 'c'.repeat(43),
      expiresAt: new Date('2026-12-31T00:00:00Z'),
    })),
    revokeSession: vi.fn(async () => undefined),
    rotateSession: vi.fn(async () => ({
      sessionId: 'session-2',
      buyerRef: buyer.buyerRef,
      token: 'r'.repeat(43),
      csrfToken: 'd'.repeat(43),
      expiresAt: new Date('2026-12-31T00:00:00Z'),
    })),
    listIdentityLinks: vi.fn(async () => []),
  };
  const claims = {
    requestClaim: vi.fn(async () => ({
      requestId: 'claim-1',
      expiresAt: new Date('2026-12-01T01:00:00Z'),
    })),
    confirmClaim: vi.fn(async () => ({
      buyerRef: buyer.buyerRef,
      appUserId: 'user-1',
      verifiedAt: new Date('2026-12-01T00:00:00Z'),
    })),
  };
  const cookies = {
    setSession: vi.fn(),
    setCsrf: vi.fn(),
    clear: vi.fn(),
  };
  const controller = new BuyerController(
    sessions as unknown as BuyerSessionService,
    claims as unknown as BuyerClaimService,
    cookies as unknown as BuyerCookieService,
    {} as BuyerOrderService,
    { checkout: vi.fn() } as unknown as import('./buyer-checkout.service').BuyerCheckoutService,
  );
  return { controller, sessions, claims, cookies };
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    buyer,
    auth: { userId: 'user-1', tenantId: 'tenant-1', role: 'owner', sessionId: 'merchant-1' },
    cookies: { [BUYER_SESSION_COOKIE]: 't'.repeat(43) },
    headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
    socket: { remoteAddress: '203.0.113.9' },
    requestId: 'wiring-1',
    ...overrides,
  };
}

describe('Buyer controller wiring and isolation', () => {
  it('uses server-derived buyerRef, never the client body', async () => {
    const { controller, claims } = makeController();
    await controller.requestClaim(
      request() as never,
      { email: 'buyer@example.com', orderNo: 'order-1' } as ClaimRequestDto,
    );
    expect(claims.requestClaim).toHaveBeenCalledWith(
      expect.objectContaining({ buyerRef: buyer.buyerRef, orderNo: 'order-1' }),
    );
  });

  it('reads only app_user id from Merchant auth for verified claim', async () => {
    const { controller, claims } = makeController();
    await controller.confirmClaim(request() as never, 'order-1', {
      code: '123456',
    } as ClaimConfirmDto);
    expect(claims.confirmClaim).toHaveBeenCalledWith(
      expect.objectContaining({ buyerRef: buyer.buyerRef, appUserId: 'user-1' }),
    );
  });

  it('returns Buyer identity from req.buyer even when req.auth exists', () => {
    const { controller } = makeController();
    expect(controller.current(request() as never)).toMatchObject({ buyerRef: buyer.buyerRef });
  });

  it('does not expose buyerRef as a client-writable DTO property', () => {
    expect('buyerRef' in new CreateBuyerSessionDto()).toBe(false);
    expect('buyerRef' in new ClaimRequestDto()).toBe(false);
    expect('buyerRef' in new ClaimConfirmDto()).toBe(false);
  });
});
