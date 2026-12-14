import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNT_LIFECYCLE_STATES, type AccountLifecycleState } from './account-lifecycle';

const SRC = readFileSync(join(__dirname, 'account-lifecycle.ts'), 'utf-8');

describe('Phase 6 D-5 lifecycle safety invariants (static)', () => {
  it('declares the full approved state machine', () => {
    expect(ACCOUNT_LIFECYCLE_STATES).toEqual([
      'ACTIVE',
      'EXPORT_REQUESTED',
      'CLOSURE_REQUESTED',
      'VERIFIED',
      'GRACE',
      'CLOSED',
      'RETAINED',
      'PURGED_ELIGIBLE',
    ] as readonly AccountLifecycleState[]);
  });

  it('never issues permanent deletion SQL or destructive DML', () => {
    // The lifecycle foundation manages request state only. No TRUNCATE,
    // DROP, hard DELETE, or physical file removal is permitted in this scope.
    expect(SRC).not.toMatch(/\bTRUNCATE\b/i);
    expect(SRC).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(SRC).not.toMatch(/unlink|rmSync/i);
    expect(SRC).not.toMatch(/DELETE\s+FROM/i);
  });

  it('hard-codes permanentDeleteAllowed to false', () => {
    expect(SRC).toContain('permanentDeleteAllowed: false');
    expect(SRC).not.toMatch(/permanentDeleteAllowed:\s*true/);
  });

  it('does not assert any statutory retention period', () => {
    // Retention basis is caller-supplied text; no day/month/year constant is
    // interpreted as a legal deadline by this service.
    expect(SRC).not.toMatch(/30\s*\*\s*24\s*\*\s*60/i);
    expect(SRC).not.toMatch(/legal_deadline|RETENTION_DAYS|STATUTORY_MONTHS/i);
  });
});
