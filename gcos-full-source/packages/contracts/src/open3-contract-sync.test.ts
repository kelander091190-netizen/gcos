import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES, OPEN3_ERROR_HTTP_STATUS, D3_AMOUNT_MISMATCH_HTTP_STATUS } from './response';

const m1a2Path = resolve(__dirname, '..', 'openapi.m1a2.yaml');
const p0Path = resolve(__dirname, '..', '..', '..', 'docs', '07_OPENAPI_P0.yaml');
const sharedResponsePath = resolve(__dirname, '..', '..', 'shared', 'src', 'response.ts');
const contractsResponsePath = resolve(__dirname, 'response.ts');

const m1a2 = readFileSync(m1a2Path, 'utf8');
const p0 = readFileSync(p0Path, 'utf8');
const sharedResponse = readFileSync(sharedResponsePath, 'utf8');
const contractsResponse = readFileSync(contractsResponsePath, 'utf8');

/** Extract the string literals inside an `export const ERROR_CODES = [ ... ]`. */
function extractErrorCodes(src: string): string[] {
  const block = src.match(/ERROR_CODES\s*=\s*\[([\s\S]*?)\]\s*as const/)?.[1] ?? '';
  return [...block.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
}

describe('OPEN-3 contract sync — shared/contracts consistency', () => {
  it('declares both new codes in contracts ERROR_CODES', () => {
    expect(ERROR_CODES).toContain('NOT_FOUND');
    expect(ERROR_CODES).toContain('QUOTE_IDEMPOTENCY_CONFLICT');
  });

  it('shared and contracts ERROR_CODES are byte-for-byte equal sets', () => {
    expect(extractErrorCodes(sharedResponse)).toEqual(extractErrorCodes(contractsResponse));
  });

  it('shared and contracts both bind 404 / 409 identically', () => {
    expect(OPEN3_ERROR_HTTP_STATUS.NOT_FOUND).toBe(404);
    expect(OPEN3_ERROR_HTTP_STATUS.QUOTE_IDEMPOTENCY_CONFLICT).toBe(409);
    expect(sharedResponse).toContain('NOT_FOUND: 404');
    expect(sharedResponse).toContain('QUOTE_IDEMPOTENCY_CONFLICT: 409');
    expect(contractsResponse).toContain('NOT_FOUND: 404');
    expect(contractsResponse).toContain('QUOTE_IDEMPOTENCY_CONFLICT: 409');
  });

  it('keeps QUOTE_ALREADY_CONSUMED and QUOTE_IDEMPOTENCY_CONFLICT independent', () => {
    const codes = extractErrorCodes(contractsResponse);
    expect(codes).toContain('QUOTE_ALREADY_CONSUMED');
    expect(codes).toContain('QUOTE_IDEMPOTENCY_CONFLICT');
    expect(codes.indexOf('QUOTE_ALREADY_CONSUMED')).not.toBe(
      codes.indexOf('QUOTE_IDEMPOTENCY_CONFLICT'),
    );
  });
});

describe('OPEN-3 contract sync — OpenAPI', () => {
  it('m1a2.yaml enum contains both codes', () => {
    expect(m1a2).toMatch(/- NOT_FOUND\s*$/m);
    expect(m1a2).toMatch(/- QUOTE_IDEMPOTENCY_CONFLICT\s*$/m);
  });

  it('07 P0 skeleton enum contains both codes (preserving its 13-code history)', () => {
    const enumBlock = p0.match(/enum:\s*\[AUTH_INVALID_CREDENTIALS[\s\S]*?\]/)?.[0] ?? '';
    expect(enumBlock).toContain('NOT_FOUND');
    expect(enumBlock).toContain('QUOTE_IDEMPOTENCY_CONFLICT');
    // Historical difference preserved: skeleton still omits these two.
    expect(enumBlock).not.toContain('VALIDATION_ERROR');
    expect(enumBlock).not.toContain('INTERNAL_ERROR');
  });

  it('both specs declare the 404 / 409 status bindings as contract text', () => {
    for (const spec of [m1a2, p0]) {
      expect(spec).toMatch(/NOT_FOUND\s*(?:->|to)\s*HTTP 404/);
      expect(spec).toMatch(/QUOTE_IDEMPOTENCY_CONFLICT\s*(?:->|to)\s*HTTP 409/);
    }
  });

  it('m1a2 keeps paths: {} (no fabricated endpoints)', () => {
    expect(m1a2).toMatch(/^paths:\s*\{\}\s*$/m);
  });
});

describe('S1-B D3 contract sync — amount mismatch 422', () => {
  it('declares QUOTE_AMOUNT_MISMATCH in both shared and contracts ERROR_CODES', () => {
    expect(extractErrorCodes(sharedResponse)).toContain('QUOTE_AMOUNT_MISMATCH');
    expect(extractErrorCodes(contractsResponse)).toContain('QUOTE_AMOUNT_MISMATCH');
  });

  it('both bind QUOTE_AMOUNT_MISMATCH to 422 identically, distinct from 409', () => {
    expect(D3_AMOUNT_MISMATCH_HTTP_STATUS.QUOTE_AMOUNT_MISMATCH).toBe(422);
    expect(sharedResponse).toContain('QUOTE_AMOUNT_MISMATCH: 422');
    expect(contractsResponse).toContain('QUOTE_AMOUNT_MISMATCH: 422');
    expect(OPEN3_ERROR_HTTP_STATUS.QUOTE_IDEMPOTENCY_CONFLICT).toBe(409);
  });

  it('both OpenAPI enums declare QUOTE_AMOUNT_MISMATCH', () => {
    expect(extractErrorCodes(sharedResponse).length).toBe(
      extractErrorCodes(contractsResponse).length,
    );
    expect(m1a2).toMatch(/- QUOTE_AMOUNT_MISMATCH\s*$/m);
    const enumBlock = p0.match(/enum:\s*\[AUTH_INVALID_CREDENTIALS[\s\S]*?\]/)?.[0] ?? '';
    expect(enumBlock).toContain('QUOTE_AMOUNT_MISMATCH');
  });
});
