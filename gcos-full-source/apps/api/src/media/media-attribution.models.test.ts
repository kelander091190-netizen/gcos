import { describe, expect, it } from 'vitest';
import {
  allocateLinear,
  computeAllModels,
  computeModelAllocation,
  orderTouches,
  primaryCreditTouchId,
  sumShares,
  type TouchLike,
} from './media-attribution.models';
import { ATTRIBUTION_MODELS, type AttributionModel } from './media.constants';

const T1: TouchLike = { id: '01J0000000000000000000T01', occurred_at: '2026-12-01T00:00:00.000Z' };
const T2: TouchLike = { id: '01J0000000000000000000T02', occurred_at: '2026-12-02T00:00:00.000Z' };
const T3: TouchLike = { id: '01J0000000000000000000T03', occurred_at: '2026-12-03T00:00:00.000Z' };

describe('orderTouches()', () => {
  it('orders ascending by occurred_at regardless of input order', () => {
    expect(orderTouches([T3, T1, T2]).map((t) => t.id)).toEqual([T1.id, T2.id, T3.id]);
  });

  it('breaks timestamp ties deterministically by id', () => {
    const sameTime = '2026-12-05T12:00:00.000Z';
    const a: TouchLike = { id: '01J0000000000000000000TA2', occurred_at: sameTime };
    const b: TouchLike = { id: '01J0000000000000000000TA1', occurred_at: sameTime };
    expect(orderTouches([a, b]).map((t) => t.id)).toEqual([b.id, a.id]);
  });

  it('accepts Date instances and does not mutate the input array', () => {
    const input = [
      { id: 'b', occurred_at: new Date('2026-12-02T00:00:00.000Z') },
      { id: 'a', occurred_at: new Date('2026-12-01T00:00:00.000Z') },
    ];
    const snapshot = [...input];
    expect(orderTouches(input).map((t) => t.id)).toEqual(['a', 'b']);
    expect(input).toEqual(snapshot);
  });
});

describe('allocateLinear()', () => {
  it('splits evenly and gives the remainder to the LAST touch so shares sum to the total', () => {
    expect(allocateLinear(100, 3)).toEqual([33, 33, 34]);
    expect(allocateLinear(10, 4)).toEqual([2, 2, 2, 4]);
    expect(allocateLinear(1, 3)).toEqual([0, 0, 1]);
    expect(allocateLinear(0, 3)).toEqual([0, 0, 0]);
    expect(allocateLinear(100, 1)).toEqual([100]);
    expect(allocateLinear(99, 3)).toEqual([33, 33, 33]);
  });

  it('rejects non-positive or non-integer touch counts', () => {
    expect(() => allocateLinear(100, 0)).toThrow(/at least one touch/);
    expect(() => allocateLinear(100, -1)).toThrow(/at least one touch/);
    expect(() => allocateLinear(100, 1.5)).toThrow(/at least one touch/);
  });

  it('rejects negative or non-integer minor-unit amounts', () => {
    expect(() => allocateLinear(-1, 3)).toThrow(/non-negative integer/);
    expect(() => allocateLinear(10.5, 3)).toThrow(/non-negative integer/);
    expect(() => allocateLinear(Number.NaN, 3)).toThrow(/non-negative integer/);
  });
});

describe('computeModelAllocation() — FIRST_TOUCH / LAST_TOUCH', () => {
  it('FIRST_TOUCH gives 100% credit to the earliest touch even when input is unsorted', () => {
    const allocation = computeModelAllocation('FIRST_TOUCH', 12_345, [T3, T2, T1]);
    expect(allocation).toEqual({
      model: 'FIRST_TOUCH',
      touch_ids: [T1.id],
      attributed_revenue_minor: 12_345,
      shares: [{ touch_id: T1.id, amount_minor: 12_345 }],
    });
  });

  it('LAST_TOUCH gives 100% credit to the latest touch', () => {
    const allocation = computeModelAllocation('LAST_TOUCH', 12_345, [T2, T3, T1]);
    expect(allocation).toEqual({
      model: 'LAST_TOUCH',
      touch_ids: [T3.id],
      attributed_revenue_minor: 12_345,
      shares: [{ touch_id: T3.id, amount_minor: 12_345 }],
    });
  });
});

describe('computeModelAllocation() — LINEAR', () => {
  it('splits equally, puts the remainder on the last touch, and keeps touch_ids in chronological order', () => {
    const allocation = computeModelAllocation('LINEAR', 100, [T3, T1, T2]);
    expect(allocation.touch_ids).toEqual([T1.id, T2.id, T3.id]);
    expect(allocation.shares).toEqual([
      { touch_id: T1.id, amount_minor: 33 },
      { touch_id: T2.id, amount_minor: 33 },
      { touch_id: T3.id, amount_minor: 34 },
    ]);
    expect(allocation.attributed_revenue_minor).toBe(100);
    expect(sumShares(allocation.shares)).toBe(100);
  });

  it('a zero-amount order still records every touch with zero shares', () => {
    const allocation = computeModelAllocation('LINEAR', 0, [T1, T2]);
    expect(allocation.shares).toEqual([
      { touch_id: T1.id, amount_minor: 0 },
      { touch_id: T2.id, amount_minor: 0 },
    ]);
    expect(allocation.attributed_revenue_minor).toBe(0);
  });
});

describe('revenue conservation across all models', () => {
  it('for every model and every amount/touch-count combination, shares sum to the authoritative amount', () => {
    const totals = [0, 1, 7, 100, 9999, 100_000];
    const pool: TouchLike[] = [T1, T2, T3];
    for (const model of ATTRIBUTION_MODELS) {
      for (let count = 1; count <= pool.length; count += 1) {
        const touches = pool.slice(0, count);
        for (const total of totals) {
          const allocation = computeModelAllocation(model, total, touches);
          expect(sumShares(allocation.shares)).toBe(total);
          expect(allocation.attributed_revenue_minor).toBe(total);
          expect(allocation.model).toBe(model);
        }
      }
    }
  });

  it('computeAllModels() returns all three models with identical attributed totals', () => {
    const all = computeAllModels(500, [T2, T3, T1]);
    expect(Object.keys(all).sort()).toEqual([...ATTRIBUTION_MODELS].sort());
    expect(all.FIRST_TOUCH.touch_ids).toEqual([T1.id]);
    expect(all.LAST_TOUCH.touch_ids).toEqual([T3.id]);
    expect(all.LINEAR.touch_ids).toEqual([T1.id, T2.id, T3.id]);
    expect(all.LINEAR.shares.map((s) => s.amount_minor)).toEqual([166, 166, 168]);
    for (const model of ATTRIBUTION_MODELS) {
      expect(all[model].attributed_revenue_minor).toBe(500);
      expect(sumShares(all[model].shares)).toBe(500);
    }
  });
});

describe('computeModelAllocation() — invalid inputs', () => {
  it('requires at least one touch', () => {
    expect(() => computeModelAllocation('FIRST_TOUCH', 100, [])).toThrow(/at least one touch/);
    expect(() => computeAllModels(100, [])).toThrow(/at least one touch/);
  });

  it('rejects negative or non-integer amounts', () => {
    expect(() => computeModelAllocation('LAST_TOUCH', -5, [T1])).toThrow(/non-negative integer/);
    expect(() => computeModelAllocation('LAST_TOUCH', 1.5, [T1])).toThrow(/non-negative integer/);
  });

  it('rejects unsupported attribution models', () => {
    expect(() => computeModelAllocation('LAST_CLICK' as AttributionModel, 100, [T1])).toThrow(
      /unsupported attribution model/,
    );
  });
});

describe('primaryCreditTouchId()', () => {
  it('returns the final touch id of the allocation (the PRIMARY LAST_TOUCH credit)', () => {
    expect(primaryCreditTouchId(computeModelAllocation('LAST_TOUCH', 100, [T1, T2, T3]))).toBe(T3.id);
    expect(primaryCreditTouchId(computeModelAllocation('LINEAR', 100, [T1, T2, T3]))).toBe(T3.id);
  });

  it('returns null for an allocation with no touches', () => {
    expect(
      primaryCreditTouchId({ model: 'LINEAR', touch_ids: [], attributed_revenue_minor: 0, shares: [] }),
    ).toBeNull();
  });
});
