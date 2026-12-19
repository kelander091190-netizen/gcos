import { Injectable } from '@nestjs/common';
import { opsInvalidInput } from '../ops.errors';

/**
 * ADM-005 — internal risk rules / scoring and review queue.
 * Scores are deterministic, explainable and review-only: no account action,
 * no external blocklist, no auto-enforcement is performed.
 */
export const RISK_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

export interface RiskSignals {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly disputeCount?: number;
  readonly slaBreachCount?: number;
  readonly outboxDeadLetterCount?: number;
  readonly merchantRiskBand?: 'LOW' | 'MEDIUM' | 'HIGH';
  readonly identityVerified?: boolean;
}

export interface RiskScore {
  readonly score: number;
  readonly severity: RiskSeverity;
  readonly reasons: readonly string[];
  readonly decision: 'INTERNAL_REVIEW_ONLY';
  readonly externalAction: 'NONE';
}

const BAND_POINTS: Readonly<Record<string, number>> = Object.freeze({
  LOW: 0,
  MEDIUM: 10,
  HIGH: 25,
});

export function scoreRisk(input: RiskSignals): RiskScore {
  if (!/^[A-Za-z0-9_.:-]{2,64}$/.test(input.subjectType)) throw opsInvalidInput('主体类型非法');
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(input.subjectId)) throw opsInvalidInput('主体 ID 非法');
  const reasons: string[] = [];
  let score = 0;
  if ((input.disputeCount ?? 0) >= 3) {
    score += 30;
    reasons.push('DISPUTES_GE_3');
  }
  if ((input.slaBreachCount ?? 0) > 0) {
    score += 20;
    reasons.push('SLA_BREACH');
  }
  if ((input.outboxDeadLetterCount ?? 0) > 0) {
    score += 15;
    reasons.push('OUTBOX_DEAD_LETTER');
  }
  const band = BAND_POINTS[input.merchantRiskBand ?? 'LOW'] ?? 0;
  if (band > 0) {
    score += band;
    reasons.push(`MERCHANT_BAND_${input.merchantRiskBand!.toUpperCase()}`);
  }
  if (input.identityVerified === false) {
    score += 20;
    reasons.push('IDENTITY_NOT_VERIFIED');
  }
  const severity: RiskSeverity =
    score >= 70 ? 'CRITICAL' : score >= 45 ? 'HIGH' : score >= 20 ? 'MEDIUM' : 'LOW';
  return { score, severity, reasons, decision: 'INTERNAL_REVIEW_ONLY', externalAction: 'NONE' };
}

export interface RiskQueueItem extends RiskScore {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly queuedAt: string;
}

@Injectable()
export class RiskQueueService {
  private readonly items = new Map<string, RiskQueueItem>();

  enqueue(input: RiskSignals): RiskQueueItem {
    const key = `${input.subjectType}:${input.subjectId}`;
    const existing = this.items.get(key);
    if (existing) return existing;
    const item: RiskQueueItem = {
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      ...scoreRisk(input),
      queuedAt: new Date().toISOString(),
    };
    this.items.set(key, item);
    return item;
  }

  list(filter?: { severity?: string; limit?: number }): readonly RiskQueueItem[] {
    const limit = Math.min(200, Math.max(1, Math.floor(filter?.limit ?? 100)));
    return [...this.items.values()]
      .filter((item) => !filter?.severity || item.severity === filter.severity)
      .sort((a, b) => b.score - a.score || a.queuedAt.localeCompare(b.queuedAt))
      .slice(0, limit);
  }
}
