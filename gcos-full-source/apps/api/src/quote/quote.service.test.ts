import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import type { AuthContext } from '../auth/session.guard';
import { QuoteService } from './quote.service';
import type { CreateQuoteDto, ConsumeQuoteDto, CreatedQuoteView } from './quote.dto';

/**
 * S1-B Quote service orchestration tests — MOCK pool, NO PostgreSQL.
 *
 * These tests verify application-layer logic (token handling, idempotency
 * branches, trusted amount source, transaction boundary, DB-function call
 * contracts). They do NOT prove the DB functions exist or that a real
 * PostgreSQL integration passes — that requires the separately-authorized
 * increment SQL patch and a live test database (U-6).
 */

const AUTH: AuthContext = {
  userId: '01J00000000000000000000001',
  tenantId: '01J00000000000000000000002',
  role: 'OWNER',
  sessionId: '01J00000000000000000000003',
};

const PRODUCT = {
  id: '01J00000000000000000000004',
  name: 'Test Digital Product',
  description: 'desc',
  amount_minor: '1000',
  pricing_currency: 'USD',
};

interface QueryCall {
  sql: string;
  params: unknown[];
}

/** Test-only allow-all category gate: these tests cover quote logic, not ONB-004.
 *  The gate itself is verified in category-policy.service.test.ts. */
const ALLOW_GATE = {
  check: vi.fn(async () => ({ category: null, status: 'allowed' as const, policyVersion: 'test' })),
} as never;

function makeFakePool(
  handler: (call: QueryCall, callIndex: number) => { rows: unknown[]; rowCount?: number },
) {
  const calls: QueryCall[] = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      const call: QueryCall = { sql, params: params ?? [] };
      calls.push(call);
      const res = handler(call, calls.length - 1);
      return {
        rows: res.rows,
        rowCount: res.rowCount ?? res.rows.length,
        command: 'SELECT',
        fields: [],
      };
    }),
    release: vi.fn(),
  } as unknown as PoolClient;
  const pool = {
    connect: vi.fn(async () => client),
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      const call: QueryCall = { sql, params: params ?? [] };
      calls.push(call);
      const res = handler(call, calls.length - 1);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    }),
  } as unknown as Pool;
  return { pool, calls, client };
}

function quoteRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: '01J00000000000000000000010',
    status: 'active',
    idempotency_key: 'key-1',
    request_hash: 'a'.repeat(64),
    product_amount_minor: '1000',
    buyer_platform_fee_minor: '0',
    buyer_payable_total_minor: '1000',
    merchant_commission_minor: '0',
    merchant_net_amount_minor: '1000',
    pricing_currency: 'USD',
    product_id: PRODUCT.id,
    product_name_snapshot: PRODUCT.name,
    product_desc_snapshot: PRODUCT.description,
    product_amount_snapshot: '1000',
    product_currency_snapshot: 'USD',
    expires_at: new Date(Date.now() + 30 * 60 * 1000),
    consumed_order_id: null,
    ...overrides,
  };
}

const QID = '01J00000000000000000000010';
const CREATE_DTO: CreateQuoteDto = { productId: PRODUCT.id, idempotencyKey: 'key-1' };

/** Route a query to the right canned result based on SQL content. */
function defaultHandler(existingQuote: Record<string, unknown> | null, insertConflict: boolean) {
  return ({ sql }: QueryCall): { rows: unknown[]; rowCount?: number } => {
    if (/FROM product\b/.test(sql)) return { rows: [PRODUCT] };
    if (/FROM approved_currency/.test(sql)) return { rows: [{ code: 'USD' }] };
    if (/INSERT INTO quote/.test(sql)) return { rows: [], rowCount: insertConflict ? 0 : 1 };
    if (/FROM quote WHERE/.test(sql) && existingQuote) return { rows: [existingQuote] };
    if (/gcos_quote_access_create/.test(sql)) return { rows: [{}] };
    if (/gcos_quote_access_revoke/.test(sql)) return { rows: [], rowCount: 0 };
    if (/gcos_quote_order_finalize/.test(sql)) {
      return {
        rows: [
          {
            new_status: 'consumed',
            consumed_order_id_out: '01J00000000000000000000020',
            request_hash_out: 'b'.repeat(64),
          },
        ],
      };
    }
    if (/gcos_quote_access_lookup/.test(sql)) {
      return { rows: [{ tenant_id: AUTH.tenantId }] };
    }
    if (/SELECT id, status, expires_at, consumed_order_id, product_name_snapshot/.test(sql)) {
      return { rows: [quoteRow()] };
    }
    return { rows: [] };
  };
}

describe('QuoteService.createQuote (A1, D1, D4)', () => {
  let service: QuoteService;
  beforeEach(() => {});

  it('first create returns plaintext token ONCE with credentialDelivered:true', async () => {
    const { pool, calls, client } = makeFakePool(defaultHandler(null, false));
    service = new QuoteService(pool, ALLOW_GATE);
    const result = await service.createQuote(CREATE_DTO, AUTH, 'req-1');

    expect(result.credentialDelivered).toBe(true);
    if (result.credentialDelivered) {
      expect(result.accessToken.length).toBeGreaterThanOrEqual(40);
      // Token is high-entropy and not the hash.
      expect(result.accessToken).not.toMatch(/^[0-9a-f]{64}$/);
    }
    // Single transaction: BEGIN + SET LOCAL tenant/user are issued by withTenant.
    const sqls = calls.map((c) => c.sql);
    expect(sqls.some((s) => s === 'BEGIN')).toBe(true);
    expect(sqls.some((s) => s === 'COMMIT')).toBe(true);
    expect(sqls.some((s) => s.includes('set_config'))).toBe(true);
    // Quote and Access are created in the SAME transaction (same single client).
    expect(sqls.some((s) => /INSERT INTO quote/.test(s))).toBe(true);
    expect(sqls.some((s) => /gcos_quote_access_create/.test(s))).toBe(true);
    expect(client.release).toHaveBeenCalled();
  });

  it('same-key replay returns credentialDelivered:false and NO plaintext token', async () => {
    const { pool } = makeFakePool(
      defaultHandler(quoteRow({ request_hash: requestHashOf(PRODUCT.id) }), true),
    );
    service = new QuoteService(pool, ALLOW_GATE);
    const result = await service.createQuote(CREATE_DTO, AUTH, 'req-2');

    expect(result.credentialDelivered).toBe(false);
    if (!result.credentialDelivered) {
      expect(result).not.toHaveProperty('accessToken');
      expect(result.message).toContain('无法恢复');
    }
  });

  it('never sends a plaintext token or token_hash as a client-supplied create field', async () => {
    const { pool, calls } = makeFakePool(defaultHandler(null, false));
    service = new QuoteService(pool, ALLOW_GATE);
    await service.createQuote(CREATE_DTO, AUTH, 'req-3');
    const insert = calls.find((c) => /INSERT INTO quote/.test(c.sql))!;
    // tenant_id written is the SERVER-SESSION tenant (from AuthContext), never a DTO field.
    const params = insert.params as unknown[];
    expect(params[1]).toBe(AUTH.tenantId);
    // 5th param (index 4) is product amount from the DB product row, not client DTO.
    expect(params[4]).toBe('1000');
  });

  it('passes token_hash (64-hex) to the create facade, never plaintext', async () => {
    const { pool, calls } = makeFakePool(defaultHandler(null, false));
    service = new QuoteService(pool, ALLOW_GATE);
    await service.createQuote(CREATE_DTO, AUTH, 'req-4');
    const createCall = calls.find((c) => /gcos_quote_access_create/.test(c.sql))!;
    const tokenHash = createCall.params[0] as string;
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

import { hashToken as hashTokenForTest } from '../auth/crypto';
import { createHash } from 'node:crypto';

function requestHashOf(productId: string, regionCode?: string): string {
  return createHash('sha256')
    .update(JSON.stringify({ productId, regionCode: regionCode ?? null }))
    .digest('hex');
}

function consumeHandler(quote: Record<string, unknown>) {
  return ({ sql }: QueryCall): { rows: unknown[]; rowCount?: number } => {
    if (/FROM quote WHERE/.test(sql)) return { rows: [quote] };
    if (/gcos_quote_order_finalize/.test(sql)) {
      return {
        rows: [
          {
            new_status: 'consumed',
            consumed_order_id_out: '01J00000000000000000000020',
            request_hash_out: hashTokenForTest('order-req-1'),
          },
        ],
      };
    }
    return { rows: [] };
  };
}

describe('QuoteService.consumeQuote (A2, OPEN-2, D3)', () => {
  it('derives p_amount_minor from the persisted Quote snapshot, not client', async () => {
    const { pool, calls } = makeFakePool(consumeHandler(quoteRow()));
    const service = new QuoteService(pool, ALLOW_GATE);
    const dto: ConsumeQuoteDto = {
      buyerEmail: 'Buyer@Example.com',
      requestId: 'order-req-1',
      accessToken: 'plaintext-access-token-value',
    };
    await service.consumeQuote('01J00000000000000000000010', dto, AUTH, 'req-5');
    const finalize = calls.find((c) => /gcos_quote_order_finalize/.test(c.sql))!;
    // Param index 5 = p_amount_minor; must equal product_amount_minor snapshot (1000).
    expect(finalize.params[5]).toBe('1000');
    // Buyer email normalized.
    expect(finalize.params[4]).toBe('buyer@example.com');
  });

  it('uses q.request_hash (DB snapshot) as $10, never hashToken(requestId)', async () => {
    // The trusted Quote row carries the CREATE-time content hash (computed from
    // productId/regionCode). $10 MUST equal it — NOT hashToken(dto.requestId).
    const contentHash = requestHashOf(PRODUCT.id);
    const { pool, calls } = makeFakePool(consumeHandler(quoteRow({ request_hash: contentHash })));
    const service = new QuoteService(pool, ALLOW_GATE);
    const dto: ConsumeQuoteDto = {
      buyerEmail: 'buyer@example.com',
      requestId: 'a-completely-different-request-id',
      accessToken: 'plaintext-access-token-value',
    };
    await service.consumeQuote(QID, dto, AUTH, 'req-10');
    const finalize = calls.find((c) => /gcos_quote_order_finalize/.test(c.sql))!;
    // $9 (index 8) = token hash; $10 (index 9) = trusted content hash.
    expect(finalize.params[8]).toBe(hashTokenForTest('plaintext-access-token-value'));
    expect(finalize.params[9]).toBe(contentHash);
    expect(finalize.params[9]).not.toBe(hashTokenForTest(dto.requestId));
  });
});

describe('QuoteService.revokeAccess (A5, pending DB patch)', () => {
  it('calls the revoke facade and treats 0 rows as idempotent success', async () => {
    const { pool, calls } = makeFakePool(defaultHandler(null, false));
    const service = new QuoteService(pool, ALLOW_GATE);
    const result = await service.revokeAccess(
      '01J00000000000000000000010',
      { accessToken: 'plaintext-access-token-value' },
      AUTH,
      'req-7',
    );
    expect(result.revoked).toBe(true);
    expect(calls.some((c) => /gcos_quote_access_revoke/.test(c.sql))).toBe(true);
  });
});

/* ==================== S1-B security-remediation additions ====================
 * These Mock-pool tests extend coverage for the scenarios required by
 * GCOS-MVP05-S1-B-SECURITY-REMEDIATION-001 §4. They validate APPLICATION-layer
 * orchestration only — NOT PostgreSQL concurrency, RLS or DB-function behavior.
 */

/** Handler that throws a pg-like error on a matched SQL fragment. */
function throwingHandler(
  sqlMatch: RegExp,
  error: Record<string, unknown>,
  base = defaultHandler(null, false),
) {
  return (call: QueryCall, _idx: number) => {
    if (sqlMatch.test(call.sql)) throw error;
    return base(call);
  };
}

describe('A1 create — idempotency conflict / rollback / currency fail-closed', () => {
  const DTO2: CreateQuoteDto = {
    productId: PRODUCT.id,
    idempotencyKey: 'key-diff-content',
  };

  it('same key + different request content -> 409 (QUOTE_IDEMPOTENCY_CONFLICT)', async () => {
    // Existing row has a request_hash that does NOT match our product/region.
    const existing = quoteRow({ request_hash: 'f'.repeat(64) });
    const { pool } = makeFakePool(defaultHandler(existing, true));
    const service = new QuoteService(pool, ALLOW_GATE);
    await expect(service.createQuote(DTO2, AUTH, 'req-409')).rejects.toMatchObject({ status: 409 });
  });

  it('Access creation failure rolls back the whole transaction (no orphan Quote)', async () => {
    const { pool, calls } = makeFakePool(
      throwingHandler(/gcos_quote_access_create/, {
        code: 'XX000',
        message: 'access create exploded',
      }),
    );
    const service = new QuoteService(pool, ALLOW_GATE);
    await expect(service.createQuote(DTO2, AUTH, 'req-rb')).rejects.toMatchObject({ status: 500 });
    // withTenant issues ROLLBACK on any thrown error; no COMMIT may follow the INSERT.
    const sqls = calls.map((c) => c.sql);
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
    expect(sqls.some((s) => /INSERT INTO quote/.test(s))).toBe(true);
  });

  it('approved_currency not listed -> fail-closed, no quote INSERT', async () => {
    const handler = ({ sql }: QueryCall) => {
      if (/FROM product\b/.test(sql)) return { rows: [PRODUCT] };
      if (/FROM approved_currency/.test(sql)) return { rows: [{ code: 'JPY' }] }; // USD not approved
      return { rows: [] };
    };
    const { pool, calls } = makeFakePool(handler);
    const service = new QuoteService(pool, ALLOW_GATE);
    await expect(service.createQuote(DTO2, AUTH, 'req-cur')).rejects.toBeDefined();
    expect(calls.some((c) => /INSERT INTO quote/.test(c.sql))).toBe(false);
    expect(calls.map((c) => c.sql)).toContain('ROLLBACK');
  });

  it('first create and replay carry distinct credentialDelivered semantics', async () => {
    // First: token present + credentialDelivered true.
    const { pool: p1 } = makeFakePool(defaultHandler(null, false));
    const first = await new QuoteService(p1, ALLOW_GATE).createQuote(CREATE_DTO, AUTH, 'a');
    expect(first.credentialDelivered).toBe(true);
    // Replay: no token + false.
    const existing = quoteRow({ request_hash: requestHashOf(PRODUCT.id) });
    const { pool: p2 } = makeFakePool(defaultHandler(existing, true));
    const replay = await new QuoteService(p2, ALLOW_GATE).createQuote(CREATE_DTO, AUTH, 'b');
    expect(replay.credentialDelivered).toBe(false);
    expect(replay).not.toHaveProperty('accessToken');
  });
});

describe('A2 consume — amount 422 / conflict 409', () => {
  const DTO = (): ConsumeQuoteDto => ({
    buyerEmail: 'buyer@example.com',
    requestId: 'order-req-1',
    accessToken: 'plaintext-access-token-value',
  });

  it('persisted product_amount_minor != product_amount_snapshot -> 422', async () => {
    // Tampered snapshot: principal 1000 != snapshot 999.
    const q = quoteRow({ product_amount_minor: '1000', product_amount_snapshot: '999' });
    const { pool, calls } = makeFakePool(consumeHandler(q));
    const service = new QuoteService(pool, ALLOW_GATE);
    await expect(service.consumeQuote(QID, DTO(), AUTH, 'req-422')).rejects.toMatchObject({
      status: 422,
    });
    expect(calls.some((c) => /gcos_quote_order_finalize/.test(c.sql))).toBe(false);
  });

  it('consumed replay with a DIFFERENT requestId still reaches the facade (trace-only)', async () => {
    // §5.2: requestId is trace-only. A consumed Quote must NOT be rejected by
    // the app layer for a differing requestId; it goes to the facade, which
    // returns the first order. We simulate the facade's consumed branch.
    const firstOrder = '01J00000000000000000000020';
    const q = quoteRow({
      status: 'consumed',
      consumed_order_id: firstOrder,
      request_hash: requestHashOf(PRODUCT.id), // content hash from real create path
    });
    const handler = (call: QueryCall) => {
      if (/FROM quote WHERE/.test(call.sql)) return { rows: [q] };
      if (/gcos_quote_order_finalize/.test(call.sql)) {
        // Facade consumed branch: $10 === q.request_hash => return first order.
        const p10 = call.params[9];
        if (p10 !== q.request_hash) throw { code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' };
        return {
          rows: [
            {
              new_status: 'consumed',
              consumed_order_id_out: firstOrder,
              request_hash_out: q.request_hash,
            },
          ],
        };
      }
      return { rows: [] };
    };
    const { pool, calls } = makeFakePool(handler);
    const service = new QuoteService(pool, ALLOW_GATE);
    const result = await service.consumeQuote(
      QID,
      {
        buyerEmail: 'buyer@example.com',
        requestId: 'TOTALLY-DIFFERENT-TRACE-ID',
        accessToken: 'plaintext-access-token-value',
      },
      AUTH,
      'req-replay',
    );
    expect(result.consumedOrderId).toBe(firstOrder);
    expect(result.newStatus).toBe('consumed');
    // Facade was called (no app-layer short circuit).
    expect(calls.some((c) => /gcos_quote_order_finalize/.test(c.sql))).toBe(true);
    // Only ONE order id ever returned — no second order derived in the service.
    expect(calls.filter((c) => /gcos_quote_order_finalize/.test(c.sql))).toHaveLength(1);
  });
});

describe('A5 revoke — idempotency & no reactivation (application contract)', () => {
  it('0-row revoke is idempotent success', async () => {
    const { pool, calls } = makeFakePool(
      throwingHandler(/^never$/, {}), // no throws; base returns 0 rows for revoke
    );
    const service = new QuoteService(pool, ALLOW_GATE);
    const result = await service.revokeAccess(
      QID,
      { accessToken: 'plaintext-access-token-value' },
      AUTH,
      'req-idem',
    );
    expect(result.revoked).toBe(true);
    expect(calls.some((c) => /gcos_quote_access_revoke/.test(c.sql))).toBe(true);
  });

  it('revoke then same-content create retry never calls access-create (no reactivation)', async () => {
    // After revoke, a same-key create goes through the REPLAY branch (INSERT
    // conflict) which returns existing state and MUST NOT grant a new token or
    // call gcos_quote_access_create — D1/D4 no-reactivation, app-layer contract.
    const existing = quoteRow({ request_hash: requestHashOf(PRODUCT.id) });
    const { pool, calls } = makeFakePool(defaultHandler(existing, true));
    const service = new QuoteService(pool, ALLOW_GATE);
    const result = await service.createQuote(CREATE_DTO, AUTH, 'req-noreact');
    expect(result.credentialDelivered).toBe(false);
    expect(calls.some((c) => /gcos_quote_access_create/.test(c.sql))).toBe(false);
  });
});

/* ==================== F2-CORRECTION §5.2 replay semantics ====================
 * GCOS-MVP05-S1B-QUOTE-REPLAY-CORRECTION-001
 *
 * IMPORTANT TEST CLASSIFICATION:
 *   These are STATEFUL FAKE-POOL tests. They exercise the REAL QuoteService
 *   production code path (createQuote -> consumeQuote) with an in-memory fake
 *   that SIMULATES gcos_quote_order_finalize's documented semantics. They are
 *   NOT actual PostgreSQL integration tests: no SQL is executed, no security
 *   definer function runs, and no RLS/FOR UPDATE/concurrency is proven.
 *   DB runtime verification remains UNAUTHORIZED / NOT RUN.
 *
 * The critical property under test: request_hash used at consume time is the
 * one WRITTEN BY THE REAL CREATE PATH (content hash), never hashToken(requestId).
 */

interface FakeQuote {
  id: string;
  status: string;
  request_hash: string;
  expires_at: Date;
  consumed_order_id: string | null;
  product_amount_minor: string;
  product_amount_snapshot: string;
}
interface FakeAccess {
  token_hash: string;
  quote_id: string;
  tenant_id: string;
  credential_expires_at: Date;
  revoked_at: Date | null;
}

/** Stateful in-memory simulation of the S1 quote/access tables + finalize facade. */
function makeStatefulFake() {
  const quotes = new Map<string, FakeQuote>();
  const accesses = new Map<string, FakeAccess>(); // key = token_hash
  const idempotencyIndex = new Map<string, string>(); // tenant|key -> quoteId
  const orders: string[] = []; // every order INSERT simulated by the facade

  const quoteToRow = (q: FakeQuote) => ({
    ...quoteRow(),
    id: q.id,
    status: q.status,
    request_hash: q.request_hash,
    expires_at: q.expires_at,
    consumed_order_id: q.consumed_order_id,
    product_amount_minor: q.product_amount_minor,
    product_amount_snapshot: q.product_amount_snapshot,
  });

  const handler = (call: QueryCall): { rows: unknown[]; rowCount?: number } => {
    const { sql, params } = call;
    if (/FROM product\b/.test(sql)) return { rows: [PRODUCT] };
    if (/FROM approved_currency/.test(sql)) return { rows: [{ code: 'USD' }] };

    if (/INSERT INTO quote/.test(sql)) {
      const p = params as string[];
      const id = p[0],
        tenant = p[1],
        idem = p[2],
        contentHash = p[3];
      const idx = `${tenant}|${idem}`;
      if (idempotencyIndex.has(idx)) return { rows: [], rowCount: 0 }; // conflict -> replay
      idempotencyIndex.set(idx, id);
      quotes.set(id, {
        id,
        status: 'active',
        request_hash: contentHash,
        expires_at: new Date(p[14]),
        consumed_order_id: null,
        // INSERT VALUES: p4=[3] request_hash, p5=[4] is BOTH product_amount_minor
        // and product_amount_snapshot (.sql uses $5 for both columns).
        product_amount_minor: p[4],
        product_amount_snapshot: p[4],
      });
      return { rows: [], rowCount: 1 };
    }
    if (/FROM quote WHERE/.test(sql)) {
      const p = params as string[];
      // Distinguish create-replay (WHERE tenant_id=$1 AND idempotency_key=$2)
      // from consume read (WHERE id=$1 AND tenant_id=$2). Both SELECT lists
      // contain the idempotency_key COLUMN, so match the WHERE predicate.
      if (/idempotency_key\s*=\s*\$2/.test(sql)) {
        const qid = idempotencyIndex.get(`${p[0]}|${p[1]}`);
        const q = qid ? quotes.get(qid) : undefined;
        return { rows: q ? [quoteToRow(q)] : [], rowCount: q ? 1 : 0 };
      }
      const q = quotes.get(p[0]);
      return { rows: q ? [quoteToRow(q)] : [], rowCount: q ? 1 : 0 };
    }
    if (/gcos_quote_access_create/.test(sql)) {
      const p = params as string[];
      accesses.set(p[0], {
        token_hash: p[0],
        quote_id: p[1],
        tenant_id: p[2],
        credential_expires_at: new Date(p[3]),
        revoked_at: null,
      });
      return { rows: [{}] };
    }
    if (/gcos_quote_access_revoke/.test(sql)) {
      const p = params as string[];
      const a = accesses.get(p[0]);
      if (a && a.quote_id === p[1] && a.tenant_id === p[2] && a.revoked_at === null) {
        a.revoked_at = new Date();
      }
      return { rows: [], rowCount: 0 }; // idempotent 0-row success either way
    }
    if (/gcos_quote_order_finalize/.test(sql)) {
      // Simulate SECURITY DEFINER facade: $9=token_hash, $10=request_hash.
      const p = params as string[];
      const qid = p[0],
        tenant = p[1],
        orderId = p[2],
        tokenHash = p[8]!,
        reqHash = p[9]!;
      // access lookup with CONSUME intent: token must exist, match quote/tenant,
      // not revoked, not past credential expiry.
      const a = accesses.get(tokenHash);
      const q = quotes.get(qid);
      if (
        !a ||
        a.quote_id !== qid ||
        a.tenant_id !== tenant ||
        a.revoked_at !== null ||
        !q ||
        new Date().getTime() > a.credential_expires_at.getTime()
      ) {
        throw { code: 'P0002', message: 'QUOTE_ACCESS_NOT_FOUND' };
      }
      if (q.status === 'consumed') {
        if (q.request_hash !== reqHash)
          throw { code: '22023', message: 'QUOTE_IDEMPOTENCY_CONFLICT' };
        return {
          rows: [
            {
              new_status: 'consumed',
              consumed_order_id_out: q.consumed_order_id,
              request_hash_out: q.request_hash,
            },
          ],
        };
      }
      if (q.status === 'expired' || q.status === 'cancelled') {
        throw { code: 'P0002', message: 'QUOTE_TERMINAL' };
      }
      // first consume: create exactly one order
      orders.push(orderId);
      q.status = 'consumed';
      q.consumed_order_id = orderId;
      return {
        rows: [
          {
            new_status: 'consumed',
            consumed_order_id_out: orderId,
            request_hash_out: q.request_hash,
          },
        ],
      };
    }
    return { rows: [] };
  };

  const { pool: fakePool, calls: recordedCalls } = makeFakePool(handler);
  // makeFakePool stores its own calls array; expose the same one the handler sees
  return { pool: fakePool, calls: recordedCalls, quotes, accesses, orders };
}

describe('F2-CORRECTION §5.2 — real create→consume→replay production path (FAKE POOL)', () => {
  const CONSUME_DTO = (requestId: string, accessToken: string): ConsumeQuoteDto => ({
    buyerEmail: 'buyer@example.com',
    requestId,
    accessToken,
  });

  /**
   * Narrow the discriminated create result to the first-delivery branch using
   * its `credentialDelivered` literal, instead of an `as any` cast. A replay
   * here is a test setup failure, so it fails explicitly rather than silently.
   */
  async function firstCreated(service: QuoteService, requestId: string): Promise<CreatedQuoteView> {
    const created = await service.createQuote(CREATE_DTO, AUTH, requestId);
    if (!created.credentialDelivered) {
      throw new Error(`expected first create to deliver credential: ${requestId}`);
    }
    return created;
  }

  it('T1 first create writes the CONTENT hash (computeRequestHash), not a token/id hash', async () => {
    const { pool, calls } = makeStatefulFake();
    const created = await new QuoteService(pool, ALLOW_GATE).createQuote(CREATE_DTO, AUTH, 't1');
    expect(created.credentialDelivered).toBe(true);
    const insert = calls.find((c) => /INSERT INTO quote/.test(c.sql))!;
    // $4 (index 3) is request_hash; must be the content hash of (productId, regionCode).
    expect(insert.params[3]).toBe(requestHashOf(PRODUCT.id));
    expect(insert.params[3]).not.toBe(hashTokenForTest('req-1'));
  });

  it('T2 first consume: $9=accessToken hash, $10=DB q.request_hash (content hash)', async () => {
    const db = makeStatefulFake();
    const created = await firstCreated(new QuoteService(db.pool, ALLOW_GATE), 't2');
    await new QuoteService(db.pool, ALLOW_GATE).consumeQuote(
      created.quoteId,
      CONSUME_DTO('trace-A', created.accessToken),
      AUTH,
      't2c',
    );
    const finalize = db.calls.find((c) => /gcos_quote_order_finalize/.test(c.sql))!;
    expect(finalize.params[8]).toBe(hashTokenForTest(created.accessToken));
    expect(finalize.params[9]).toBe(requestHashOf(PRODUCT.id));
    expect(finalize.params[9]).not.toBe(hashTokenForTest('trace-A'));
  });

  it('T3 same Quote + same valid Token + DIFFERENT requestId → first order, HTTP-style 200 result', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't3');
    const first = await svc.consumeQuote(
      created.quoteId,
      CONSUME_DTO('req-ONE', created.accessToken),
      AUTH,
      't3a',
    );
    const replay = await svc.consumeQuote(
      created.quoteId,
      CONSUME_DTO('req-TWO-DIFFERENT', created.accessToken),
      AUTH,
      't3b',
    );
    expect(replay.consumedOrderId).toBe(first.consumedOrderId);
    expect(replay.newStatus).toBe('consumed');
  });

  it('T4 consumed replay MUST call the facade (no app-layer short circuit)', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't4');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't4a');
    const before = db.calls.filter((c) => /gcos_quote_order_finalize/.test(c.sql)).length;
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', created.accessToken), AUTH, 't4b');
    const after = db.calls.filter((c) => /gcos_quote_order_finalize/.test(c.sql)).length;
    expect(after).toBe(before + 1); // second consume reached the facade
  });

  it('T5 one Quote produces exactly ONE order even after N replays', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't5');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't5a');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', created.accessToken), AUTH, 't5b');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r3', created.accessToken), AUTH, 't5c');
    expect(db.orders).toHaveLength(1);
  });

  it('T6 INVALID token cannot obtain the first order', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't6');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't6a');
    await expect(
      svc.consumeQuote(
        created.quoteId,
        CONSUME_DTO('r2', 'not-a-real-token-aaaaaaaaaaaaaa'),
        AUTH,
        't6b',
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('T7 REVOKED token cannot obtain the first order', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't7');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't7a');
    await svc.revokeAccess(created.quoteId, { accessToken: created.accessToken }, AUTH, 't7revoke');
    await expect(
      svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', created.accessToken), AUTH, 't7b'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('T8 credential EXPIRY is enforced by the facade (app layer does not short-circuit)', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't8');
    await svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't8a');
    // Force the stored credential past expiry in the fake DB.
    const access = [...db.accesses.values()].find((a) => a.quote_id === created.quoteId)!;
    access.credential_expires_at = new Date(Date.now() - 1000);
    await expect(
      svc.consumeQuote(created.quoteId, CONSUME_DTO('r2', created.accessToken), AUTH, 't8b'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('T9 create idempotency: same key + same content stays replay (credentialDelivered:false)', async () => {
    const svc = new QuoteService(makeStatefulFake().pool, ALLOW_GATE);
    const first = await firstCreated(svc, 't9a');
    const replay = await svc.createQuote(CREATE_DTO, AUTH, 't9b');
    expect(first.credentialDelivered).toBe(true);
    expect(replay.credentialDelivered).toBe(false);
    expect(replay.quoteId).toBe(first.quoteId);
  });

  it('T10 create idempotency: same key + DIFFERENT content still 409', async () => {
    // Existing content hash differs from what CREATE_DTO would produce.
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    await svc.createQuote(CREATE_DTO, AUTH, 't10a');
    const qid = [...db.quotes.keys()][0]!;
    const q = db.quotes.get(qid)!;
    q.request_hash = 'f'.repeat(64); // tampered content -> conflict on same-key replay
    await expect(svc.createQuote(CREATE_DTO, AUTH, 't10b')).rejects.toMatchObject({ status: 409 });
  });

  it('T11 ACTIVE quote past Quote TTL still rejected in app layer (existing rule kept)', async () => {
    const db = makeStatefulFake();
    const svc = new QuoteService(db.pool, ALLOW_GATE);
    const created = await firstCreated(svc, 't11');
    const q = db.quotes.get(created.quoteId)!;
    q.expires_at = new Date(Date.now() - 1000); // Quote TTL expired, still active
    await expect(
      svc.consumeQuote(created.quoteId, CONSUME_DTO('r1', created.accessToken), AUTH, 't11c'),
    ).rejects.toBeDefined(); // QUOTE_EXPIRED -> mapped error
    expect(db.orders).toHaveLength(0);
  });
});
