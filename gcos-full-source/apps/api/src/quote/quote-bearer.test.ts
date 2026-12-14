import { describe, it, expect } from 'vitest';
import { HttpException } from '@nestjs/common';
import { parseBearerToken, isBearerHeader } from './quote-bearer';

/**
 * A3 credential-transport unit tests (S1-B security remediation).
 * PURE parser only — no DB. Verifies strict `Authorization: Bearer` handling,
 * fail-closed on missing/malformed input, and that the raw token NEVER appears
 * in any thrown error message or exception payload.
 */
describe('A3 bearer parser (fail-closed, token-free errors)', () => {
  const TOKEN = 'aB3_-xyz0123456789abcdefghijklmnopqrstuvwxyzXYZ';

  it('accepts a well-formed Bearer header and returns the raw token', () => {
    expect(parseBearerToken(`Bearer ${TOKEN}`, 'r1')).toBe(TOKEN);
    expect(isBearerHeader(`Bearer ${TOKEN}`)).toBe(true);
  });

  it('rejects missing / non-string header (arrays, undefined)', () => {
    for (const bad of [undefined, ['Bearer x'], ['a', 'b']]) {
      expect(() => parseBearerToken(bad as string | string[] | undefined, 'r2')).toThrow(
        HttpException,
      );
    }
    expect(isBearerHeader(undefined)).toBe(false);
  });

  it('rejects non-Bearer schemes and query-style transport', () => {
    for (const bad of [
      TOKEN, // bare token, no scheme
      `Basic ${TOKEN}`,
      `accessToken=${TOKEN}`, // query-style string must not be accepted
      `bearer ${TOKEN}`, // scheme case-sensitive
      `Bearer`,
      `Bearer `,
    ]) {
      expect(() => parseBearerToken(bad, 'r3')).toThrow(HttpException);
      expect(isBearerHeader(bad)).toBe(false);
    }
  });

  it('rejects malformed tokens (too short, whitespace, illegal chars)', () => {
    for (const bad of [
      `Bearer short`,
      `Bearer ${'a'.repeat(19)}`, // below 20-char floor
      `Bearer ${'a'.repeat(513)}`, // above 512-char ceiling
      `Bearer ${TOKEN} extra`, // trailing payload
      `Bearer ${TOKEN}\n`, // newline / control
      `Bearer códice-con-caracteres-unicode`, // non-URL-safe
    ]) {
      expect(() => parseBearerToken(bad, 'r4')).toThrow(HttpException);
    }
  });

  it('never leaks the raw token into the thrown exception message', () => {
    const cases: Array<string | undefined> = [
      undefined,
      TOKEN,
      `Basic ${TOKEN}`,
      `Bearer short`, // below 20-char floor -> genuinely invalid
      `Bearer ${TOKEN} extra`,
    ];
    for (const c of cases) {
      try {
        parseBearerToken(c, 'r5');
        throw new Error('expected parse to fail');
      } catch (e) {
        const ex = e as HttpException;
        expect(ex).toBeInstanceOf(HttpException);
        expect(ex.getStatus()).toBe(401);
        expect(JSON.stringify(ex.message)).not.toContain(TOKEN);
        expect(JSON.stringify(ex.getResponse())).not.toContain(TOKEN);
      }
    }
  });

  it('fail-closed 401 carries a token-free AUTH_INVALID_CREDENTIALS envelope', () => {
    try {
      parseBearerToken(undefined, 'req-xyz');
    } catch (e) {
      const ex = e as HttpException;
      const body = JSON.parse(ex.message as string) as {
        error: { code: string; message: string; request_id: string };
      };
      expect(body.error.code).toBe('AUTH_INVALID_CREDENTIALS');
      expect(body.error.request_id).toBe('req-xyz');
      expect(body.error.message).not.toContain(TOKEN);
    }
  });
});
