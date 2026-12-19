import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const webFiles = [
  'src/lib/fact-mode-label.ts',
  'src/lib/reconciliation-api.ts',
  'src/app/platform/reconciliation/page.tsx',
].map((relative) => ({
  name: relative,
  content: readFileSync(resolve(process.cwd(), relative), 'utf8'),
}));

const apiObservationDir = resolve(process.cwd(), '../api/src/financial-ledger/observation');
const apiFiles = readdirSync(apiObservationDir)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => ({ name, content: readFileSync(resolve(apiObservationDir, name), 'utf8') }));

const all = [...webFiles, ...apiFiles];

describe('Reconciliation static boundaries', () => {
  it('never mentions spendable-funds or write vocabulary', () => {
    for (const file of all) {
      expect(file.content, file.name).not.toMatch(/\b(wallet|balance|payout|posting)\b/i);
      expect(file.content, file.name).not.toMatch(/真实|REAL/i);
    }
  });

  it('keeps explicit fact modes on the workbench and in the client', () => {
    const client =
      webFiles.find((file) => file.name.endsWith('reconciliation-api.ts'))?.content ?? '';
    const labels = webFiles.find((file) => file.name.endsWith('fact-mode-label.ts'))?.content ?? '';
    const page = webFiles.find((file) => file.name.includes('page.tsx'))?.content ?? '';
    for (const mode of ['SIMULATED_MOCK_ONLY', 'OBSERVATION_ONLY', 'UNVERIFIED']) {
      expect(labels).toContain(mode);
    }
    expect(client).toContain('FactMode');
    expect(page).toContain('FACT_MODE_ORDER');
    expect(page).toContain('factMode');
  });

  it('exposes only read paths in the reconciliation client', () => {
    const client =
      webFiles.find((file) => file.name.endsWith('reconciliation-api.ts'))?.content ?? '';
    expect(client).toContain("'/platform/reconciliation'");
    expect(client).toContain("'/platform/financial-observation'");
    expect(client).not.toMatch(/method:\s*'(POST|PUT|PATCH|DELETE)'/i);
  });
});
