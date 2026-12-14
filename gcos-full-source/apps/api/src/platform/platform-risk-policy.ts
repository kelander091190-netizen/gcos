/**
 * Phase 21B+22 Workstream C — deterministic platform risk scoring and SLA
 * escalation policy (pure domain, no I/O).
 *
 * This module consumes the already-authoritative risk items produced by
 * PlatformOperationsService.risk() and the OPERATIONAL timestamps of Tickets /
 * Disputes. It assigns a bounded severity and an explicit SLA state. It does
 * NOT contact a Provider, move money, change a tenant status, or mutate any
 * dispute/ticket: escalation output is advisory input for an operator and must
 * be acted upon through the existing permission-gated Ops commands.
 *
 * All thresholds are explicit constants so the behavior is auditable.
 */

export type RiskKind =
  'REFUND_UNKNOWN' | 'REFUND_LEDGER_REVIEW' | 'ORDER_ENTITLEMENT_MISSING' | 'MERCHANT_SUSPENDED';

export interface RiskInput {
  kind: RiskKind;
  tenant_id: string;
  reference: string;
}

export type RiskSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface ScoredRisk extends RiskInput {
  severity: RiskSeverity;
  weight: number;
  reason: string;
}

export interface SlaInput {
  id: string;
  kind: 'TICKET' | 'DISPUTE';
  status: string;
  openedAt: string;
  updatedAt: string;
}

export type SlaState = 'NONE' | 'ON_TRACK' | 'DUE_SOON' | 'BREACHED';

export interface SlaAssessment {
  id: string;
  kind: 'TICKET' | 'DISPUTE';
  severity: RiskSeverity;
  state: SlaState;
  dueAt: string;
  reason: string;
}

const RISK_WEIGHT: Readonly<Record<RiskKind, number>> = {
  MERCHANT_SUSPENDED: 40,
  REFUND_UNKNOWN: 30,
  REFUND_LEDGER_REVIEW: 20,
  ORDER_ENTITLEMENT_MISSING: 15,
};

const RISK_REASON: Readonly<Record<RiskKind, string>> = {
  MERCHANT_SUSPENDED: 'Tenant suspended by platform control',
  REFUND_UNKNOWN: 'Refund/provider state requires authoritative resolution',
  REFUND_LEDGER_REVIEW: 'Refund ledger observation needs review',
  ORDER_ENTITLEMENT_MISSING: 'Paid order lacks active delivery entitlement',
};

/** SLA clock in hours by severity, with a due-soon warning window. */
const SLA_HOURS: Readonly<Record<RiskSeverity, number>> = {
  LOW: 72,
  MEDIUM: 48,
  HIGH: 24,
  CRITICAL: 8,
};
const DUE_SOON_WINDOW_HOURS = 4;
const HOUR_MS = 60 * 60 * 1000;

const TERMINAL = new Set(['RESOLVED', 'CLOSED', 'CANCELLED']);

function severityFor(weight: number): RiskSeverity {
  if (weight >= 60) return 'CRITICAL';
  if (weight >= 40) return 'HIGH';
  if (weight >= 20) return 'MEDIUM';
  return 'LOW';
}

/**
 * Aggregate risk items per tenant: weights sum within a tenant so multiple
 * simultaneous issues escalate that tenant. Items are returned unchanged plus
 * severity/weight/reason; ordering is by descending tenant weight then id.
 */
export function scoreRisks(items: readonly RiskInput[]): ScoredRisk[] {
  const byTenant = new Map<string, number>();
  for (const item of items) {
    byTenant.set(
      item.tenant_id,
      (byTenant.get(item.tenant_id) ?? 0) + (RISK_WEIGHT[item.kind] ?? 0),
    );
  }
  const scored = items.map((item) => {
    const weight = RISK_WEIGHT[item.kind] ?? 0;
    return {
      ...item,
      weight,
      severity: severityFor(byTenant.get(item.tenant_id) ?? 0),
      reason: RISK_REASON[item.kind] ?? 'Unclassified risk',
    };
  });
  return scored.sort(
    (a, b) =>
      (byTenant.get(b.tenant_id) ?? 0) - (byTenant.get(a.tenant_id) ?? 0) ||
      String(a.reference).localeCompare(String(b.reference)),
  );
}

/**
 * Assess SLA state for a ticket/dispute at the given evaluation time.
 * The clock starts at `openedAt` (absolute), is never extended by `updatedAt`,
 * and is suppressed for terminal states. Malformed timestamps fail closed to
 * BREACHED with an explicit reason rather than silently ON_TRACK.
 */
export function assessSla(input: SlaInput, severity: RiskSeverity, nowMs: number): SlaAssessment {
  const opened = Date.parse(input.openedAt);
  const due = Number.isNaN(opened) ? nowMs : opened + SLA_HOURS[severity] * HOUR_MS;
  if (TERMINAL.has(String(input.status).toUpperCase())) {
    return {
      id: input.id,
      kind: input.kind,
      severity,
      state: 'NONE',
      dueAt: new Date(due).toISOString(),
      reason: 'Terminal state: SLA clock stopped',
    };
  }
  if (Number.isNaN(opened)) {
    return {
      id: input.id,
      kind: input.kind,
      severity,
      state: 'BREACHED',
      dueAt: new Date(nowMs).toISOString(),
      reason: 'Unparseable openedAt fails closed to BREACHED',
    };
  }
  const remaining = due - nowMs;
  const state: SlaState =
    remaining < 0
      ? 'BREACHED'
      : remaining <= DUE_SOON_WINDOW_HOURS * HOUR_MS
        ? 'DUE_SOON'
        : 'ON_TRACK';
  return {
    id: input.id,
    kind: input.kind,
    severity,
    state,
    dueAt: new Date(due).toISOString(),
    reason: `${input.kind} ${severity} SLA ${SLA_HOURS[severity]}h from openedAt`,
  };
}
