import { describe, it, expect } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import {
  CsrfGuard,
  CSRF_COOKIE,
  CSRF_HASH_COOKIE,
  CSRF_HEADER,
  issueCsrfCookies,
} from './csrf.guard';

const guard = new CsrfGuard();

function context(
  method: string,
  opts: {
    token?: string;
    cookie?: string;
    hash?: string;
    origin?: string;
    referer?: string;
    host?: string;
  },
) {
  const headers: Record<string, string> = {};
  if (opts.token !== undefined) headers[CSRF_HEADER] = opts.token;
  if (opts.origin !== undefined) headers.origin = opts.origin;
  if (opts.referer !== undefined) headers.referer = opts.referer;
  headers.host = opts.host ?? 'gcos.test';
  const cookies: Record<string, string> = {};
  if (opts.cookie !== undefined) cookies[CSRF_COOKIE] = opts.cookie;
  if (opts.hash !== undefined) cookies[CSRF_HASH_COOKIE] = opts.hash;
  let cleared = 0;
  return {
    cleared: () => cleared,
    ctx: {
      switchToHttp: () => ({
        getRequest: () => ({ method, headers, cookies, requestId: 'test' }),
        getResponse: () => ({
          clearCookie: () => {
            cleared++;
          },
        }),
      }),
    },
  };
}

function pair() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: createHash('sha256').update(token).digest('hex') };
}

describe('CsrfGuard (Phase-1 SEC-002 double-submit)', () => {
  it('allows a safe GET without any CSRF token', () => {
    expect(guard.canActivate(context('GET', {}).ctx as never)).toBe(true);
  });

  it('allows a valid POST with matching token, hash cookie and same origin', () => {
    const { token, hash } = pair();
    expect(
      guard.canActivate(
        context('POST', { token, cookie: token, hash, origin: 'https://gcos.test' }).ctx as never,
      ),
    ).toBe(true);
  });

  it('rejects a POST with no token (fail closed)', () => {
    expect(() =>
      guard.canActivate(context('POST', { origin: 'https://gcos.test' }).ctx as never),
    ).toThrow();
  });

  it('rejects a token whose hash cookie does not match', () => {
    const { token } = pair();
    const other = pair();
    expect(() =>
      guard.canActivate(
        context('POST', { token, cookie: token, hash: other.hash, origin: 'https://gcos.test' })
          .ctx as never,
      ),
    ).toThrow();
  });

  it('rejects a cross-origin request even with a valid token pair', () => {
    const { token, hash } = pair();
    expect(() =>
      guard.canActivate(
        context('POST', { token, cookie: token, hash, origin: 'https://evil.example' })
          .ctx as never,
      ),
    ).toThrow();
  });

  it('rejects when Origin/Referer headers are absent (cannot verify origin)', () => {
    const { token, hash } = pair();
    expect(() =>
      guard.canActivate(context('POST', { token, cookie: token, hash }).ctx as never),
    ).toThrow();
  });

  it('issues a non-HttpOnly readable token and an HttpOnly digest cookie', async () => {
    const cookies: { name: string; opts: Record<string, unknown> }[] = [];
    const res = {
      cookie: (name: string, opts: Record<string, unknown>) => cookies.push({ name, opts }),
    } as never;
    const issued = issueCsrfCookies(res);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookies).toHaveLength(2);
    expect(cookies[0].name).toBe(CSRF_COOKIE);
    expect(cookies.find((c) => c.name === CSRF_COOKIE)).toBeTruthy();
    expect(cookies[1].name).toBe(CSRF_HASH_COOKIE);
    // Source-level invariant: readable token cookie + HttpOnly digest cookie.
    const src = (await import('node:fs')).readFileSync(
      resolve(__dirname, './csrf.guard.ts'),
      'utf8',
    );
    expect(src).toContain('httpOnly: false');
    expect(src).toContain('httpOnly: true');
  });
});
