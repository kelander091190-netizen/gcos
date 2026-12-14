import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * P4 fix: nest build's `deleteOutDir: true` invokes the environment's
 * safe-delete tool, which timed out (genie-trash ETIMEDOUT) and broke the
 * OFFICIAL build (GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2). TypeScript's
 * incremental emit overwrites changed outputs; stale files from deleted
 * sources are non-executable redundancy, not a correctness risk, because
 * `start` uses `node dist/main.js` and Nest's module graph is regenerated.
 */
describe('Phase-2 P4 official build configuration', () => {
  it('keeps deleteOutDir=false so the official nest build does not invoke safe-delete', () => {
    const raw = readFileSync(resolve(__dirname, '../../nest-cli.json'), 'utf8');
    const cfg = JSON.parse(raw) as { compilerOptions?: { deleteOutDir?: boolean } };
    expect(cfg.compilerOptions?.deleteOutDir).toBe(false);
  });

  it('still declares the official build command as nest build', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.build).toBe('nest build');
  });
});
