/**
 * SEC-001 - SDL gate rule catalog and pure scanner.
 *
 * The executable gate is scripts/gcos_internal_closure_sec_sdl_gate.mjs; it
 * reads this same catalog contract (rule ids) and runs typecheck, lint, focused
 * tests and static scans. This module is the in-process half used by unit tests
 * so the rule set cannot silently rot.
 */

export type SdlSeverity = 'ERROR' | 'WARN';

export interface SdlRule {
  readonly id: string;
  readonly description: string;
  readonly pattern: RegExp;
  readonly severity: SdlSeverity;
  readonly excludeSuffix?: string;
}

export interface SdlFinding {
  readonly ruleId: string;
  readonly severity: SdlSeverity;
  readonly message: string;
}

export const SDL_GATE_RULES: readonly SdlRule[] = [
  {
    id: 'SEC001-DYNAMIC-EVAL',
    description: 'eval()/new Function() on runtime data is forbidden',
    pattern: /\beval\s*\(|\bnew\s+Function\s*\(/,
    severity: 'ERROR',
  },
  {
    id: 'SEC001-SHELL-EXEC',
    description: 'child_process exec/spawn must not be used in API source',
    pattern: /\b(?:exec|execSync|spawn|spawnSync)\s*\(/,
    severity: 'ERROR',
  },
  {
    id: 'SEC001-HARDCODED-SECRET',
    description: 'hard-coded credential literals are forbidden outside tests',
    pattern: /(?:password|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"][^'"]{8,}['"]/i,
    severity: 'ERROR',
    excludeSuffix: '.test.ts',
  },
  {
    id: 'SEC003-RAW-HTML',
    description: 'direct innerHTML assignment / dangerouslySetInnerHTML is forbidden',
    pattern: /\.innerHTML\s*=|dangerouslySetInnerHTML/,
    severity: 'ERROR',
  },
  {
    id: 'SEC003-UNBOUNDED-FETCH',
    description: 'fetch() must not take a raw request value as its URL',
    pattern: /\bfetch\s*\(\s*(?:req\.|request\.|[A-Za-z_$][\w$]*\.(?:body|query|params))/,
    severity: 'ERROR',
  },
  {
    id: 'SEC001-READALL-POLICY',
    description: 'new migrations must not add SELECT USING (true) read-all policies',
    pattern: /\bFOR\s+SELECT\s+USING\s*\(\s*true\s*\)/i,
    severity: 'ERROR',
  },
];

export const SDL_GATE_RULE_IDS: readonly string[] = SDL_GATE_RULES.map((r) => r.id);

export interface SdlScanTarget {
  readonly path: string;
  readonly content: string;
}

/** Scan a set of files; returns every rule hit. Pure and deterministic. */
export function scanSdlTargets(targets: readonly SdlScanTarget[]): SdlFinding[] {
  const findings: SdlFinding[] = [];
  for (const target of targets) {
    for (const rule of SDL_GATE_RULES) {
      if (rule.excludeSuffix && target.path.endsWith(rule.excludeSuffix)) continue;
      if (rule.pattern.test(target.content)) {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          message: `${target.path}: ${rule.description}`,
        });
      }
    }
  }
  return findings;
}

export function assertSdlGate(targets: readonly SdlScanTarget[]): void {
  const blocking = scanSdlTargets(targets).filter((f) => f.severity === 'ERROR');
  if (blocking.length > 0) {
    throw new Error(`SDL_GATE_BLOCKED: ${blocking.map((f) => f.ruleId).join(',')}`);
  }
}
