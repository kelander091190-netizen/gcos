import type { InsightSeverity } from './media.constants';

/**
 * Deterministic, explainable growth rule engine (no AI, no opaque scores).
 *
 * Every rule has a stable `code` + `version`, reads only tenant-scoped metrics
 * derived from the database, and emits findings that carry their own evidence
 * (thresholds, window, inputs) so an insight can always be traced back to the
 * numbers that produced it. Rules are pure functions: same input -> same output.
 */

export const GROWTH_RULE_VERSION = 'v1';

export const GROWTH_THRESHOLDS = {
  LOW_CTR: { min_impressions: 100, ctr_below: 0.01 },
  HIGH_PERFORMING_ASSET: { min_clicks: 20, multiplier_of_median: 2 },
  CHANNEL_UNDERPERFORMING: { min_visits: 50, max_orders: 0 },
  TRAFFIC_DROP: { window_days: 3, ratio_below: 0.5 },
  FAILURE_RATE_HIGH: { window_days: 7, min_distributions: 5, rate_above: 0.3 },
} as const;

export type GrowthInsightType = 'PERFORMANCE' | 'CONTENT' | 'CHANNEL' | 'TRAFFIC' | 'RELIABILITY';
export type GrowthEntityType = 'TENANT' | 'ASSET' | 'CHANNEL';

export interface GrowthAssetMetric {
  asset_id: string;
  title: string;
  impressions: number;
  clicks: number;
}

export interface GrowthChannelMetric {
  channel_account_id: string;
  display_name: string;
  visits: number;
  orders: number;
}

export interface GrowthDailyVisits {
  day: string;
  visits: number;
}

export interface GrowthRuleInput {
  tenant_id: string;
  /** Aggregate window label shared by the 14-day performance rules. */
  window: { from: string; to: string; days: number };
  impressions: number;
  clicks: number;
  visits: number;
  assets: readonly GrowthAssetMetric[];
  channels: readonly GrowthChannelMetric[];
  /** Ascending UTC days, at least the last 6 days (zero-filled) for TRAFFIC_DROP. */
  daily_visits: readonly GrowthDailyVisits[];
  /** Distributions created in the last 7 days, by terminal outcome. */
  distributions_7d: { total: number; succeeded: number; failed: number; dead_letter: number };
}

export interface GrowthFinding {
  rule_code: string;
  rule_version: string;
  insight_type: GrowthInsightType;
  severity: InsightSeverity;
  entity_type: GrowthEntityType;
  entity_id: string;
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
  metric_snapshot: Record<string, unknown>;
}

export interface GrowthRule {
  readonly code: string;
  readonly version: string;
  readonly insight_type: GrowthInsightType;
  evaluate(input: GrowthRuleInput): GrowthFinding[];
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Standard median; mean of the two middle values for an even count. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const lowCtrRule: GrowthRule = {
  code: 'LOW_CTR',
  version: GROWTH_RULE_VERSION,
  insight_type: 'PERFORMANCE',
  evaluate(input) {
    const { min_impressions, ctr_below } = GROWTH_THRESHOLDS.LOW_CTR;
    if (input.impressions < min_impressions) return [];
    const ctr = input.clicks / input.impressions;
    if (!(ctr < ctr_below)) return [];
    return [
      {
        rule_code: 'LOW_CTR',
        rule_version: GROWTH_RULE_VERSION,
        insight_type: 'PERFORMANCE',
        severity: 'MEDIUM',
        entity_type: 'TENANT',
        entity_id: input.tenant_id,
        title: 'Click-through rate is below 1%',
        summary: `${input.impressions} impressions produced ${input.clicks} clicks (CTR ${round4(ctr * 100)}%), below the ${ctr_below * 100}% floor.`,
        evidence: {
          rule: 'LOW_CTR',
          formula: 'clicks / impressions < ctr_below',
          window: input.window,
          impressions: input.impressions,
          clicks: input.clicks,
          ctr: round4(ctr),
          ctr_below,
          min_impressions,
        },
        metric_snapshot: { impressions: input.impressions, clicks: input.clicks, ctr: round4(ctr) },
      },
    ];
  },
};

const highPerformingAssetRule: GrowthRule = {
  code: 'HIGH_PERFORMING_ASSET',
  version: GROWTH_RULE_VERSION,
  insight_type: 'CONTENT',
  evaluate(input) {
    const { min_clicks, multiplier_of_median } = GROWTH_THRESHOLDS.HIGH_PERFORMING_ASSET;
    const candidates = input.assets.filter((asset) => asset.clicks > 0);
    if (candidates.length === 0) return [];
    const sorted = [...candidates].sort((a, b) =>
      b.clicks !== a.clicks ? b.clicks - a.clicks : a.asset_id < b.asset_id ? -1 : 1,
    );
    const top = sorted[0];
    if (top.clicks < min_clicks) return [];
    const med = median(candidates.map((asset) => asset.clicks));
    if (!(med > 0) || !(top.clicks >= multiplier_of_median * med)) return [];
    return [
      {
        rule_code: 'HIGH_PERFORMING_ASSET',
        rule_version: GROWTH_RULE_VERSION,
        insight_type: 'CONTENT',
        severity: 'INFO',
        entity_type: 'ASSET',
        entity_id: top.asset_id,
        title: `High-performing asset: ${top.title}`,
        summary: `Asset "${top.title}" earned ${top.clicks} clicks, at least ${multiplier_of_median}x the median (${med}) of ${candidates.length} clicked assets.`,
        evidence: {
          rule: 'HIGH_PERFORMING_ASSET',
          formula: 'top.clicks >= multiplier_of_median * median(clicks of clicked assets) AND top.clicks >= min_clicks',
          window: input.window,
          asset_id: top.asset_id,
          title: top.title,
          clicks: top.clicks,
          impressions: top.impressions,
          ctr: round4(top.impressions > 0 ? top.clicks / top.impressions : 0),
          median_clicks: med,
          multiplier: med > 0 ? round4(top.clicks / med) : null,
          multiplier_of_median,
          min_clicks,
          compared_assets: candidates.length,
        },
        metric_snapshot: {
          clicks: top.clicks,
          impressions: top.impressions,
          median_clicks: med,
          compared_assets: candidates.length,
        },
      },
    ];
  },
};

const channelUnderperformingRule: GrowthRule = {
  code: 'CHANNEL_UNDERPERFORMING',
  version: GROWTH_RULE_VERSION,
  insight_type: 'CHANNEL',
  evaluate(input) {
    const { min_visits, max_orders } = GROWTH_THRESHOLDS.CHANNEL_UNDERPERFORMING;
    const findings: GrowthFinding[] = [];
    for (const channel of [...input.channels].sort((a, b) =>
      a.channel_account_id < b.channel_account_id ? -1 : 1,
    )) {
      if (!(channel.visits >= min_visits)) continue;
      if (!(channel.orders <= max_orders)) continue;
      findings.push({
        rule_code: 'CHANNEL_UNDERPERFORMING',
        rule_version: GROWTH_RULE_VERSION,
        insight_type: 'CHANNEL',
        severity: 'MEDIUM',
        entity_type: 'CHANNEL',
        entity_id: channel.channel_account_id,
        title: `Channel underperforming: ${channel.display_name}`,
        summary: `Channel "${channel.display_name}" generated ${channel.visits} visits but 0 attributed orders.`,
        evidence: {
          rule: 'CHANNEL_UNDERPERFORMING',
          formula: 'visits >= min_visits AND orders <= max_orders',
          window: input.window,
          channel_account_id: channel.channel_account_id,
          visits: channel.visits,
          orders: channel.orders,
          min_visits,
          max_orders,
          attribution_model: 'LAST_TOUCH',
        },
        metric_snapshot: { visits: channel.visits, orders: channel.orders },
      });
    }
    return findings;
  },
};

const trafficDropRule: GrowthRule = {
  code: 'TRAFFIC_DROP',
  version: GROWTH_RULE_VERSION,
  insight_type: 'TRAFFIC',
  evaluate(input) {
    const { window_days, ratio_below } = GROWTH_THRESHOLDS.TRAFFIC_DROP;
    const points = input.daily_visits;
    if (points.length < window_days * 2) return [];
    const prior = points.slice(-window_days * 2, -window_days);
    const recent = points.slice(-window_days);
    const priorVisits = prior.reduce((sum, p) => sum + p.visits, 0);
    const recentVisits = recent.reduce((sum, p) => sum + p.visits, 0);
    if (priorVisits <= 0) return [];
    const ratio = recentVisits / priorVisits;
    if (!(ratio < ratio_below)) return [];
    const lastDay = recent[recent.length - 1]?.day ?? '';
    const firstDay = recent[0]?.day ?? '';
    return [
      {
        rule_code: 'TRAFFIC_DROP',
        rule_version: GROWTH_RULE_VERSION,
        insight_type: 'TRAFFIC',
        severity: 'HIGH',
        entity_type: 'TENANT',
        entity_id: input.tenant_id,
        title: `Traffic drop: visits fell to ${round4(ratio * 100)}% of the prior ${window_days}-day level`,
        summary: `Visits over ${firstDay}..${lastDay} totalled ${recentVisits}, versus ${priorVisits} in the preceding ${window_days} days (${round4(ratio * 100)}%).`,
        evidence: {
          rule: 'TRAFFIC_DROP',
          formula: 'sum(last window_days visits) / sum(prior window_days visits) < ratio_below',
          window_days,
          recent,
          prior,
          recent_visits: recentVisits,
          prior_visits: priorVisits,
          ratio: round4(ratio),
          ratio_below,
        },
        metric_snapshot: { recent_visits: recentVisits, prior_visits: priorVisits, ratio: round4(ratio) },
      },
    ];
  },
};

const failureRateHighRule: GrowthRule = {
  code: 'FAILURE_RATE_HIGH',
  version: GROWTH_RULE_VERSION,
  insight_type: 'RELIABILITY',
  evaluate(input) {
    const { window_days, min_distributions, rate_above } = GROWTH_THRESHOLDS.FAILURE_RATE_HIGH;
    const { total, succeeded, failed, dead_letter } = input.distributions_7d;
    if (!(total >= min_distributions)) return [];
    const failureCount = failed + dead_letter;
    const rate = failureCount / total;
    if (!(rate > rate_above)) return [];
    return [
      {
        rule_code: 'FAILURE_RATE_HIGH',
        rule_version: GROWTH_RULE_VERSION,
        insight_type: 'RELIABILITY',
        severity: 'HIGH',
        entity_type: 'TENANT',
        entity_id: input.tenant_id,
        title: `Distribution failure rate ${round4(rate * 100)}% over the last ${window_days} days`,
        summary: `${failureCount} of ${total} distributions created in the last ${window_days} days failed or dead-lettered (${round4(rate * 100)}%).`,
        evidence: {
          rule: 'FAILURE_RATE_HIGH',
          formula: '(failed + dead_letter) / total > rate_above AND total >= min_distributions',
          window_days,
          total,
          succeeded,
          failed,
          dead_letter,
          failure_rate: round4(rate),
          rate_above,
          min_distributions,
        },
        metric_snapshot: {
          total,
          succeeded,
          failed,
          dead_letter,
          failure_rate: round4(rate),
        },
      },
    ];
  },
};

export const GROWTH_RULES: readonly GrowthRule[] = [
  lowCtrRule,
  highPerformingAssetRule,
  channelUnderperformingRule,
  trafficDropRule,
  failureRateHighRule,
];

/** Rule catalog metadata (for docs, recompute response and audit). */
export function growthRuleCatalog(): Array<{
  code: string;
  version: string;
  insight_type: GrowthInsightType;
  thresholds: Record<string, number>;
}> {
  return GROWTH_RULES.map((rule) => ({
    code: rule.code,
    version: rule.version,
    insight_type: rule.insight_type,
    thresholds: { ...GROWTH_THRESHOLDS[rule.code as keyof typeof GROWTH_THRESHOLDS] },
  }));
}

/** Evaluate every rule in a fixed order and return the combined findings. */
export function evaluateGrowthRules(input: GrowthRuleInput): GrowthFinding[] {
  const findings: GrowthFinding[] = [];
  for (const rule of GROWTH_RULES) {
    findings.push(...rule.evaluate(input));
  }
  return findings;
}
