import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../../../..');
const store = readFileSync(
  path.join(repoRoot, 'apps/api/src/ops/persistence/postgres-ops-store.ts'),
  'utf8',
);

describe('Phase 9 API pre-commit fault hook', () => {
  it('is inert unless explicitly enabled', () => {
    expect(store).toContain("process.env.GCOS_P9_API_FAULT_HOOK !== 'PRE_COMMIT'");
  });

  it('does not alter transaction boundaries or commit semantics', () => {
    expect(store).toContain("await client.query('BEGIN')");
    // Phase 14: three atomic write paths (createDispute, createTicket, and the
    // shared atomicMutation for non-create ops) each have exactly one COMMIT
    // guarded by the same pre-commit fault hook. The 4th COMMIT belongs to the
    // read-only readDispute(actor) context transaction (no writes, no hook).
    expect((store.match(/await client\.query\('COMMIT'\)/g) ?? []).length).toBe(4);
    expect((store.match(/await this\.preCommitFaultHook\(\)/g) ?? []).length).toBe(3);
    expect((store.match(/await this\.postCommitFaultHook\(\)/g) ?? []).length).toBe(3);
    expect(store.indexOf('await this.preCommitFaultHook();')).toBeLessThan(
      store.indexOf("await client.query('COMMIT');"),
    );
  });

  it('cannot inject SQL or business data', () => {
    expect(store).toContain('appendFileSync');
    expect(store).not.toContain('client.query(signal');
    expect(store).not.toContain('client.query(pause');
  });
});
