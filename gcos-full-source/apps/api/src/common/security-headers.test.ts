import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { securityHeaders, SECURITY_HEADERS } from './security-headers';

describe('Phase-1 SEC-003 baseline security headers', () => {
  it('sets nosniff / DENY / no-referrer headers on every response', () => {
    const setHeader = vi.fn();
    const next = vi.fn();
    securityHeaders({} as never, { setHeader } as never, next);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(setHeader).toHaveBeenCalledWith(name, value);
    }
    expect(next).toHaveBeenCalledOnce();
  });

  it('keeps header values conservative (no wildcard / allow-all)', () => {
    expect(SECURITY_HEADERS['X-Frame-Options']).toBe('DENY');
    expect(SECURITY_HEADERS['X-Content-Type-Options']).toBe('nosniff');
    expect(SECURITY_HEADERS['Referrer-Policy']).toBe('no-referrer');
  });

  it('is wired into the API bootstrap before routes', () => {
    const src = readFileSync(resolve(__dirname, '../main.ts'), 'utf8');
    expect(src).toContain("import { securityHeaders } from './common/security-headers'");
    expect(src.indexOf('app.use(securityHeaders)')).toBeLessThan(
      src.indexOf('app.setGlobalPrefix'),
    );
  });
});
