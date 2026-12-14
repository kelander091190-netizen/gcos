import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { RequestIdMiddleware } from './request-id.middleware';

interface FakeRequest {
  requestId?: string;
  idempotencyKey?: string;
  header(name: string): string | undefined;
}

function fakeRequest(headers: Record<string, string>): FakeRequest {
  return { header: (name: string) => headers[name.toLowerCase()] };
}

function run(headers: Record<string, string>): {
  req: FakeRequest;
  headers: Record<string, string>;
  next: ReturnType<typeof vi.fn>;
} {
  const req = fakeRequest(headers);
  const responseHeaders: Record<string, string> = {};
  const res = { setHeader: (key: string, value: string) => (responseHeaders[key] = value) };
  const next = vi.fn();
  new RequestIdMiddleware().use(req as never, res as never, next as never);
  return { req, headers: responseHeaders, next };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('RequestIdMiddleware idempotency separation', () => {
  it('never reuses x-request-id as the idempotency key', () => {
    const { req, headers, next } = run({ 'x-request-id': 'trace-client-123' });
    expect(req.requestId).toBe('trace-client-123');
    expect(req.idempotencyKey).toMatch(UUID);
    expect(req.idempotencyKey).not.toBe(req.requestId);
    expect(headers['x-idempotency-key']).toBe(req.idempotencyKey);
    expect(next).toHaveBeenCalledOnce();
  });

  it('keeps an explicit validated Idempotency-Key for retries', () => {
    const { req } = run({
      'x-request-id': 'trace-1',
      'idempotency-key': 'order-retry-0001',
    });
    expect(req.requestId).toBe('trace-1');
    expect(req.idempotencyKey).toBe('order-retry-0001');
  });

  it('rejects malformed Idempotency-Key and replaces malformed trace ids', () => {
    expect(() => run({ 'idempotency-key': 'bad key!' })).toThrow(BadRequestException);
    const { req } = run({ 'x-request-id': 'bad trace!' });
    expect(req.requestId).toMatch(UUID);
  });
});
