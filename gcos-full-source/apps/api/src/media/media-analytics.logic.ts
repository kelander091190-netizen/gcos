import { TREND_SOURCE_ALL, type TrafficSourceType } from './media.constants';

/**
 * Pure analytics helpers (aggregation math, trend fill, anomaly detection,
 * todo synthesis). No DB access here — SQL lives in media-analytics.service.ts.
 */

/** Ratio rounded to `digits` decimals; 0 when the denominator is 0 (never NaN). */
export function safeRatio(numerator: number, denominator: number, digits = 4): number {
  const n = Number.isFinite(numerator) ? numerator : 0;
  const d = Number.isFinite(denominator) ? denominator : 0;
  if (d <= 0) return 0;
  const factor = 10 ** digits;
  return Math.round((n / d) * factor) / factor;
}

export interface TrafficTotals {
  impressions: number;
  clicks: number;
  visits: number;
}

export interface TrafficBySource extends TrafficTotals {
  source_type: string;
}

export function sumTraffic(rows: readonly TrafficTotals[]): TrafficTotals {
  return rows.reduce<TrafficTotals>(
    (acc, row) => ({
      impressions: acc.impressions + row.impressions,
      clicks: acc.clicks + row.clicks,
      visits: acc.visits + row.visits,
    }),
    { impressions: 0, clicks: 0, visits: 0 },
  );
}

export interface DistributionCounts {
  total: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  in_flight?: number;
  dead_letter?: number;
}

export interface DistributionRates {
  success_rate: number;
  failure_rate: number;
}

/**
 * Success/failure rate are computed over TERMINAL outcomes only
 * (succeeded + failed), so in-flight and cancelled rows never distort them.
 * `failed` already includes DEAD_LETTER rows.
 */
export function computeDistributionRates(counts: DistributionCounts): DistributionRates {
  const terminal = counts.succeeded + counts.failed;
  return {
    success_rate: safeRatio(counts.succeeded, terminal),
    failure_rate: safeRatio(counts.failed, terminal),
  };
}

export interface TrendPoint {
  day: string;
  impressions: number;
  clicks: number;
  visits: number;
  leads: number;
  orders: number;
  revenue_minor: number;
  source_type: string;
}

export interface TrendEventRow {
  day: string;
  impressions: number;
  clicks: number;
  visits: number;
}

export interface TrendLeadRow {
  day: string;
  leads: number;
}

export interface TrendOrderRow {
  day: string;
  orders: number;
  revenue_minor: number;
}

/**
 * Merge per-day event / lead / attribution rows into a dense, zero-filled trend
 * for the requested UTC day keys. Rows are day-level aggregates ACROSS sources;
 * `source_type` is the explicit 'ALL' sentinel (see TREND_SOURCE_ALL).
 * Rows for days outside `dayKeys` are ignored.
 */
export function buildDailyTrend(
  dayKeys: readonly string[],
  eventRows: readonly TrendEventRow[],
  leadRows: readonly TrendLeadRow[],
  orderRows: readonly TrendOrderRow[],
): TrendPoint[] {
  const byDay = new Map<string, TrendPoint>();
  for (const day of dayKeys) {
    byDay.set(day, {
      day,
      impressions: 0,
      clicks: 0,
      visits: 0,
      leads: 0,
      orders: 0,
      revenue_minor: 0,
      source_type: TREND_SOURCE_ALL,
    });
  }
  for (const row of eventRows) {
    const point = byDay.get(row.day);
    if (!point) continue;
    point.impressions += row.impressions;
    point.clicks += row.clicks;
    point.visits += row.visits;
  }
  for (const row of leadRows) {
    const point = byDay.get(row.day);
    if (!point) continue;
    point.leads += row.leads;
  }
  for (const row of orderRows) {
    const point = byDay.get(row.day);
    if (!point) continue;
    point.orders += row.orders;
    point.revenue_minor += row.revenue_minor;
  }
  return dayKeys.map((day) => byDay.get(day)!);
}

/* -------------------------------------------------------------------------- */
/* Simple statistical anomalies: visits < threshold * mean(previous window).   */
/* -------------------------------------------------------------------------- */

export interface DailyVisitsPoint {
  day: string;
  visits: number;
}

export interface AnomalyItem {
  day: string;
  visits: number;
  prior_mean: number;
  ratio: number;
  window_days: number;
  threshold: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface AnomalyOptions {
  /** Number of preceding days averaged into the baseline (default 3). */
  window?: number;
  /** Flag when visits / prior_mean < threshold (default 0.5 = 50% drop). */
  threshold?: number;
  /** Skip tiny baselines whose mean is below this value (default 0). */
  minPriorMean?: number;
}

/**
 * "Simple statistical" anomaly: a day whose visits are strictly below
 * `threshold` (50%) of the mean visits of the preceding `window` (3) days.
 * Ties (exactly 50%) are NOT anomalies. Days without a positive baseline are
 * never flagged.
 */
export function detectVisitAnomalies(
  points: readonly DailyVisitsPoint[],
  options: AnomalyOptions = {},
): AnomalyItem[] {
  const window = Math.max(1, Math.floor(options.window ?? 3));
  const threshold = options.threshold ?? 0.5;
  const minPriorMean = options.minPriorMean ?? 0;
  const anomalies: AnomalyItem[] = [];
  for (let i = window; i < points.length; i += 1) {
    let sum = 0;
    for (let j = i - window; j < i; j += 1) sum += points[j].visits;
    const priorMean = sum / window;
    if (priorMean <= 0 || priorMean < minPriorMean) continue;
    const ratio = points[i].visits / priorMean;
    if (ratio < threshold) {
      const severity: AnomalyItem['severity'] = ratio <= 0.25 ? 'HIGH' : ratio <= 0.4 ? 'MEDIUM' : 'LOW';
      anomalies.push({
        day: points[i].day,
        visits: points[i].visits,
        prior_mean: Math.round(priorMean * 100) / 100,
        ratio: Math.round(ratio * 10000) / 10000,
        window_days: window,
        threshold,
        severity,
      });
    }
  }
  return anomalies;
}

/* -------------------------------------------------------------------------- */
/* Pending todos for the home overview.                                        */
/* -------------------------------------------------------------------------- */

export type TodoSeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH';

export interface TodoItem {
  code: string;
  severity: TodoSeverity;
  count: number;
  message: string;
}

export interface TodoInput {
  failed_distributions: number;
  dead_letter_distributions: number;
  channels_attention: number;
  assets_scan_blocked: number;
  assets_pending_scan: number;
  insights_open: number;
}

/** Deterministic todo list derived ONLY from real DB counts (no fabricated items). */
export function buildTodos(input: TodoInput): TodoItem[] {
  const todos: TodoItem[] = [];
  const failed = Math.max(0, input.failed_distributions) + Math.max(0, input.dead_letter_distributions);
  if (failed > 0) {
    todos.push({
      code: 'DISTRIBUTION_FAILURES',
      severity: input.dead_letter_distributions > 0 ? 'HIGH' : 'MEDIUM',
      count: failed,
      message:
        input.dead_letter_distributions > 0
          ? `${input.dead_letter_distributions} distribution(s) exhausted retries; ${input.failed_distributions} failed`
          : `${input.failed_distributions} distribution(s) failed`,
    });
  }
  if (input.channels_attention > 0) {
    todos.push({
      code: 'CHANNEL_ATTENTION',
      severity: 'HIGH',
      count: input.channels_attention,
      message: `${input.channels_attention} channel account(s) need attention`,
    });
  }
  if (input.assets_scan_blocked > 0) {
    todos.push({
      code: 'ASSET_SCAN_BLOCKED',
      severity: 'HIGH',
      count: input.assets_scan_blocked,
      message: `${input.assets_scan_blocked} asset(s) are blocked by a non-clean scan`,
    });
  }
  if (input.assets_pending_scan > 0) {
    todos.push({
      code: 'ASSET_SCAN_PENDING',
      severity: 'LOW',
      count: input.assets_pending_scan,
      message: `${input.assets_pending_scan} asset(s) are waiting for scan completion`,
    });
  }
  if (input.insights_open > 0) {
    todos.push({
      code: 'GROWTH_INSIGHTS_OPEN',
      severity: 'MEDIUM',
      count: input.insights_open,
      message: `${input.insights_open} open growth insight(s)`,
    });
  }
  return todos;
}

export interface UsageView {
  assets: number;
  asset_versions: number;
  distributions_month: number;
  leads: number;
  channel_accounts: number;
  campaigns: number;
  limits: null;
}

export interface UsageCounts {
  assets: number;
  asset_versions: number;
  distributions_month: number;
  leads: number;
  channel_accounts: number;
  campaigns: number;
}

/**
 * Usage counters are REAL row counts. No quota table exists for Media, so
 * `limits` is always null (never a fabricated limit).
 */
export function buildUsageView(counts: UsageCounts): UsageView {
  return {
    assets: counts.assets,
    asset_versions: counts.asset_versions,
    distributions_month: counts.distributions_month,
    leads: counts.leads,
    channel_accounts: counts.channel_accounts,
    campaigns: counts.campaigns,
    limits: null,
  };
}

/** Normalizes a pg grouped-by-source_type row set into the API `by_source` array. */
export function normalizeBySource(
  rows: ReadonlyArray<{ source_type: string; impressions: unknown; clicks: unknown; visits: unknown }>,
): Array<TrafficBySource & { source_type: TrafficSourceType | string }> {
  const numeric = (v: unknown): number => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    }
    return 0;
  };
  return rows.map((row) => ({
    source_type: row.source_type,
    impressions: numeric(row.impressions),
    clicks: numeric(row.clicks),
    visits: numeric(row.visits),
  }));
}
