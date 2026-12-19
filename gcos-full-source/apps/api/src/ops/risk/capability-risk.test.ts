import { describe, expect, it } from 'vitest';
import { CapabilityRegistryService } from '../capability/capability-registry.service';
import { RiskQueueService, scoreRisk } from './risk-rule.service';

describe('ADM-003 internal capability registry', () => {
  it('never invents a compliance conclusion or FX rate', () => {
    const registry = new CapabilityRegistryService();
    const policy = registry.country('cn')!;
    expect(policy).toMatchObject({
      country: 'CN',
      region: 'APAC',
      decisionStatus: 'PENDING_BUSINESS_DECISION',
      complianceConclusion: 'NOT_ASSESSED',
      fxRate: null,
    });
    expect(policy.capabilities.every((c) => c.decision === 'INTERNAL_DISABLED')).toBe(true);
    expect(registry.country('XX')).toBeNull();
    const updated = registry.setCapability({
      country: 'SG',
      capability: 'FX_QUOTE',
      decision: 'INTERNAL_ENABLED',
    });
    expect(updated.decision).toBe('INTERNAL_ENABLED');
    // Enabling is an internal decision record only; FX remains null.
    expect(registry.country('SG')!.fxRate).toBeNull();
  });
});

describe('ADM-005 internal risk rules and queue', () => {
  it('scores deterministically with explainable reasons and no enforcement', () => {
    const low = scoreRisk({ subjectType: 'MERCHANT', subjectId: 'm1' });
    expect(low).toMatchObject({ score: 0, severity: 'LOW', decision: 'INTERNAL_REVIEW_ONLY', externalAction: 'NONE' });
    const high = scoreRisk({
      subjectType: 'MERCHANT',
      subjectId: 'm2',
      disputeCount: 3,
      slaBreachCount: 1,
      outboxDeadLetterCount: 1,
      merchantRiskBand: 'HIGH',
      identityVerified: false,
    });
    expect(high.score).toBe(110);
    expect(high.severity).toBe('CRITICAL');
    expect(high.reasons).toContain('DISPUTES_GE_3');
    expect(high.externalAction).toBe('NONE');
  });

  it('keeps a bounded review queue sorted by score and deduped', () => {
    const queue = new RiskQueueService();
    queue.enqueue({ subjectType: 'MERCHANT', subjectId: 'm1', disputeCount: 3 });
    queue.enqueue({ subjectType: 'MERCHANT', subjectId: 'm2', slaBreachCount: 1 });
    queue.enqueue({ subjectType: 'MERCHANT', subjectId: 'm1', disputeCount: 9 });
    expect(queue.list()).toHaveLength(2);
    expect(queue.list()[0].subjectId).toBe('m1');
    expect(queue.list({ severity: 'LOW' })).toHaveLength(0);
  });
});
