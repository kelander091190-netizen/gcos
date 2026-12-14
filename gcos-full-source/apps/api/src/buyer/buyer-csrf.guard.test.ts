import { HttpException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { hashToken } from '../auth/crypto';
import { BUYER_CSRF_COOKIE } from './buyer.constants';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import { makeBuyerContext, makeResponseStub } from './buyer-test-utils';

const TOKEN = 'c'.repeat(43);

function request(overrides: Record<string, unknown> = {}) {
  return {
    headers: {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      referer: 'http://localhost:3000/buyer',
      'x-csrf-token': TOKEN,
    },
    cookies: { [BUYER_CSRF_COOKIE]: TOKEN },
    requestId: 'csrf-1',
    buyer: { csrfHash: hashToken(TOKEN) },
    socket: { remoteAddress: '::ffff:127.0.0.1' },
    ...overrides,
  };
}

describe('BuyerCsrfGuard', () => {
  const guard = new BuyerCsrfGuard(new BuyerCookieService());

  it('accepts a same-origin double-submit token', () => {
    expect(guard.canActivate(makeBuyerContext(request(), makeResponseStub()))).toBe(true);
  });

  it('rejects a token/cookie mismatch and clears cookies', () => {
    const res = makeResponseStub();
    const req = request({ cookies: { [BUYER_CSRF_COOKIE]: 'd'.repeat(43) } });
    expect(() => guard.canActivate(makeBuyerContext(req, res))).toThrow(HttpException);
    expect(res.cleared).toHaveLength(2);
  });

  it('rejects cross-origin POST even with a matching token', () => {
    const req = request({ headers: { ...request().headers, origin: 'http://evil.example' } });
    expect(() => guard.canActivate(makeBuyerContext(req, makeResponseStub()))).toThrow(
      HttpException,
    );
  });

  it('accepts a loopback Next.js rewrite using X-Forwarded-Host as public host', () => {
    const req = request({
      headers: {
        ...request().headers,
        host: 'localhost:3102',
        'x-forwarded-host': 'localhost:3000',
      },
    });
    expect(guard.canActivate(makeBuyerContext(req, makeResponseStub()))).toBe(true);
  });

  it('rejects a spoofed X-Forwarded-Host from a non-loopback client', () => {
    const req = request({
      headers: {
        ...request().headers,
        host: 'localhost:3102',
        'x-forwarded-host': 'localhost:3000',
      },
      socket: { remoteAddress: '203.0.113.9' },
    });
    expect(() => guard.canActivate(makeBuyerContext(req, makeResponseStub()))).toThrow(
      HttpException,
    );
  });

  it('rejects a missing Origin/Referer (fail closed)', () => {
    const req = request({ headers: { host: 'localhost:3000', 'x-csrf-token': TOKEN } });
    expect(() => guard.canActivate(makeBuyerContext(req, makeResponseStub()))).toThrow(
      HttpException,
    );
  });
});
