import { ATTRIBUTION_MODELS, type AttributionModel } from './media.constants';

/**
 * Pure multi-model attribution math (FIRST_TOUCH / LAST_TOUCH / LINEAR).
 *
 * Inputs are ALWAYS the authoritative order amount (customer_order.amount_minor,
 * BIGINT minor units, integer) and the tenant's attribution touches for the
 * visitor ordered by (occurred_at, id). No client-supplied money is accepted.
 *
 * Revenue conservation: for every model the sum of `shares[].amount_minor`
 * equals `attributed_revenue_minor` and equals the authoritative amount.
 */

export interface TouchLike {
  readonly id: string;
  readonly occurred_at: string | Date;
}

export interface AttributionShare {
  readonly touch_id: string;
  readonly amount_minor: number;
}

export interface ModelAllocation {
  readonly model: AttributionModel;
  readonly touch_ids: string[];
  readonly attributed_revenue_minor: number;
  readonly shares: AttributionShare[];
}

function toEpochMs(value: string | Date): number {
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

/** Ascending (occurred_at, id) order; deterministic for equal timestamps. */
export function orderTouches<T extends TouchLike>(touches: readonly T[]): T[] {
  return touches
    .map((touch, index) => ({ touch, index }))
    .sort((a, b) => {
      const ta = toEpochMs(a.touch.occurred_at);
      const tb = toEpochMs(b.touch.occurred_at);
      if (ta !== tb) return ta - tb;
      if (a.touch.id !== b.touch.id) return a.touch.id < b.touch.id ? -1 : 1;
      return a.index - b.index;
    })
    .map((entry) => entry.touch);
}

/**
 * Split `totalMinor` across `count` touches: every touch receives
 * floor(total / count); the remainder (total - floor*count) goes to the LAST
 * touch, so the shares sum EXACTLY to total.
 *   allocateLinear(100, 3) -> [33, 33, 34]
 *   allocateLinear(10, 4)  -> [2, 2, 2, 4]
 *   allocateLinear(1, 3)   -> [0, 0, 1]
 */
export function allocateLinear(totalMinor: number, count: number): number[] {
  if (!Number.isInteger(count) || count <= 0) {
    throw new Error('LINEAR attribution requires at least one touch');
  }
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
    throw new Error('attributed amount must be a non-negative integer (minor units)');
  }
  const base = Math.floor(totalMinor / count);
  const shares: number[] = new Array<number>(count).fill(base);
  shares[count - 1] = totalMinor - base * (count - 1);
  return shares;
}

export function sumShares(shares: readonly AttributionShare[]): number {
  return shares.reduce((sum, share) => sum + share.amount_minor, 0);
}

/**
 * Compute one model over the visitor's touches.
 *  - FIRST_TOUCH: 100% credit to the earliest touch.
 *  - LAST_TOUCH:  100% credit to the latest touch.
 *  - LINEAR:      equal split with the remainder to the last touch.
 */
export function computeModelAllocation(
  model: AttributionModel,
  totalMinor: number,
  touchesInput: readonly TouchLike[],
): ModelAllocation {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) {
    throw new Error('attributed amount must be a non-negative integer (minor units)');
  }
  if (!(ATTRIBUTION_MODELS as readonly string[]).includes(model)) {
    throw new Error(`unsupported attribution model: ${String(model)}`);
  }
  const touches = orderTouches(touchesInput);
  if (touches.length === 0) {
    throw new Error('attribution requires at least one touch');
  }

  if (model === 'FIRST_TOUCH') {
    const first = touches[0];
    return {
      model,
      touch_ids: [first.id],
      attributed_revenue_minor: totalMinor,
      shares: [{ touch_id: first.id, amount_minor: totalMinor }],
    };
  }
  if (model === 'LAST_TOUCH') {
    const last = touches[touches.length - 1];
    return {
      model,
      touch_ids: [last.id],
      attributed_revenue_minor: totalMinor,
      shares: [{ touch_id: last.id, amount_minor: totalMinor }],
    };
  }

  // LINEAR
  const amounts = allocateLinear(totalMinor, touches.length);
  const shares = touches.map((touch, index) => ({
    touch_id: touch.id,
    amount_minor: amounts[index],
  }));
  return {
    model,
    touch_ids: touches.map((touch) => touch.id),
    attributed_revenue_minor: sumShares(shares),
    shares,
  };
}

/** Compute all three models for the same touch list and authoritative amount. */
export function computeAllModels(
  totalMinor: number,
  touchesInput: readonly TouchLike[],
): Record<AttributionModel, ModelAllocation> {
  const result = {} as Record<AttributionModel, ModelAllocation>;
  for (const model of ATTRIBUTION_MODELS) {
    result[model] = computeModelAllocation(model, totalMinor, touchesInput);
  }
  return result;
}

/**
 * The single touch that carries the PRIMARY (LAST_TOUCH) attribution credit —
 * used to bucket attributed orders/revenue by channel / asset / campaign.
 */
export function primaryCreditTouchId(allocation: ModelAllocation): string | null {
  if (allocation.touch_ids.length === 0) return null;
  return allocation.touch_ids[allocation.touch_ids.length - 1];
}
