#!/usr/bin/env node
/**
 * GCOS internal-closure SEC-001 executable SDL gate.
 * Mirrors SDL_GATE_RULES from apps/api/src/common/security/sdl-gate.ts.
 * Default: static scan only (fast). Use --full to also run typecheck, lint and
 * the targeted security test files. NEVER connects to any database/DSN.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const WS = resolve(process.argv[2] ?? '/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127');
const FULL = process.argv.includes('--full');

const RULES = [
  { id: 'SEC001-DYNAMIC-EVAL', re: /\beval\s*\(|\bnew\s+Function\s*\(/ },
  { id: 'SEC001-SHELL-EXEC', re: /\b(?:exec|execSync|spawn|spawnSync)\s*\(/ },
  { id: 'SEC001-HARDCODED-SECRET', re: /(?:password|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"][^'"]{8,}['"]/i },
  { id: 'SEC003-RAW-HTML', re: /\.innerHTML\s*=|dangerouslySetInnerHTML/ },
  { id: 'SEC003-UNBOUNDED-FETCH', re: /\bfetch\s*\(\s*(?:req\.|request\.|[A-Za-z_$][\w$]*\.(?:body|query|params))/ },
  { id: 'SEC001-READALL-POLICY', re: /\bFOR\s+SELECT\s+USING\s*\(\s*true\s*\)/i },
];
// The gate implementation and its unit tests legitimately contain the pattern
// strings; they are not production targets. Down migrations restore legacy
// USING(true) by contract and are scanned separately for that explicit reason.
const SKIP_FILES = new Set(['sdl-gate.ts', 'sdl-gate.test.ts', 'gcos_internal_closure_sec_sdl_gate.mjs']);

function listFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, out);
    else if (/\.(ts|mjs|sql|sh)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const TARGET_DIRS = [
  join(WS, 'apps/api/src/common/security'),
  join(WS, 'apps/api/src/audit'),
  join(WS, 'tests/integration/security'),
];
const targets = [];
for (const dir of TARGET_DIRS) {
  try { targets.push(...listFiles(dir)); } catch { /* dir may not exist yet */ }
}
const dbBoundary = join(WS, 'apps/api/src/db/tenant-context-boundary.ts');
try { readFileSync(dbBoundary); targets.push(dbBoundary); } catch { /* optional */ }
const dbDir = join(WS, 'infrastructure/db');
for (const f of readdirSync(dbDir)) {
  if (/^00(6[7-9]|7[0-9])_internal_closure_/.test(f) && f.endsWith('.sql')) targets.push(join(dbDir, f));
}
for (const f of readdirSync(join(WS, 'scripts'))) {
  if (/^gcos_internal_closure_sec_/.test(f) && /\.(mjs|sh)$/.test(f)) targets.push(join(WS, 'scripts', f));
}

let findings = 0;
console.log(`SDL_GATE targets=${targets.length} rules=${RULES.length}`);
for (const file of targets) {
  const rel = file.slice(WS.length + 1);
  const base = rel.slice(rel.lastIndexOf(/[\\/]/.test(rel) ? '\\' : '/') + 1);
  if (SKIP_FILES.has(base)) continue;
  if (base.endsWith('.test.ts') || base.endsWith('.down.sql')) continue;
  const raw = readFileSync(file, 'utf8');
  // Strip SQL line comments so documented "before" states are not findings.
  const content = file.endsWith('.sql') ? raw.replace(/--[^\n]*/g, '') : raw;
  for (const rule of RULES) {
    if (rule.re.test(content)) {
      findings += 1;
      console.log(`FAIL ${rule.id} ${rel}`);
    }
  }
}

function run(label, cmd, args) {
  const r = spawnSync(cmd, args, { cwd: WS, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { console.log(`FAIL ${label} exit=${r.status}`); return 1; }
  console.log(`PASS ${label}`);
  return 0;
}

let cmdFail = 0;
if (FULL) {
  cmdFail += run('domain-lint', 'pnpm', [
    '--filter', '@gcos/api', 'exec', 'eslint',
    'src/common/security/**/*.ts',
    'src/audit/**/*.ts',
    'src/db/tenant-context-boundary.ts',
    'src/db/tenant-context-boundary.test.ts',
  ]);
  cmdFail += run('global-typecheck', 'pnpm', ['--filter', '@gcos/api', 'typecheck']);
  cmdFail += run('global-lint', 'pnpm', ['--filter', '@gcos/api', 'lint']);
  cmdFail += run('targeted-tests', 'pnpm', [
    '--filter', '@gcos/api', 'exec', 'vitest', 'run',
    'src/common/security/security-guards.test.ts',
    'src/common/security/sdl-gate.test.ts',
    'src/audit/audit-query.test.ts',
    'src/db/tenant-context-boundary.test.ts',
  ]);
  cmdFail += run('migration-contract-tests', 'pnpm', [
    '--filter', '@gcos/api', 'exec', 'vitest', 'run', '--root', WS,
    'tests/integration/security/internal_closure_migrations.test.ts',
  ]);
}

console.log(`SDL_GATE_RESULT findings=${findings} cmd_fail=${cmdFail} mode=${FULL ? 'full' : 'scan-only'}`);
process.exit(findings === 0 && cmdFail === 0 ? 0 : 1);
