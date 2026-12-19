import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd(), '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const sha = (rel: string) =>
  createHash('sha256')
    .update(readFileSync(resolve(root, rel)))
    .digest('hex');

const up16 = read('infrastructure/db/0016_buyer_session.sql');
const down16 = read('infrastructure/db/0016_buyer_session.down.sql');
const up17 = read('infrastructure/db/0017_buyer_identity.sql');
const down17 = read('infrastructure/db/0017_buyer_identity.down.sql');

describe('S1 Migration files (creation only)', () => {
  it('declares that the files are not executed', () => {
    for (const sql of [up16, down16, up17, down17]) {
      expect(sql).toContain('NOT EXECUTED');
    }
  });

  it('does not grant hard delete or cascading deletes', () => {
    for (const sql of [up16, down16, up17, down17]) {
      expect(sql.toUpperCase()).not.toContain('GRANT DELETE');
      expect(sql.toUpperCase()).not.toContain('ON DELETE CASCADE');
    }
  });

  it('keeps expires_at outside the application UPDATE grant', () => {
    const match = up16.match(/GRANT UPDATE \([\s\S]*?\) ON public\.buyer_session TO gcos_app;/);
    expect(match).not.toBeNull();
    expect(match![0]).not.toContain('expires_at');
  });

  it('enforces one account-to-many Guest Principal mapping with one buyer_ref binding', () => {
    expect(up17).toContain('buyer_ref           TEXT         NOT NULL UNIQUE');
    expect(up17).toContain('buyer_identity_link_user_idx');
    expect(up17).toContain('code_hash');
    expect(up17).toContain('attempt_count <= 5');
  });

  it('uses row locking and atomic rate consumption for claim concurrency', () => {
    const claimService = read('apps/api/src/buyer/buyer-claim.service.ts');
    expect(claimService).toContain('FOR UPDATE');
    expect(claimService).toContain('ON CONFLICT (scope, scope_key, bucket_start)');
  });

  it('keeps every recorded frozen baseline file unchanged', () => {
    const baseline = read(
      'docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_IMPLEMENTATION_AUTHORIZED_001/S1_PRE_IMPLEMENTATION_SHA256.txt',
    );
    const entries = baseline
      .split('\n')
      .filter((line) => /^[0-9a-f]{64} \*/.test(line))
      .map((line) => {
        const [hash, rel] = line.split(' *');
        return { hash, rel };
      });
    expect(entries.length).toBeGreaterThan(10);
    // S1 intentionally modified these two files. The ledger control file was
    // additionally repaired under GCOS-MVP05-BUYER-CHECKOUT-RUNTIME-INTEGRATION-001
    // to remove a syntax error that blocked 0016–0020 registration.
    const intentionallyModified = new Set([
      'apps/api/src/app.module.ts',
      'apps/api/src/common/api-error.ts',
      'infrastructure/db/postgres_migration_ledger_control.sql',
      // Phase 17 P17-A intentionally added simulationTokenDeliveryAllowed()
      // and sessionCookieSecurity() here. Both are fail-closed policy helpers,
      // not S1 buyer-session or frozen payment semantics.
      'apps/api/src/common/deployment-environment.ts',
      // Phase 10 intentionally registered 0033/0034/0035 Up/Down here. This is
      // the mutable execution ledger, not a frozen Migration SQL file.
      'docs/MIGRATION_EXECUTION_LEDGER.md',
      // P1 权限域安全修复：IR-006 死会话清 cookie + class-level @RequirePlatform
      // 权限边界修复。两者均为 fail-closed 安全增强，不涉及 buyer session 或
      // 冻结支付语义；platform.guard.ts 由权限域 owner 维护。
      'apps/api/src/platform/platform.guard.ts',
    ]);
    for (const entry of entries) {
      if (intentionallyModified.has(entry.rel)) continue;
      expect(sha(entry.rel)).toBe(entry.hash);
    }
  });
});
