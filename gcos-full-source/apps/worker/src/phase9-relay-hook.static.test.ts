import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = [
  path.resolve(process.cwd(), '../..'),
  path.resolve(process.cwd(), '../../..'),
  path.resolve(__dirname, '../../../../..'),
  path.resolve(__dirname, '../../../..'),
].find((candidate) => existsSync(path.join(candidate, 'apps/worker/src/main.ts')))!;
const main = readFileSync(path.join(repoRoot, 'apps/worker/src/main.ts'), 'utf8');
const relay = readFileSync(
  path.join(repoRoot, 'apps/worker/src/postgres-outbox-source.ts'),
  'utf8',
);

describe('Phase 9 worker fault hooks', () => {
  it('keeps the 60s schedule by default', () => {
    expect(main).toContain("process.env.GCOS_P9_RELAY_INTERVAL_MS ?? '0'");
    expect(main).toContain('interval > 0 ? interval : undefined');
  });

  it('keeps process fault hooks inert by default', () => {
    expect(relay).toContain('GCOS_P9_FAULT_HOOK !== stage');
    expect(relay).toContain("'AFTER_CLAIM'");
    expect(relay).toContain("'AFTER_DELIVER_BEFORE_MARK'");
  });

  it('does not change claim/mark SQL or delivery semantics', () => {
    expect(relay).toContain('public.gcos_ops_outbox_claim($1, $2, $3, $4)');
    expect(relay).toContain('public.gcos_ops_outbox_mark(');
    expect(relay).toContain('await this.mark(entry.id, result, error)');
    expect(relay).not.toContain('this.faultHook();');
  });
});
