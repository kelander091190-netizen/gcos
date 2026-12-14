/**
 * PAY-SM 纯逻辑测试矩阵 — GCOS-PAY-SM-IMPLEMENTATION-001 §四（25 项）
 *
 * 边界：纯逻辑、零 IO / DB / 网络 / 时钟；不连库、不启动 Docker、不执行真实 Provider。
 * 不得把本测试描述为数据库级并发幂等验证。
 */

import { describe, expect, it } from 'vitest';
import type { PaymentState } from './payment';
import {
  canonicalEventKey,
  reducePayment,
  stateChanged,
  stateOf,
  type PaymentEvent,
  type PaymentEventType,
  type PaymentEvidence,
  type PaymentReducerState,
  type PaymentTransitionResult,
} from './payment-state-machine';

const TENANT = '01J_TENANT_0000000000000000000';
const INTENT = '01J_INTENT_000000000000000000';
const EVT = 'mock_evt_0001';

const expected: PaymentEvidence = {
  amount_minor: 1999,
  currency: 'CNY',
  transaction_currency: 'CNY',
  order_reference: 'ORD-2026-0001',
  provider_reference: 'mock_pi_0001',
  tenant_id: TENANT,
  is_authoritative: true,
};

function state(
  s: PaymentState,
  ids: string[] = [],
  digests: Record<string, string> = {},
): PaymentReducerState {
  return { state: s, seenEventIds: new Set(ids), seenEventDigests: digests };
}

function event(overrides: Partial<PaymentEvent> = {}): PaymentEvent {
  return {
    type: 'PROVIDER_SUCCEEDED',
    external_event_id: EVT,
    payment_intent_id: INTENT,
    tenant_id: TENANT,
    from: 'processing',
    evidence: { ...expected },
    ...overrides,
  };
}

function allResults(): PaymentTransitionResult[] {
  const applied = reducePayment(state('processing'), event(), expected);
  return [
    applied, // APPLIED
    reducePayment(state('processing'), event({ type: 'PROVIDER_FAILED' }), expected),
    reducePayment(
      state('processing'),
      event({ evidence: { ...expected, amount_minor: 1 } }),
      expected,
    ), // EVIDENCE_MISMATCH_QUARANTINE
    reducePayment(applied.state, event(), expected), // DUPLICATE_NOOP
    reducePayment(applied.state, event({ evidence: { ...expected, amount_minor: 2 } }), expected), // EVENT_ID_CONFLICT
  ];
}

describe('PAY-SM reducePayment — 任务书 §四 25 项', () => {
  it('T01 Intent 创建转换', () => {
    const r = reducePayment(
      state('requires_payment'),
      event({ type: 'INTENT_CREATED', evidence: undefined }),
      expected,
    );
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('processing');
    expect(r.fulfillment_signal).toBe('NONE');
  });

  it('T02 Provider 成功且证据全部一致 → CANDIDATE', () => {
    const r = reducePayment(state('processing'), event(), expected);
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('succeeded');
    expect(r.fulfillment_signal).toBe('CANDIDATE');
  });

  it('T03 金额不一致隔离', () => {
    const r = reducePayment(
      state('processing'),
      event({ evidence: { ...expected, amount_minor: 2000 } }),
      expected,
    );
    expect(r.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    expect(stateOf(r)).toBe('unknown_review');
    expect(r.fulfillment_signal).toBe('NONE');
    if (r.kind === 'EVIDENCE_MISMATCH_QUARANTINE') {
      expect(r.mismatches).toContain('AMOUNT_MINOR');
    }
  });

  it('T04 币种与结算币种不一致隔离', () => {
    const r1 = reducePayment(
      state('processing'),
      event({ evidence: { ...expected, currency: 'USD' } }),
      expected,
    );
    expect(r1.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    if (r1.kind === 'EVIDENCE_MISMATCH_QUARANTINE') {
      expect(r1.mismatches).toContain('CURRENCY');
    }
    const r2 = reducePayment(
      state('processing'),
      event({ evidence: { ...expected, transaction_currency: 'USD' } }),
      expected,
    );
    expect(r2.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    if (r2.kind === 'EVIDENCE_MISMATCH_QUARANTINE') {
      expect(r2.mismatches).toContain('TRANSACTION_CURRENCY');
    }
  });

  it('T05 订单引用、Provider Reference、租户不一致隔离', () => {
    const cases: ReadonlyArray<{ evidence: PaymentEvidence; field: string }> = [
      { evidence: { ...expected, order_reference: 'OTHER' }, field: 'ORDER_REFERENCE' },
      { evidence: { ...expected, provider_reference: 'OTHER' }, field: 'PROVIDER_REFERENCE' },
      { evidence: { ...expected, tenant_id: 'OTHER' }, field: 'TENANT' },
    ];
    for (const c of cases) {
      const r = reducePayment(state('processing'), event({ evidence: c.evidence }), expected);
      expect(r.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
      if (r.kind === 'EVIDENCE_MISMATCH_QUARANTINE') {
        expect(r.mismatches).toContain(c.field);
      }
    }
  });

  it('T06 关键证据缺失', () => {
    const r = reducePayment(state('processing'), event({ evidence: undefined }), expected);
    expect(r.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    expect(stateOf(r)).toBe('unknown_review');
  });

  it('T07 非权威回跳事件不得产生成功履约信号', () => {
    const ev = event({
      evidence: { ...expected, is_authoritative: false } as unknown as PaymentEvidence,
    });
    const r = reducePayment(state('processing'), ev, expected);
    expect(r.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    expect(r.fulfillment_signal).toBe('NONE');
  });

  it('T08 Provider 失败', () => {
    const r = reducePayment(
      state('processing'),
      event({ type: 'PROVIDER_FAILED', evidence: undefined }),
      expected,
    );
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('failed');
    expect(r.fulfillment_signal).toBe('NONE');
  });

  it('T09 Timeout 进入 unknown_review', () => {
    const r = reducePayment(
      state('processing'),
      event({ type: 'TIMEOUT', evidence: undefined }),
      expected,
    );
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('unknown_review');
    expect(r.fulfillment_signal).toBe('NONE');
  });

  it('T10 Retrieve 权威恢复 succeeded', () => {
    const r = reducePayment(
      state('unknown_review'),
      event({ type: 'RETRIEVE_RESULT', from: 'unknown_review', retrieve_result: 'succeeded' }),
      expected,
    );
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('succeeded');
    expect(r.fulfillment_signal).toBe('CANDIDATE');
  });

  it('T11 Retrieve 权威结果 failed', () => {
    const r = reducePayment(
      state('unknown_review'),
      event({ type: 'RETRIEVE_RESULT', from: 'unknown_review', retrieve_result: 'failed' }),
      expected,
    );
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('failed');
    expect(r.fulfillment_signal).toBe('NONE');
  });

  it('T12 Retrieve 进入 needs_review', () => {
    const r = reducePayment(
      state('unknown_review'),
      event({ type: 'RETRIEVE_RESULT', from: 'unknown_review', retrieve_result: 'needs_review' }),
      expected,
    );
    expect(r.kind).toBe('APPLIED');
    expect(stateOf(r)).toBe('needs_review');
    expect(r.fulfillment_signal).toBe('NONE');
  });

  it('T13 取消及重复投递', () => {
    const ev = event({ type: 'CANCELLED', evidence: undefined });
    const first = reducePayment(state('processing'), ev, expected);
    expect(stateOf(first)).toBe('cancelled');
    const second = reducePayment(first.state, ev, expected);
    expect(second.kind).toBe('DUPLICATE_NOOP');
    expect(stateOf(second)).toBe('cancelled');
  });

  it('T14 同 ID、同内容重复投递', () => {
    const ev = event();
    const first = reducePayment(state('processing'), ev, expected);
    const second = reducePayment(first.state, ev, expected);
    expect(second.kind).toBe('DUPLICATE_NOOP');
    expect(second.fulfillment_signal).toBe('NONE');
    expect(stateOf(second)).toBe('succeeded');
  });

  it('T15 同 ID、不同内容进入 needs_review（DEC-003-1 方案 A）', () => {
    const first = reducePayment(state('processing'), event(), expected);
    const second = reducePayment(
      first.state,
      event({ evidence: { ...expected, amount_minor: 9999 } }),
      expected,
    );
    expect(second.kind).toBe('EVENT_ID_CONFLICT');
    expect(stateOf(second)).toBe('needs_review');
    expect(second.fulfillment_signal).toBe('NONE');
    if (second.kind === 'EVENT_ID_CONFLICT') {
      expect(second.requires_alert).toBe(true);
    }
  });

  it('T16 EVENT_ID_CONFLICT 不覆盖首次摘要', () => {
    const first = reducePayment(state('processing'), event(), expected);
    const originalDigest = first.state.seenEventDigests[EVT];
    const second = reducePayment(
      first.state,
      event({ evidence: { ...expected, amount_minor: 9999 } }),
      expected,
    );
    expect(second.state.seenEventDigests[EVT]).toBe(originalDigest);
    expect(second.state.seenEventIds.has(EVT)).toBe(true);
  });

  it('T17 非法转换不写入 seen', () => {
    const r = reducePayment(
      state('processing'),
      event({ type: 'REQUIRES_ACTION', evidence: undefined }),
      expected,
    );
    expect(r.kind).toBe('REJECTED_ILLEGAL');
    expect(r.state.seenEventIds.size).toBe(0);
    expect(Object.keys(r.state.seenEventDigests)).toHaveLength(0);
  });

  it('T18 requires_action 与 buyer action 不实现', () => {
    for (const type of ['REQUIRES_ACTION', 'BUYER_ACTION_COMPLETED'] as const) {
      const r = reducePayment(state('processing'), event({ type, evidence: undefined }), expected);
      expect(r.kind).toBe('REJECTED_ILLEGAL');
    }
  });

  it('T19 退款、拒付事件不实现', () => {
    const invalid = event({
      type: 'REFUND_SUCCEEDED' as unknown as PaymentEventType,
      evidence: undefined,
    });
    const r = reducePayment(state('succeeded'), invalid, expected);
    expect(r.kind).toBe('REJECTED_ILLEGAL');
    expect(stateOf(r)).toBe('succeeded');
  });

  it('T20 终态保护与状态不回退', () => {
    const ev = event(); // PROVIDER_SUCCEEDED
    const r1 = reducePayment(state('failed'), ev, expected);
    expect(r1.kind).toBe('REJECTED_ILLEGAL');
    expect(stateOf(r1)).toBe('failed');
    const r2 = reducePayment(state('succeeded'), ev, expected);
    expect(r2.kind).toBe('REJECTED_ILLEGAL');
    expect(stateOf(r2)).toBe('succeeded');
  });

  it('T21 所有结果的 stateOf() 与 fact.to 一致', () => {
    for (const r of allResults()) expect(stateOf(r)).toBe(r.fact.to);
  });

  it('T22 stateChanged() 与 from/to 一致', () => {
    for (const r of allResults()) {
      expect(stateChanged(r)).toBe(r.fact.from !== r.fact.to);
    }
  });

  it('T23 相同输入重复执行 100 次输出保持确定性', () => {
    const cur = state('processing');
    const ev = event();
    const first = reducePayment(cur, ev, expected);
    for (let i = 0; i < 100; i += 1) {
      expect(reducePayment(cur, ev, expected)).toEqual(first);
    }
  });

  it('T24 输入对象、Set 和 Record 不被修改', () => {
    const seenIds = new Set(['other']);
    const seenDigests: Record<string, string> = { other: 'abc' };
    const cur: PaymentReducerState = {
      state: 'processing',
      seenEventIds: seenIds,
      seenEventDigests: seenDigests,
    };
    const ev = event();
    const expectedCopy = { ...expected };
    reducePayment(cur, ev, expectedCopy);
    expect(cur.state).toBe('processing');
    expect(cur.seenEventIds).toBe(seenIds);
    expect(seenIds.has(EVT)).toBe(false);
    expect(cur.seenEventDigests).toBe(seenDigests);
    expect(seenDigests[EVT]).toBeUndefined();
    expect(ev.external_event_id).toBe(EVT);
    expect(expectedCopy).toEqual(expected);
  });

  it('T25 外部无法通过提供伪造摘要影响当前事件规范化结果', () => {
    const ev = event();
    const forged = { ...ev, digest: 'fake', event_digest: 'fake' } as PaymentEvent;
    expect(canonicalEventKey(forged)).toBe(canonicalEventKey(ev));
    const a = reducePayment(state('processing'), ev, expected);
    const b = reducePayment(state('processing'), forged, expected);
    expect(b).toEqual(a);
  });
});
