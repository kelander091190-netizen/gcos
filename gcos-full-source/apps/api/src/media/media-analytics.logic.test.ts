import { describe, expect, it } from 'vitest';
import {
  buildDailyTrend,
  buildTodos,
  buildUsageView,
  computeDistributionRates,
  detectVisitAnomalies,
  normalizeBySource,
  safeRatio,
  sumTraffic,
  type DailyVisitsPoint,
} from './media-analytics.logic';

describe('safeRatio()', () => {
  it('rounds to 4 decimals by default', () => {
    expect(safeRatio(1, 3)).toBe(0.3333);
    expect(safeRatio(2, 3)).toBe(0.6667);
    expect(safeRatio(1, 4)).toBe(0.25);
  });

  it('returns 0 for zero / negative / non-finite denominators and non-finite numerators (never NaN)', () => {
    expect(safeRatio(5, 0)).toBe(0);
    expect(safeRatio(5, -2)).toBe(0);
    expect(safeRatio(Number.NaN, 10)).toBe(0);
    expect(safeRatio(5, Number.NaN)).toBe(0);
    expect(safeRatio(Number.POSITIVE_INFINITY, 10)).toBe(0);
  });

  it('honours the digits argument', () => {
    expect(safeRatio(1, 3, 2)).toBe(0.33);
    expect(safeRatio(1, 3, 0)).toBe(0);
  });
});

describe('sumTraffic()', () => {
  it('returns zeros for an empty list', () => {
    expect(sumTraffic([])).toEqual({ impressions: 0, clicks: 0, visits: 0 });
  });

  it('sums impressions / clicks / visits across rows', () => {
    expect(
      sumTraffic([
        { impressions: 100, clicks: 10, visits: 4 },
        { impressions: 50, clicks: 5, visits: 1 },
      ]),
    ).toEqual({ impressions: 150, clicks: 15, visits: 5 });
  });
});

describe('computeDistributionRates() — over terminal outcomes only', () => {
  it('excludes in-flight and cancelled rows from the denominator', () => {
    expect(
      computeDistributionRates({ total: 11, succeeded: 3, failed: 1, cancelled: 5, in_flight: 2 }),
    ).toEqual({ success_rate: 0.75, failure_rate: 0.25 });
  });

  it('returns 0/0 when there are no terminal outcomes (never NaN)', () => {
    expect(computeDistributionRates({ total: 3, succeeded: 0, failed: 0, cancelled: 1, in_flight: 2 })).toEqual({
      success_rate: 0,
      failure_rate: 0,
    });
  });

  it('counts dead_letter inside failed (caller adds it) and rounds to 4 decimals', () => {
    expect(computeDistributionRates({ total: 3, succeeded: 1, failed: 2, cancelled: 0 })).toEqual({
      success_rate: 0.3333,
      failure_rate: 0.6667,
    });
  });
});

describe('buildDailyTrend()', () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16'];

  it('zero-fills every requested day in order with the ALL source sentinel', () => {
    const trend = buildDailyTrend(days, [], [], []);
    expect(trend).toEqual(
      days.map((day) => ({
        day,
        impressions: 0,
        clicks: 0,
        visits: 0,
        leads: 0,
        orders: 0,
        revenue_minor: 0,
        source_type: 'ALL',
      })),
    );
  });

  it('merges event, lead and order rows per day and sums duplicate rows', () => {
    const trend = buildDailyTrend(
      days,
      [
        { day: '2026-12-14', impressions: 100, clicks: 10, visits: 4 },
        { day: '2026-12-14', impressions: 20, clicks: 2, visits: 1 },
        { day: '2026-12-16', impressions: 30, clicks: 0, visits: 0 },
      ],
      [
        { day: '2026-12-15', leads: 2 },
        { day: '2026-12-15', leads: 1 },
      ],
      [{ day: '2026-12-16', orders: 3, revenue_minor: 19_900 }],
    );
    expect(trend[0]).toMatchObject({ day: '2026-12-14', impressions: 120, clicks: 12, visits: 5, leads: 0, orders: 0 });
    expect(trend[1]).toMatchObject({ day: '2026-12-15', impressions: 0, leads: 3, orders: 0, revenue_minor: 0 });
    expect(trend[2]).toMatchObject({ day: '2026-12-16', impressions: 30, orders: 3, revenue_minor: 19_900 });
  });

  it('ignores rows for days outside the requested window', () => {
    const trend = buildDailyTrend(
      days,
      [{ day: '2026-12-01', impressions: 999, clicks: 99, visits: 99 }],
      [{ day: '2026-12-01', leads: 9 }],
      [{ day: '2026-12-01', orders: 9, revenue_minor: 999 }],
    );
    expect(trend).toHaveLength(3);
    expect(trend.every((p) => p.impressions === 0 && p.leads === 0 && p.orders === 0 && p.revenue_minor === 0)).toBe(true);
  });
});

describe('detectVisitAnomalies()', () => {
  const points = (values: readonly number[]): DailyVisitsPoint[] =>
    values.map((visits, i) => ({ day: `2026-12-${String(1 + i).padStart(2, '0')}`, visits }));

  it('flags a day strictly below 50% of the mean of the preceding 3 days', () => {
    const out = detectVisitAnomalies(points([100, 100, 100, 40, 100, 100, 100]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      day: '2026-12-04',
      visits: 40,
      prior_mean: 100,
      ratio: 0.4,
      window_days: 3,
      threshold: 0.5,
      severity: 'MEDIUM',
    });
  });

  it('does NOT flag a tie at exactly 50% (strictly below only)', () => {
    expect(detectVisitAnomalies(points([100, 100, 100, 50]))).toEqual([]);
  });

  it('grades severity HIGH at <= 25% and LOW between 40% and 50%', () => {
    const high = detectVisitAnomalies(points([100, 100, 100, 20]));
    expect(high[0].severity).toBe('HIGH');
    const low = detectVisitAnomalies(points([100, 100, 100, 45]));
    expect(low[0].severity).toBe('LOW');
    expect(low[0].ratio).toBe(0.45);
  });

  it('never flags the first `window` days and requires a positive baseline', () => {
    expect(detectVisitAnomalies(points([0, 0, 0]))).toEqual([]);
    expect(detectVisitAnomalies(points([0, 0, 0, 100]))).toEqual([]);
    expect(detectVisitAnomalies(points([0, 0, 0, 0]))).toEqual([]);
  });

  it('averages the preceding window (not the whole history) and honours custom options', () => {
    // window 2: day index 2 has baseline mean(100, 200) = 150, 100/150 = 0.667 -> not flagged;
    // day index 3 has baseline mean(200, 100) = 150, 60/150 = 0.4 < 0.5 -> flagged.
    const twoDay = detectVisitAnomalies(points([100, 200, 100, 60]), { window: 2 });
    expect(twoDay).toHaveLength(1);
    expect(twoDay[0]).toMatchObject({ day: '2026-12-04', prior_mean: 150, ratio: 0.4, window_days: 2 });
    // threshold 0.3 no longer flags ratio 0.4.
    expect(detectVisitAnomalies(points([100, 200, 100, 60]), { window: 2, threshold: 0.3 })).toEqual([]);
    // minPriorMean 200 skips the 150 baseline on both evaluated days.
    expect(detectVisitAnomalies(points([100, 200, 100, 60]), { window: 2, minPriorMean: 200 })).toEqual([]);
  });
});

describe('buildTodos()', () => {
  const zero = {
    failed_distributions: 0,
    dead_letter_distributions: 0,
    channels_attention: 0,
    assets_scan_blocked: 0,
    assets_pending_scan: 0,
    insights_open: 0,
  };

  it('returns an empty list when every count is zero (no fabricated todos)', () => {
    expect(buildTodos(zero)).toEqual([]);
  });

  it('synthesizes DISTRIBUTION_FAILURES with MEDIUM severity when only failed rows exist', () => {
    const todos = buildTodos({ ...zero, failed_distributions: 2 });
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ code: 'DISTRIBUTION_FAILURES', severity: 'MEDIUM', count: 2 });
  });

  it('escalates DISTRIBUTION_FAILURES to HIGH and counts failed + dead_letter when dead letters exist', () => {
    const todos = buildTodos({ ...zero, failed_distributions: 2, dead_letter_distributions: 1 });
    expect(todos[0]).toMatchObject({ code: 'DISTRIBUTION_FAILURES', severity: 'HIGH', count: 3 });
    expect(todos[0].message).toMatch(/exhausted retries/);
  });

  it('emits all categories in a stable order with the documented severities', () => {
    const todos = buildTodos({
      failed_distributions: 1,
      dead_letter_distributions: 0,
      channels_attention: 2,
      assets_scan_blocked: 1,
      assets_pending_scan: 3,
      insights_open: 4,
    });
    expect(todos.map((t) => [t.code, t.severity, t.count])).toEqual([
      ['DISTRIBUTION_FAILURES', 'MEDIUM', 1],
      ['CHANNEL_ATTENTION', 'HIGH', 2],
      ['ASSET_SCAN_BLOCKED', 'HIGH', 1],
      ['ASSET_SCAN_PENDING', 'LOW', 3],
      ['GROWTH_INSIGHTS_OPEN', 'MEDIUM', 4],
    ]);
  });

  it('never emits a todo for negative counts', () => {
    expect(buildTodos({ ...zero, failed_distributions: -1, dead_letter_distributions: -2 })).toEqual([]);
  });
});

describe('buildUsageView()', () => {
  it('copies real counts and always reports limits as null (no quota table exists)', () => {
    const view = buildUsageView({
      assets: 4,
      asset_versions: 7,
      distributions_month: 12,
      leads: 3,
      channel_accounts: 2,
      campaigns: 1,
    });
    expect(view).toEqual({
      assets: 4,
      asset_versions: 7,
      distributions_month: 12,
      leads: 3,
      channel_accounts: 2,
      campaigns: 1,
      limits: null,
    });
    expect(view.limits).toBeNull();
  });
});

describe('normalizeBySource()', () => {
  it('coerces pg string counts to numbers and preserves source_type', () => {
    expect(
      normalizeBySource([
        { source_type: 'MOCK_ADAPTER', impressions: '120', clicks: '12', visits: '4' },
        { source_type: 'GCOS_STORE', impressions: 3, clicks: 1, visits: 0 },
      ]),
    ).toEqual([
      { source_type: 'MOCK_ADAPTER', impressions: 120, clicks: 12, visits: 4 },
      { source_type: 'GCOS_STORE', impressions: 3, clicks: 1, visits: 0 },
    ]);
  });

  it('maps null / empty / invalid values to 0 instead of NaN', () => {
    expect(
      normalizeBySource([{ source_type: 'INTERNAL', impressions: null, clicks: '', visits: 'oops' }]),
    ).toEqual([{ source_type: 'INTERNAL', impressions: 0, clicks: 0, visits: 0 }]);
    expect(
      normalizeBySource([{ source_type: 'X', impressions: Number.NaN, clicks: undefined, visits: '  ' }]),
    ).toEqual([{ source_type: 'X', impressions: 0, clicks: 0, visits: 0 }]);
  });
});
