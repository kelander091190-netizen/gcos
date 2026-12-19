import { describe, expect, it } from 'vitest';
import { NetworkGuardError, assertSafeExternalUrl, createAllowlistedUrlValidator } from './network-guard';
import { InputGuardError, assertBoundedInteger, assertBoundedString, assertPlainObject, stripDangerousKeys } from './input-guard';
import { boundOutput, escapeHtml, redactSecrets, safeJsonStringify } from './output-guard';

describe('SEC-003 network guard (SSRF)', () => {
  it('accepts a normal https URL', () => {
    const url = assertSafeExternalUrl('https://api.example.com/v1/orders?limit=10');
    expect(url.hostname).toBe('api.example.com');
    expect(url.port).toBe('');
  });

  it('rejects private loopback, link-local, CGNAT and metadata hosts', () => {
    for (const raw of [
      'http://127.0.0.1/admin',
      'https://10.0.0.5/',
      'https://169.254.169.254/latest/meta-data',
      'https://192.168.1.1/',
      'https://100.64.0.1/',
      'https://[::1]/',
      'https://localhost:8443/',
      'https://metadata.google.internal/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://user:pass@example.com/',
    ]) {
      expect(() => assertSafeExternalUrl(raw), raw).toThrow(NetworkGuardError);
    }
  });

  it('denies plain http unless explicitly allowed, and restricts ports', () => {
    expect(() => assertSafeExternalUrl('http://example.com/')).toThrow('NETWORK_SCHEME_FORBIDDEN');
    expect(assertSafeExternalUrl('http://example.com/', { allowHttp: true }).protocol).toBe('http:');
    expect(() => assertSafeExternalUrl('https://example.com:8443/')).toThrow('NETWORK_PORT_FORBIDDEN');
    expect(assertSafeExternalUrl('https://example.com:8443/', { allowedPorts: [443, 8443] }).port).toBe('8443');
  });

  it('supports strict host allowlist mode', () => {
    const validate = createAllowlistedUrlValidator(['partner.example.com']);
    expect(() => validate('https://evil.example.com/')).toThrow('NETWORK_HOST_NOT_ALLOWLISTED');
    expect(validate('https://partner.example.com/callback').hostname).toBe('partner.example.com');
  });
});

describe('SEC-003 input guard', () => {
  it('strips prototype-pollution carriers recursively', () => {
    const input = JSON.parse('{"a":1,"__proto__":{"polluted":true},"nested":{"constructor":{"x":1}}}');
    const clean = stripDangerousKeys(input) as Record<string, unknown>;
    expect(clean).toEqual({ a: 1, nested: {} });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('requires plain objects only', () => {
    expect(() => assertPlainObject([])).toThrow(InputGuardError);
    expect(() => assertPlainObject(new Date())).toThrow('INPUT_OBJECT_REQUIRED');
    expect(assertPlainObject({ a: 1 })).toEqual({ a: 1 });
  });

  it('enforces bounded strings and integers', () => {
    expect(assertBoundedString('  abc  ', { min: 2, max: 5 })).toBe('abc');
    expect(() => assertBoundedString('toolong', { max: 3 })).toThrow('INPUT_STRING_INVALID');
    expect(assertBoundedInteger('25', 1, 100)).toBe(25);
    expect(() => assertBoundedInteger('999', 1, 100)).toThrow('INPUT_INTEGER_INVALID');
    expect(() => assertBoundedInteger('1.5', 1, 100)).toThrow('INPUT_INTEGER_INVALID');
  });
});

describe('SEC-003 output guard', () => {
  it('escapes HTML-sensitive characters', () => {
    expect(escapeHtml('<img src="x" onerror=\'y\'>')).toBe('&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;');
  });

  it('redacts bearer tokens and secret assignments from log text', () => {
    expect(redactSecrets('Authorization: Bearer abcdefgh123456')).toContain('[REDACTED]');
    expect(redactSecrets('api_key=supersecretvalue123')).toContain('[REDACTED]');
  });

  it('serializes safely and bounds output length', () => {
    const json = safeJsonStringify(JSON.parse('{"ok":true,"__proto__":{"x":1}}'));
    expect(json).toBe('{"ok":true}');
    expect(boundOutput('abcdef', 3)).toBe('abc…');
  });
});
