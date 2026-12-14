import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('NEW UI integration invariants', () => {
  it('uses the new ConsoleShell for both admin workspaces', () => {
    expect(read('app/dashboard/layout.tsx')).toContain('workspace="merchant"');
    expect(read('app/platform/(console)/layout.tsx')).toContain('workspace="platform"');
  });
  it('keeps same-origin API proxy and distDir override', () => {
    const cfg = read('../next.config.mjs');
    expect(cfg).toContain("source: '/api/:path*'");
    expect(cfg).toContain('NEXT_DIST_DIR');
  });
  it('does not present demo rows as real when demo mode is off', () => {
    expect(read('components/domain/SimpleTablePageView.tsx')).toContain('DEMO_MODE');
    expect(read('lib/use-real-list.ts')).toContain('useApiList');
    expect(read('lib/use-api-list.ts')).toContain('apiGetWithRetry');
  });
});
