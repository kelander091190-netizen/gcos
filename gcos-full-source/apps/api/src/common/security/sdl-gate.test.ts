import { describe, expect, it } from 'vitest';
import { SDL_GATE_RULE_IDS, assertSdlGate, scanSdlTargets } from './sdl-gate';

describe('SEC-001 SDL gate rule catalog', () => {
  it('covers all internal-closure security rule families', () => {
    expect(SDL_GATE_RULE_IDS).toEqual(
      expect.arrayContaining([
        'SEC001-DYNAMIC-EVAL',
        'SEC001-SHELL-EXEC',
        'SEC001-HARDCODED-SECRET',
        'SEC001-READALL-POLICY',
        'SEC003-RAW-HTML',
        'SEC003-UNBOUNDED-FETCH',
      ]),
    );
  });

  it('detects forbidden patterns with file path context', () => {
    const findings = scanSdlTargets([
      { path: 'apps/api/src/a.ts', content: 'const x = eval(userInput);' },
      { path: 'infrastructure/db/0099_new.sql', content: 'CREATE POLICY p ON t FOR SELECT USING (true);' },
      { path: 'apps/api/src/clean.ts', content: 'const y = 1;' },
    ]);
    expect(findings.map((f) => f.ruleId).sort()).toEqual(['SEC001-DYNAMIC-EVAL', 'SEC001-READALL-POLICY']);
    expect(findings[0].message).toContain('apps/api/src/a.ts');
  });

  it('excludes test files from the hard-coded-secret rule', () => {
    const findings = scanSdlTargets([
      { path: 'src/thing.test.ts', content: "const password = 'not-a-real-secret';" },
    ]);
    expect(findings).toEqual([]);
  });

  it('blocks on ERROR findings and passes clean inputs', () => {
    expect(() => assertSdlGate([{ path: 'src/x.ts', content: 'spawn(cmd);' }])).toThrow('SDL_GATE_BLOCKED');
    expect(() => assertSdlGate([{ path: 'src/x.ts', content: 'export const ok = true;' }])).not.toThrow();
  });
});
