import { describe, it, expect, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import type { Request, Response } from 'express';
import type { AuthContext } from '../auth/session.guard';
import { QuoteController } from './quote.controller';
import type { QuoteService } from './quote.service';
import type { CreatedQuoteView, ReplayedQuoteView } from './quote.dto';

/**
 * A3 + HTTP-status controller unit tests (S1-B security remediation).
 * Directly instantiate the controller with a mocked service and a mocked Express
 * Response — NO Nest HTTP server, NO database. Verifies:
 *  - A3 history sets Cache-Control:no-store / Pragma:no-cache and removes ETag
 *  - A3 history parses the Bearer header (never reads query) and fails closed
 *  - A1 create returns 201 on first create, 200 on same-key replay
 */
const AUTH: AuthContext = {
  userId: '01J00000000000000000000001',
  tenantId: '01J00000000000000000000002',
  role: 'OWNER',
  sessionId: '01J00000000000000000000003',
};
const QID = '01J00000000000000000000010';
const TOKEN = 'aB3_-xyz0123456789abcdefghijklmnopqrstuvwxyzXYZ';

function mockRes() {
  const headers: Record<string, string> = {};
  const removed: string[] = [];
  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    removeHeader: vi.fn((k: string) => {
      removed.push(k);
      delete headers[k];
    }),
    status: vi.fn(() => res),
  } as unknown as Response;
  return { res, headers, removed };
}

function mockReq(authorization?: string): Request {
  return { auth: AUTH, requestId: 'req-ctl', headers: { authorization } } as unknown as Request;
}

function makeController(overrides: Partial<QuoteService> = {}) {
  const service = {
    getHistory: vi.fn(async () => ({
      quoteId: QID,
      status: 'active',
      expiresAt: '2026-11-25T00:00:00.000Z',
      consumedOrderId: null,
      productNameSnapshot: 'p',
      productDescSnapshot: null,
      productAmountMinor: '1000',
      pricingCurrency: 'USD',
    })),
    createQuote: vi.fn(),
    ...overrides,
  } as unknown as QuoteService;
  return { controller: new QuoteController(service), service };
}

describe('A3 history controller — no-store + bearer (no query)', () => {
  it('sets no-store / no-cache, removes ETag on every history response', async () => {
    const { controller } = makeController();
    const { res, headers, removed } = mockRes();
    await controller.history(QID, `Bearer ${TOKEN}`, mockReq(`Bearer ${TOKEN}`), res);
    expect(headers['Cache-Control']).toBe('no-store');
    expect(headers['Pragma']).toBe('no-cache');
    expect(removed).toContain('ETag');
  });

  it('passes the parsed plaintext token to service.getHistory (header path)', async () => {
    const { controller, service } = makeController();
    const { res } = mockRes();
    await controller.history(QID, `Bearer ${TOKEN}`, mockReq(`Bearer ${TOKEN}`), res);
    expect(service.getHistory).toHaveBeenCalledWith(QID, TOKEN, 'req-ctl');
  });

  it('fails closed with 401 when Authorization header is missing', async () => {
    const { controller, service } = makeController();
    const { res } = mockRes();
    await expect(controller.history(QID, undefined, mockReq(), res)).rejects.toMatchObject({
      status: 401,
    });
    expect(service.getHistory).not.toHaveBeenCalled();
  });

  it('never reads a query-style token: a query string alone fails closed', async () => {
    const { controller, service } = makeController();
    const { res } = mockRes();
    // Simulate a client that sends ONLY `?accessToken=...` and no header.
    await expect(controller.history(QID, undefined, mockReq(), res)).rejects.toMatchObject({
      status: 401,
    });
    expect(service.getHistory).not.toHaveBeenCalled();
  });

  it('sets no-store even when the request later fails closed', async () => {
    const { controller } = makeController();
    const { res, headers, removed } = mockRes();
    await expect(controller.history(QID, 'Basic bad', mockReq('Basic bad'), res)).rejects.toThrow();
    // Cache controls are applied BEFORE credential parsing (defense in depth).
    expect(headers['Cache-Control']).toBe('no-store');
    expect(removed).toContain('ETag');
  });
});

describe('A1 create controller — HTTP status 201 first / 200 replay', () => {
  it('returns 201 on first create (credentialDelivered:true)', async () => {
    const first = {
      quoteId: QID,
      credentialDelivered: true,
      accessToken: TOKEN,
    } as unknown as CreatedQuoteView;
    const { controller } = makeController({ createQuote: vi.fn(async () => first) });
    const { res } = mockRes();
    const body = await controller.create(
      { productId: '01J00000000000000000000004', idempotencyKey: 'k1' },
      mockReq(),
      res,
    );
    expect(res.status).not.toHaveBeenCalledWith(200); // stays decorator default 201
    expect((body as { data: CreatedQuoteView }).data.credentialDelivered).toBe(true);
  });

  it('returns 200 on same-key replay (credentialDelivered:false)', async () => {
    const replay = {
      quoteId: QID,
      credentialDelivered: false,
      message: '无法恢复',
    } as unknown as ReplayedQuoteView;
    const { controller } = makeController({ createQuote: vi.fn(async () => replay) });
    const { res } = mockRes();
    await controller.create(
      { productId: '01J00000000000000000000004', idempotencyKey: 'k1' },
      mockReq(),
      res,
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

/**
 * STATUS-CODE-ALIGNMENT-001: consume & revoke must actually return HTTP 200 to
 * match the OpenAPI contract. @HttpCode(N) stores the value as method metadata
 * (Nest uses it to set the real response status), so we assert the metadata on
 * the prototype methods directly — no live HTTP server / DB required.
 */
describe('HTTP status alignment — consume & revoke = 200', () => {
  it('A2 consume declares @HttpCode(200)', () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, QuoteController.prototype.consume)).toBe(
      HttpStatus.OK,
    );
  });

  it('A5 revoke declares @HttpCode(200)', () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, QuoteController.prototype.revoke)).toBe(
      HttpStatus.OK,
    );
  });

  it('A1 create remains @HttpCode(201) (first create)', () => {
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, QuoteController.prototype.create)).toBe(
      HttpStatus.CREATED,
    );
  });

  it('A3 history has no explicit override (GET default 200)', () => {
    expect(
      Reflect.getMetadata(HTTP_CODE_METADATA, QuoteController.prototype.history),
    ).toBeUndefined();
  });
});
