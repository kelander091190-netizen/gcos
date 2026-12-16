import { describe, expect, it } from 'vitest';
import {
  GROWTH_RULES,
  GROWTH_RULE_VERSION,
  GROWTH_THRESHOLDS,
  evaluateGrowthRules,
  growthRuleCatalog,
  median,
  type GrowthRule,
  type GrowthRuleInput,
} from './media-growth.rules';

const TENANT = '01J0000000000000000000000A';

const baseInput = (over: Partial<GrowthRuleInput> = {}): GrowthRuleInput => ({
  tenant_id: TENANT,
  window: { from: '2026-12-03', to: '2026-12-16', days: 14 },
  impressions: 0,
  clicks: 0,
  visits: 0,
  assets: [],
  channels: [],
  daily_visits: [],
  distributions_7d: { total: 0, succeeded: 0, failed: 0, dead_letter: 0 },
  ...over,
});

const rule = (code: string): GrowthRule => {
  const found = GROWTH_RULES.find((r) => r.code === code);
  if (!found) throw new Error(`missing rule ${code}`);
  return found;
};

const visitsDays = (values: readonly number[]): Array<{ day: string; visits: number }> =>
  values.map((visits, index) => ({ day: `2026-12-${String(10 + index).padStart(2, '0')}`, visits }));

describe('median()', () => {
  it('returns 0 for an empty list', () => {
    expect(median([])).toBe(0);
  });

  it('returns the middle value for an odd count and the mean of the middle pair for an even count', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([10, 2, 8, 4])).toBe(6);
    expect(median([7])).toBe(7);
  });

  it('does not mutate the caller array', () => {
    const input = [5, 1, 3];
    expect(median(input)).toBe(3);
    expect(input).toEqual([5, 1, 3]);
  });
});

describe('rule LOW_CTR', () => {
  it('does not fire below the minimum impression count', () => {
    const out = rule('LOW_CTR').evaluate(baseInput({ impressions: 99, clicks: 0 }));
    expect(out).toEqual([]);
  });

  it('does not fire when CTR is exactly at the 1% floor (strictly below only)', () => {
    const out = rule('LOW_CTR').evaluate(baseInput({ impressions: 1000, clicks: 10 }));
    expect(out).toEqual([]);
  });

  it('fires with MEDIUM severity, tenant entity and traceable evidence when CTR < 1%', () => {
    const out = rule('LOW_CTR').evaluate(baseInput({ impressions: 1000, clicks: 5 }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      rule_code: 'LOW_CTR',
      rule_version: GROWTH_RULE_VERSION,
      insight_type: 'PERFORMANCE',
      severity: 'MEDIUM',
      entity_type: 'TENANT',
      entity_id: TENANT,
    });
    expect(out[0].evidence).toMatchObject({
      impressions: 1000,
      clicks: 5,
      ctr: 0.005,
      ctr_below: GROWTH_THRESHOLDS.LOW_CTR.ctr_below,
      min_impressions: 100,
      window: { from: '2026-12-03', to: '2026-12-16', days: 14 },
    });
    expect(out[0].metric_snapshot).toEqual({ impressions: 1000, clicks: 5, ctr: 0.005 });
  });
});

describe('rule HIGH_PERFORMING_ASSET', () => {
  it('does not fire when no asset has clicks', () => {
    const out = rule('HIGH_PERFORMING_ASSET').evaluate(
      baseInput({ assets: [{ asset_id: 'A1', title: 'zero', impressions: 500, clicks: 0 }] }),
    );
    expect(out).toEqual([]);
  });

  it('does not fire when the top asset has fewer than 20 clicks', () => {
    const out = rule('HIGH_PERFORMING_ASSET').evaluate(
      baseInput({
        assets: [
          { asset_id: 'A1', title: 'top', impressions: 1000, clicks: 19 },
          { asset_id: 'A2', title: 'low', impressions: 1000, clicks: 2 },
          { asset_id: 'A3', title: 'low2', impressions: 1000, clicks: 2 },
        ],
      }),
    );
    expect(out).toEqual([]);
  });

  it('fires for the top asset when clicks >= 2x the median of clicked assets and >= 20', () => {
    const out = rule('HIGH_PERFORMING_ASSET').evaluate(
      baseInput({
        assets: [
          { asset_id: 'A2', title: 'middle', impressions: 400, clicks: 10 },
          { asset_id: 'A1', title: 'winner', impressions: 1000, clicks: 40 },
          { asset_id: 'A3', title: 'low', impressions: 300, clicks: 10 },
        ],
      }),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      rule_code: 'HIGH_PERFORMING_ASSET',
      insight_type: 'CONTENT',
      severity: 'INFO',
      entity_type: 'ASSET',
      entity_id: 'A1',
    });
    expect(out[0].evidence).toMatchObject({
      clicks: 40,
      median_clicks: 10,
      multiplier: 4,
      compared_assets: 3,
    });
  });

  it('fires at the exact 2x boundary (with the top asset included in the median) but not below it', () => {
    const atBoundary = rule('HIGH_PERFORMING_ASSET').evaluate(
      baseInput({
        assets: [
          { asset_id: 'A1', title: 'top', impressions: 100, clicks: 20 },
          { asset_id: 'A2', title: 'other-1', impressions: 100, clicks: 10 },
          { asset_id: 'A3', title: 'other-2', impressions: 100, clicks: 10 },
        ],
      }),
    );
    // median([20, 10, 10]) = 10 -> 20 >= 2 * 10
    expect(atBoundary).toHaveLength(1);
    const below = rule('HIGH_PERFORMING_ASSET').evaluate(
      baseInput({
        assets: [
          { asset_id: 'A1', title: 'top', impressions: 100, clicks: 20 },
          { asset_id: 'A2', title: 'other-1', impressions: 100, clicks: 11 },
          { asset_id: 'A3', title: 'other-2', impressions: 100, clicks: 11 },
        ],
      }),
    );
    // median([20, 11, 11]) = 11 -> 20 < 22
    expect(below).toEqual([]);
  });

  it('picks the deterministic winner by clicks, then by smallest asset_id on ties', () => {
    const out = rule('HIGH_PERFORMING_ASSET').evaluate(
      baseInput({
        assets: [
          { asset_id: '01J0000000000000000000B02', title: 'b', impressions: 100, clicks: 30 },
          { asset_id: '01J0000000000000000000B01', title: 'a', impressions: 100, clicks: 30 },
          { asset_id: '01J0000000000000000000B03', title: 'c', impressions: 100, clicks: 5 },
          { asset_id: '01J0000000000000000000B04', title: 'd', impressions: 100, clicks: 5 },
          { asset_id: '01J0000000000000000000B05', title: 'e', impressions: 100, clicks: 5 },
        ],
      }),
    );
    expect(out).toHaveLength(1);
    expect(out[0].entity_id).toBe('01J0000000000000000000B01');
  });
});

describe('rule CHANNEL_UNDERPERFORMING', () => {
  it('fires per channel with >= 50 visits and 0 orders, sorted by channel id', () => {
    const out = rule('CHANNEL_UNDERPERFORMING').evaluate(
      baseInput({
        channels: [
          { channel_account_id: 'C2', display_name: 'second', visits: 60, orders: 0 },
          { channel_account_id: 'C1', display_name: 'first', visits: 50, orders: 0 },
          { channel_account_id: 'C3', display_name: 'converting', visits: 500, orders: 1 },
          { channel_account_id: 'C4', display_name: 'too-small', visits: 49, orders: 0 },
        ],
      }),
    );
    expect(out.map((f) => f.entity_id)).toEqual(['C1', 'C2']);
    expect(out[0]).toMatchObject({
      rule_code: 'CHANNEL_UNDERPERFORMING',
      insight_type: 'CHANNEL',
      severity: 'MEDIUM',
      entity_type: 'CHANNEL',
    });
    expect(out[0].evidence).toMatchObject({ visits: 50, orders: 0, min_visits: 50, max_orders: 0 });
  });

  it('returns nothing when every channel has orders or too few visits', () => {
    const out = rule('CHANNEL_UNDERPERFORMING').evaluate(
      baseInput({
        channels: [
          { channel_account_id: 'C1', display_name: 'a', visits: 100, orders: 2 },
          { channel_account_id: 'C2', display_name: 'b', visits: 10, orders: 0 },
        ],
      }),
    );
    expect(out).toEqual([]);
  });
});

describe('rule TRAFFIC_DROP', () => {
  it('needs at least 6 daily points (two 3-day windows)', () => {
    expect(rule('TRAFFIC_DROP').evaluate(baseInput({ daily_visits: visitsDays([100, 100, 100, 1, 1]) }))).toEqual([]);
  });

  it('fires HIGH when the last 3 days are below 50% of the prior 3 days', () => {
    const daily = visitsDays([10, 10, 10, 1, 1, 1]);
    const out = rule('TRAFFIC_DROP').evaluate(baseInput({ daily_visits: daily }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      rule_code: 'TRAFFIC_DROP',
      insight_type: 'TRAFFIC',
      severity: 'HIGH',
      entity_type: 'TENANT',
      entity_id: TENANT,
    });
    expect(out[0].evidence).toMatchObject({
      window_days: 3,
      recent_visits: 3,
      prior_visits: 30,
      ratio: 0.1,
      ratio_below: 0.5,
    });
  });

  it('does not fire at exactly 50% or above (strictly below only)', () => {
    expect(rule('TRAFFIC_DROP').evaluate(baseInput({ daily_visits: visitsDays([10, 10, 10, 5, 5, 5]) }))).toEqual([]);
    expect(rule('TRAFFIC_DROP').evaluate(baseInput({ daily_visits: visitsDays([10, 10, 10, 6, 6, 6]) }))).toEqual([]);
  });

  it('does not fire when the prior window has zero visits', () => {
    expect(rule('TRAFFIC_DROP').evaluate(baseInput({ daily_visits: visitsDays([0, 0, 0, 0, 0, 0]) }))).toEqual([]);
  });

  it('compares only the trailing six days when more history is present', () => {
    // Early history huge, prior window (indices 3..5) 100/day, recent 10/day -> ratio 0.1.
    const daily = visitsDays([9999, 9999, 9999, 100, 100, 100, 10, 10, 10]);
    const out = rule('TRAFFIC_DROP').evaluate(baseInput({ daily_visits: daily }));
    expect(out).toHaveLength(1);
    expect(out[0].evidence).toMatchObject({ prior_visits: 300, recent_visits: 30, ratio: 0.1 });
  });
});

describe('rule FAILURE_RATE_HIGH', () => {
  it('does not fire with fewer than 5 distributions in the window', () => {
    const out = rule('FAILURE_RATE_HIGH').evaluate(
      baseInput({ distributions_7d: { total: 4, succeeded: 0, failed: 4, dead_letter: 0 } }),
    );
    expect(out).toEqual([]);
  });

  it('does not fire when the failure rate equals the 30% threshold', () => {
    const out = rule('FAILURE_RATE_HIGH').evaluate(
      baseInput({ distributions_7d: { total: 10, succeeded: 7, failed: 2, dead_letter: 1 } }),
    );
    expect(out).toEqual([]);
  });

  it('counts failed + dead_letter over total and fires HIGH above 30%', () => {
    const out = rule('FAILURE_RATE_HIGH').evaluate(
      baseInput({ distributions_7d: { total: 10, succeeded: 6, failed: 1, dead_letter: 3 } }),
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      rule_code: 'FAILURE_RATE_HIGH',
      insight_type: 'RELIABILITY',
      severity: 'HIGH',
      entity_type: 'TENANT',
      entity_id: TENANT,
    });
    expect(out[0].evidence).toMatchObject({
      total: 10,
      succeeded: 6,
      failed: 1,
      dead_letter: 3,
      failure_rate: 0.4,
      rate_above: 0.3,
      min_distributions: 5,
    });
  });
});

describe('evaluateGrowthRules() + catalog', () => {
  const allTriggering = (): GrowthRuleInput =>
    baseInput({
      impressions: 100_000,
      clicks: 50, // CTR 0.0005 -> LOW_CTR
      assets: [
        { asset_id: '01J0000000000000000000A01', title: 'star', impressions: 5000, clicks: 40 },
        { asset_id: '01J0000000000000000000A02', title: 'small-1', impressions: 100, clicks: 5 },
        { asset_id: '01J0000000000000000000A03', title: 'small-2', impressions: 100, clicks: 5 },
      ],
      channels: [{ channel_account_id: '01J0000000000000000000C01', display_name: 'quiet', visits: 60, orders: 0 }],
      daily_visits: visitsDays([10, 10, 10, 1, 1, 1]),
      distributions_7d: { total: 10, succeeded: 5, failed: 3, dead_letter: 2 },
    });

  it('runs all 5 rules in a fixed order and aggregates their findings', () => {
    const findings = evaluateGrowthRules(allTriggering());
    expect(findings.map((f) => f.rule_code)).toEqual([
      'LOW_CTR',
      'HIGH_PERFORMING_ASSET',
      'CHANNEL_UNDERPERFORMING',
      'TRAFFIC_DROP',
      'FAILURE_RATE_HIGH',
    ]);
    for (const finding of findings) {
      expect(finding.rule_version).toBe(GROWTH_RULE_VERSION);
      expect(finding.evidence.rule).toBe(finding.rule_code);
      expect(typeof finding.title).toBe('string');
      expect(finding.title.length).toBeGreaterThan(0);
      expect(finding.metric_snapshot).toBeTypeOf('object');
    }
  });

  it('is a pure function: same input yields deeply equal output', () => {
    const input = allTriggering();
    expect(evaluateGrowthRules(input)).toEqual(evaluateGrowthRules(input));
  });

  it('emits nothing for a quiet, healthy tenant', () => {
    const quiet = baseInput({
      impressions: 1000,
      clicks: 50,
      assets: [{ asset_id: 'A1', title: 'steady', impressions: 1000, clicks: 50 }],
      channels: [{ channel_account_id: 'C1', display_name: 'fine', visits: 100, orders: 3 }],
      daily_visits: visitsDays([10, 10, 10, 10, 10, 10]),
      distributions_7d: { total: 10, succeeded: 9, failed: 1, dead_letter: 0 },
    });
    expect(evaluateGrowthRules(quiet)).toEqual([]);
  });

  it('growthRuleCatalog() exposes all 5 rules with their thresholds', () => {
    const catalog = growthRuleCatalog();
    expect(catalog.map((c) => c.code)).toEqual([
      'LOW_CTR',
      'HIGH_PERFORMING_ASSET',
      'CHANNEL_UNDERPERFORMING',
      'TRAFFIC_DROP',
      'FAILURE_RATE_HIGH',
    ]);
    expect(new Set(catalog.map((c) => c.insight_type))).toEqual(
      new Set(['PERFORMANCE', 'CONTENT', 'CHANNEL', 'TRAFFIC', 'RELIABILITY']),
    );
    for (const entry of catalog) {
      expect(entry.version).toBe(GROWTH_RULE_VERSION);
      expect(Object.keys(entry.thresholds).length).toBeGreaterThan(0);
    }
  });
});
