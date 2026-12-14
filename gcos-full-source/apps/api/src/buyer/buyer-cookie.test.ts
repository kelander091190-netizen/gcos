import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUYER_CSRF_COOKIE, BUYER_SESSION_COOKIE, BUYER_SESSION_TTL_MS } from './buyer.constants';
import { BuyerCookieService } from './buyer-cookie.service';
import { makeResponseStub } from './buyer-test-utils';

describe('BuyerCookieService', () => {
  const service = new BuyerCookieService();
  const originalNodeEnv = process.env.NODE_ENV;

  // Secure is derived from the fail-closed deployment policy: only explicit
  // development may omit it (localhost HTTP preview). Production-like runs
  // must always carry Secure; pin production here for the transport tests.
  beforeEach(() => {
    process.env.NODE_ENV = 'production';
  });
  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it('writes a Secure HttpOnly SameSite session cookie', () => {
    const res = makeResponseStub();
    service.setSession(res as never, 'session-token');
    expect(res.cookies).toHaveLength(1);
    expect(res.cookies[0]).toMatchObject({
      name: BUYER_SESSION_COOKIE,
      value: 'session-token',
      options: {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: BUYER_SESSION_TTL_MS,
      },
    });
  });

  it('writes a readable but non-HttpOnly CSRF cookie with the same transport security', () => {
    const res = makeResponseStub();
    service.setCsrf(res as never, 'csrf-token');
    expect(res.cookies[0]).toMatchObject({
      name: BUYER_CSRF_COOKIE,
      value: 'csrf-token',
      options: {
        httpOnly: false,
        secure: true,
        sameSite: 'lax',
        path: '/',
      },
    });
  });

  it('omits Secure only in explicit development preview, never in production', () => {
    process.env.NODE_ENV = 'development';
    const res = makeResponseStub();
    service.setSession(res as never, 'session-token');
    expect(res.cookies[0].options).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
    });
  });

  it('clears both cookies on invalid session', () => {
    const res = makeResponseStub();
    service.clear(res as never);
    expect(res.cleared.map((entry) => entry.name)).toEqual([
      BUYER_SESSION_COOKIE,
      BUYER_CSRF_COOKIE,
    ]);
  });
});
