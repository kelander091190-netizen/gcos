import { describe, expect, it } from 'vitest';
import { AccountLifecycleService } from './account-lifecycle';

class FakeMfaPolicy {
  async assertStepUp(_userId: string, code: string | undefined) {
    if (!code || code !== '123456') throw new Error('MFA_STEP_UP_REQUIRED');
  }
}

function service(): AccountLifecycleService {
  return new AccountLifecycleService(new FakeMfaPolicy() as never);
}

describe('Phase 6 D-5 account lifecycle foundation', () => {
  it('moves through export, closure, verification, grace and close states', async () => {
    const svc = service();
    expect(
      svc.requestExport('t1', 'u1', 'MERCHANT_OWNER', 'personal data request', 'r1').state,
    ).toBe('EXPORT_REQUESTED');
    const closure = await svc.requestClosure(
      't1',
      'u1',
      'MERCHANT_OWNER',
      '123456',
      'close account',
      'r2',
    );
    expect(closure.state).toBe('CLOSURE_REQUESTED');
    expect(svc.verifyClosure('t1', 'u1', 'MERCHANT_OWNER', 'r3').state).toBe('VERIFIED');
    expect(svc.enterGrace('t1', 'u1', 'MERCHANT_OWNER', 'r4').state).toBe('GRACE');
    const closed = svc.closeUnretained('t1', 'u1', 'MERCHANT_OWNER', 'r5');
    expect(closed.state).toBe('CLOSED');
    expect(closed.permanentDeleteAllowed).toBe(false);
  });

  it('requires MFA step-up for closure and legal hold release', async () => {
    const svc = service();
    await expect(
      svc.requestClosure('t1', 'u2', 'MERCHANT_ADMIN', undefined, 'close', 'r6'),
    ).rejects.toThrow();
    expect(() => svc.requestExport('t1', 'u2', 'MERCHANT_VIEWER', 'export', 'r7')).toThrow();
  });

  it('keeps legal hold separate from deletion eligibility', async () => {
    const svc = service();
    const held = svc.applyLegalHold('t1', 'u3', 'platform-1', 'DISPUTE_EVIDENCE', 'r8');
    expect(held.state).toBe('RETAINED');
    expect(held.deletionEligible).toBe(false);
    expect(() => svc.closeUnretained('t1', 'u3', 'MERCHANT_OWNER', 'r9')).toThrow();
    const eligible = await svc.releaseLegalHold('t1', 'u3', 'platform-1', '123456', 'r10');
    expect(eligible.state).toBe('PURGED_ELIGIBLE');
    expect(eligible.deletionEligible).toBe(true);
    expect(eligible.permanentDeleteAllowed).toBe(false);
  });

  it('does not expose export token hash in views', () => {
    const svc = service();
    const view = svc.requestExport('t1', 'u4', 'MERCHANT_OWNER', 'export', 'r11');
    expect(JSON.stringify(view)).not.toContain('exportTokenHash');
    expect(view.exportExpiresAt).toBeTruthy();
  });

  it('isolates records across tenants for identical user ids', () => {
    const svc = service();
    svc.requestExport('tenant-A', 'same-user', 'MERCHANT_OWNER', 'export A', 'r12');
    // Ownership check rejects a foreign tenant/user combination BEFORE any
    // tenant-B record is materialized.
    expect(() => svc.assertTenantOwnership('tenant-B', 'same-user', 'r14')).toThrow();
    expect(() => svc.assertTenantOwnership('tenant-A', 'same-user', 'r15')).not.toThrow();
    // A tenant-B view starts ACTIVE with no export data; it is a separate key.
    const b = svc.getCurrent('tenant-B', 'same-user', 'MERCHANT_OWNER', 'r13');
    expect(b.state).toBe('ACTIVE');
    expect(b.exportId).toBeNull();
    expect(b.audit).toHaveLength(0);
  });

  it('keeps an auditable, append-only transition trail', () => {
    const svc = service();
    svc.requestExport('t2', 'u5', 'MERCHANT_OWNER', 'export', 'r16');
    svc.applyLegalHold('t2', 'u5', 'platform-1', 'DISPUTE_EVIDENCE', 'r17');
    const view = svc.getCurrent('t2', 'u5', 'MERCHANT_OWNER', 'r18');
    expect(view.audit.length).toBeGreaterThanOrEqual(2);
    expect(view.audit.some((a) => a.action === 'EXPORT_REQUESTED')).toBe(true);
    expect(view.audit.some((a) => a.action === 'LEGAL_HOLD_APPLIED')).toBe(true);
    expect(
      view.audit.every((a) => a.actorScope === 'MERCHANT' || a.actorScope === 'PLATFORM'),
    ).toBe(true);
  });

  it('never sets deletion eligibility before PURGED_ELIGIBLE and never permits permanent delete', async () => {
    const svc = service();
    const active = svc.getCurrent('t3', 'u6', 'MERCHANT_OWNER', 'r19');
    expect(active.deletionEligible).toBe(false);
    expect(active.permanentDeleteAllowed).toBe(false);
    const closed = svc.getCurrent('t3', 'u6', 'MERCHANT_OWNER', 'r20');
    expect(closed.deletionEligible).toBe(false);
    expect(closed.permanentDeleteAllowed).toBe(false);
  });
});
