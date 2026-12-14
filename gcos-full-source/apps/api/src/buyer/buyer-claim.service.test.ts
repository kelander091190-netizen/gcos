import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { requireRateLimitKeySecret } from '../common/rate-limit/rate-limit-rule';
import { BUYER_CLAIM_CODE_TTL_MS, BUYER_CLAIM_TOKEN_TTL_MS } from './buyer.constants';
import {
  BuyerClaimNotifier,
  BuyerClaimService,
  BuyerClaimNotification,
} from './buyer-claim.service';
import { makeBuyerFakePool } from './buyer-test-utils';
import { BuyerSessionService } from './buyer-session.service';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';

const BUYER_REF = 'guest_01J00000000000000000000001';
const ORDER_NO = 'order-1';
const CODE = '123456';
const APP_USER = '01J00000000000000000000009';
const TOKEN_HASH = digest('claim-token:claim-1');
const EMAIL_DIGEST = '6a6c26195c3682faa816966af789717c3bfa834eee6c599d667d2b3429c27cfd';

class CaptureNotifier implements BuyerClaimNotifier {
  readonly messages: BuyerClaimNotification[] = [];
  async send(input: BuyerClaimNotification): Promise<void> {
    this.messages.push(input);
  }
}

class FailingNotifier implements BuyerClaimNotifier {
  async send(): Promise<void> {
    throw new Error('provider unavailable');
  }
}

function digest(value: string): string {
  return createHmac('sha256', requireRateLimitKeySecret()).update(value).digest('hex');
}

function codeHash(tokenHash: string, code = CODE): string {
  return digest(`claim-code:${tokenHash}:${code}`);
}

function claimRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'claim-1',
    token_hash: TOKEN_HASH,
    code_hash: codeHash(TOKEN_HASH),
    attempt_count: 0,
    expires_at: new Date(Date.now() + BUYER_CLAIM_TOKEN_TTL_MS),
    code_expires_at: new Date(Date.now() + BUYER_CLAIM_CODE_TTL_MS),
    used_at: null,
    revoked_at: null,
    ...overrides,
  };
}

function linkRow(appUserId = APP_USER) {
  return {
    app_user_id: appUserId,
    verified_at: new Date('2026-12-01T00:00:00Z'),
  };
}

function anchorResult() {
  return {
    rows: [
      {
        anchor_id: 'anchor-1',
        order_id: '01J00000000000000000000002',
        tenant_id: '01J00000000000000000000003',
        email_digest: EMAIL_DIGEST,
        anchor_state: 'ACTIVE',
      },
    ],
    rowCount: 1,
  };
}

function serviceWith(
  handler: (call: { sql: string; params: unknown[]; client: boolean }) => {
    rows: unknown[];
    rowCount?: number;
  },
  notifier: BuyerClaimNotifier = new CaptureNotifier(),
) {
  const fake = makeBuyerFakePool(handler);
  const sessions = new BuyerSessionService(fake.pool);
  const anchors = new GuestOrderTrustAnchorService(fake.pool);
  return {
    service: new BuyerClaimService(fake.pool, sessions, notifier, anchors),
    fake,
    notifier,
  };
}

const okRate = { rows: [{ count: 1 }], rowCount: 1 };
const okWrite = { rows: [], rowCount: 1 };

function requestHandler(
  existing: Record<string, unknown> | null = null,
  insert: () => { rows: unknown[]; rowCount?: number } = () => okWrite,
) {
  return (call: { sql: string; params: unknown[]; client: boolean }) => {
    if (call.sql.includes('pg_advisory_xact_lock')) return okWrite;
    if (call.sql.includes('gcos_guest_order_trust_anchor_lookup')) {
      return {
        rows: [
          {
            anchor_id: 'anchor-1',
            order_id: '01J00000000000000000000002',
            tenant_id: '01J00000000000000000000003',
            email_digest: EMAIL_DIGEST,
            anchor_state: 'ACTIVE',
          },
        ],
        rowCount: 1,
      };
    }
    if (call.sql.includes('INSERT INTO buyer_claim_rate')) return okRate;
    if (call.sql.includes('SELECT id, expires_at, code_expires_at')) {
      return existing ? { rows: [existing], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (call.sql.includes('INSERT INTO claim_token')) return insert();
    if (call.sql.includes('INSERT INTO buyer_audit_log')) return okWrite;
    return { rows: [], rowCount: 0 };
  };
}

function confirmHandler(
  row: Record<string, unknown> = claimRow(),
  link: Record<string, unknown> | null = null,
) {
  return (call: { sql: string; params: unknown[]; client: boolean }) => {
    if (call.sql.includes('pg_advisory_xact_lock')) return okWrite;
    if (call.sql.includes('gcos_guest_order_trust_anchor_lookup')) {
      return {
        rows: [
          {
            anchor_id: 'anchor-1',
            order_id: '01J00000000000000000000002',
            tenant_id: '01J00000000000000000000003',
            email_digest: EMAIL_DIGEST,
            anchor_state: 'ACTIVE',
          },
        ],
        rowCount: 1,
      };
    }
    if (call.sql.includes('INSERT INTO buyer_claim_rate')) return okRate;
    if (call.sql.includes('SELECT app_user_id, verified_at FROM buyer_identity_link')) {
      return link ? { rows: [link], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (call.sql.includes('FROM claim_token')) return { rows: [row], rowCount: 1 };
    if (call.sql.includes('INSERT INTO buyer_identity_link')) return okWrite;
    if (call.sql.includes('UPDATE buyer_session')) return okWrite;
    if (call.sql.includes('INSERT INTO buyer_audit_log')) return okWrite;
    if (call.sql.includes('UPDATE claim_token')) return okWrite;
    return { rows: [], rowCount: 1 };
  };
}

describe('BuyerClaimService repair', () => {
  it('uses a request-bound token digest and stores only digests', async () => {
    const notifier = new CaptureNotifier();
    const { service, fake } = serviceWith(requestHandler(), notifier);
    const result = await service.requestClaim({
      buyerRef: BUYER_REF,
      orderNo: ORDER_NO,
      email: 'buyer@example.com',
      ip: '203.0.113.9',
    });
    const insert = fake.calls.find((call) => call.sql.includes('INSERT INTO claim_token'))!;
    const params = insert.params as unknown[];
    const tokenHash = params[1] as string;
    const code = notifier.messages[0].code;
    expect(tokenHash).not.toBe(digest(`claim:${BUYER_REF}:${ORDER_NO}`));
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(params[2]).toBe(codeHash(tokenHash, code));
    expect(result).not.toHaveProperty('code');
    expect(JSON.stringify(params)).not.toContain(code);
    expect(fake.calls.some((call) => call.sql.includes('pg_advisory_xact_lock'))).toBe(true);
    expect(fake.commits).toHaveLength(1);
  });

  it('IR-S1-001: refuses a claim without an ACTIVE trust anchor and sends no code', async () => {
    const notifier = new CaptureNotifier();
    const base = requestHandler();
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('gcos_guest_order_trust_anchor_lookup')) {
        return { rows: [], rowCount: 0 };
      }
      return base(call);
    }, notifier);
    await expect(
      service.requestClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        email: 'buyer@example.com',
        ip: '203.0.113.9',
      }),
    ).rejects.toThrow('Claim cannot be completed');
    expect(notifier.messages).toHaveLength(0);
    expect(fake.calls.some((call) => call.sql.includes('INSERT INTO claim_token'))).toBe(false);
    expect(fake.rollbacks).toHaveLength(1);
  });

  it('replays an active request without issuing a second code', async () => {
    const existing = {
      id: 'claim-existing',
      expires_at: new Date(Date.now() + BUYER_CLAIM_TOKEN_TTL_MS),
      code_expires_at: new Date(Date.now() + BUYER_CLAIM_CODE_TTL_MS),
      used_at: null,
      revoked_at: null,
      attempt_count: 1,
    };
    const notifier = new CaptureNotifier();
    const { service, fake } = serviceWith(requestHandler(existing), notifier);
    const result = await service.requestClaim({
      buyerRef: BUYER_REF,
      orderNo: ORDER_NO,
      email: 'buyer@example.com',
      ip: '203.0.113.9',
    });
    expect(result.requestId).toBe('claim-existing');
    expect(notifier.messages).toHaveLength(0);
    expect(fake.calls.some((call) => call.sql.includes('INSERT INTO claim_token'))).toBe(false);
    expect(
      fake.calls.some(
        (call) =>
          call.sql.includes('BUYER_CLAIM_REQUEST_REPLAY') ||
          (call.params as unknown[]).includes('BUYER_CLAIM_REQUEST_REPLAY'),
      ),
    ).toBe(true);
  });

  it('fails closed when the order/IP bucket is exhausted', async () => {
    const notifier = new CaptureNotifier();
    const { service } = serviceWith((call) => {
      if (call.sql.includes('gcos_guest_order_trust_anchor_lookup')) return anchorResult();
      return { rows: [], rowCount: 0 };
    }, notifier);
    await expect(
      service.requestClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        email: 'buyer@example.com',
        ip: '203.0.113.9',
      }),
    ).rejects.toMatchObject({ code: 'BUYER_CLAIM_RATE_LIMITED' });
    expect(notifier.messages).toHaveLength(0);
  });

  it('revokes the claim token when code delivery is unavailable', async () => {
    const { service, fake } = serviceWith(requestHandler(), new FailingNotifier());
    await expect(
      service.requestClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        email: 'buyer@example.com',
        ip: '203.0.113.9',
      }),
    ).rejects.toMatchObject({ code: 'BUYER_CLAIM_DELIVERY_UNAVAILABLE' });
    expect(fake.calls.some((call) => call.sql.includes('revoked_at = now()'))).toBe(true);
  });

  it('confirms a valid claim atomically without ON CONFLICT DO NOTHING', async () => {
    const { service, fake } = serviceWith(confirmHandler());
    const result = await service.confirmClaim({
      buyerRef: BUYER_REF,
      orderNo: ORDER_NO,
      code: CODE,
      appUserId: APP_USER,
      ip: '203.0.113.9',
    });
    expect(result).toMatchObject({ buyerRef: BUYER_REF, appUserId: APP_USER });
    const link = fake.calls.find((call) => call.sql.includes('INSERT INTO buyer_identity_link'))!;
    expect(link.sql).not.toContain('ON CONFLICT');
    expect((link.params as unknown[])[1]).toBe(APP_USER);
    expect(fake.calls.filter((call) => call.sql.includes('pg_advisory_xact_lock'))).toHaveLength(2);
    expect(fake.commits).toHaveLength(1);
    expect(fake.rollbacks).toHaveLength(0);
    expect(fake.released).toBe(1);
  });

  it('rolls back the whole transaction on a wrong code', async () => {
    const { service, fake } = serviceWith(confirmHandler());
    await expect(
      service.confirmClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        code: '000000',
        appUserId: APP_USER,
        ip: '203.0.113.9',
      }),
    ).rejects.toMatchObject({ code: 'BUYER_CLAIM_INVALID' });
    expect(fake.calls.some((call) => call.sql.includes('attempt_count = attempt_count + 1'))).toBe(
      true,
    );
    expect(fake.calls.some((call) => call.sql.includes('INSERT INTO buyer_identity_link'))).toBe(
      false,
    );
    expect(fake.rollbacks).toHaveLength(1);
  });

  it('rejects expired codes and used tokens with generic errors', async () => {
    for (const row of [
      claimRow({ code_expires_at: new Date(Date.now() - 1) }),
      claimRow({ used_at: new Date() }),
    ]) {
      const { service } = serviceWith(confirmHandler(row));
      await expect(
        service.confirmClaim({
          buyerRef: BUYER_REF,
          orderNo: ORDER_NO,
          code: CODE,
          appUserId: APP_USER,
          ip: '203.0.113.9',
        }),
      ).rejects.toMatchObject({
        code: row.used_at ? 'BUYER_CLAIM_INVALID' : 'BUYER_CLAIM_EXPIRED',
      });
    }
  });

  it('returns an idempotent success only for a used token already bound to the same account', async () => {
    const { service, fake } = serviceWith(
      confirmHandler(claimRow({ used_at: new Date() }), linkRow()),
    );
    const result = await service.confirmClaim({
      buyerRef: BUYER_REF,
      orderNo: ORDER_NO,
      code: CODE,
      appUserId: APP_USER,
      ip: '203.0.113.9',
    });
    expect(result.verifiedAt.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(fake.calls.some((call) => call.sql.includes('INSERT INTO buyer_identity_link'))).toBe(
      false,
    );
    expect(fake.commits).toHaveLength(1);
  });

  it('blocks rebinding and exhausted attempts without leaking a generic 500', async () => {
    const exhausted = serviceWith(confirmHandler(claimRow({ attempt_count: 5 })));
    await expect(
      exhausted.service.confirmClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        code: CODE,
        appUserId: APP_USER,
        ip: '203.0.113.9',
      }),
    ).rejects.toMatchObject({ code: 'BUYER_CLAIM_INVALID' });

    const bound = serviceWith(confirmHandler(claimRow(), linkRow('another-user')));
    await expect(
      bound.service.confirmClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        code: CODE,
        appUserId: APP_USER,
        ip: '203.0.113.9',
      }),
    ).rejects.toMatchObject({ code: 'BUYER_SESSION_INVALID' });
  });

  it('simulates the serialized winner/loser of two accounts racing for one buyer_ref (Fake Pool; not real DB concurrency)', async () => {
    let bound: Record<string, unknown> | null = null;
    let used = false;
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('pg_advisory_xact_lock')) return okWrite;
      if (call.sql.includes('gcos_guest_order_trust_anchor_lookup')) return anchorResult();
      if (call.sql.includes('INSERT INTO buyer_claim_rate')) return okRate;
      if (call.sql.includes('SELECT app_user_id, verified_at FROM buyer_identity_link')) {
        return bound ? { rows: [bound], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (call.sql.includes('FROM claim_token')) {
        return { rows: [claimRow({ used_at: used ? new Date() : null })], rowCount: 1 };
      }
      if (call.sql.includes('INSERT INTO buyer_identity_link')) {
        bound = linkRow(APP_USER);
        return okWrite;
      }
      if (call.sql.includes('UPDATE claim_token')) {
        used = true;
        return okWrite;
      }
      if (
        call.sql.includes('INSERT INTO buyer_audit_log') ||
        call.sql.includes('UPDATE buyer_session')
      ) {
        return okWrite;
      }
      return { rows: [], rowCount: 1 };
    });

    const confirm = (appUserId: string) =>
      service.confirmClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        code: CODE,
        appUserId,
        ip: '203.0.113.9',
      });
    const first = await confirm(APP_USER);
    await expect(confirm('another-user')).rejects.toMatchObject({ code: 'BUYER_SESSION_INVALID' });
    expect(first.appUserId).toBe(APP_USER);
    expect(
      fake.calls.filter((call) => call.sql.includes('pg_advisory_xact_lock')).length,
    ).toBeGreaterThanOrEqual(4);
  });

  it('maps a UNIQUE violation to a domain conflict, not HTTP 500', async () => {
    const unique = Object.assign(new Error('duplicate key'), { code: '23505' });
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('pg_advisory_xact_lock')) return okWrite;
      if (call.sql.includes('gcos_guest_order_trust_anchor_lookup')) return anchorResult();
      if (call.sql.includes('INSERT INTO buyer_claim_rate')) return okRate;
      if (call.sql.includes('SELECT app_user_id, verified_at')) return { rows: [], rowCount: 0 };
      if (call.sql.includes('FROM claim_token')) return { rows: [claimRow()], rowCount: 1 };
      if (call.sql.includes('INSERT INTO buyer_identity_link')) throw unique;
      return okWrite;
    });
    await expect(
      service.confirmClaim({
        buyerRef: BUYER_REF,
        orderNo: ORDER_NO,
        code: CODE,
        appUserId: APP_USER,
        ip: '203.0.113.9',
      }),
    ).rejects.toMatchObject({ code: 'BUYER_SESSION_INVALID' });
    expect(fake.rollbacks).toHaveLength(1);
  });
});
