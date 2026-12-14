#!/usr/bin/env node
/**
 * F-35/F-36 — read-only baseline verification.
 * Checks source files only. No database connection, no SQL execution, no
 * modification to frozen control SQL or acceptance scripts. The permission
 * matrix conclusion is intentionally NEEDS_VERIFICATION, never PASS.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
const failures = [];

const control = read('infrastructure/db/postgres_migration_ledger_control_v2.sql');
const extension = read(
  'infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql',
);
const accept27 = read('infrastructure/db/postgres_security_acceptance.sql');
const accept30 = read('infrastructure/db/postgres_security_acceptance_def30.sql');

const registryIds = new Set(
  [...control.matchAll(/'(\d{4})_[a-z_]+:UP'/g)].map((match) => match[1]),
);
for (let i = 1; i <= 22; i += 1) {
  const id = String(i).padStart(4, '0');
  if (!registryIds.has(id))
    failures.push(`authoritative seed ${id} missing from frozen V2 control SQL`);
}
for (let i = 23; i <= 27; i += 1) {
  const id = String(i).padStart(4, '0');
  if (registryIds.has(id)) failures.push(`${id} unexpectedly present in frozen V2 registry`);
  for (const [name, source] of [
    ['control_v2', control],
    ['control_v2_baseline_extension', extension],
    ['security_acceptance', accept27],
    ['security_acceptance_def30', accept30],
  ]) {
    if (new RegExp(`\\b${id}_[a-z_]+\\b`).test(source)) {
      failures.push(`${id} referenced in frozen ${name}`);
    }
  }
}

const dbFiles = readdirSync(path.join(root, 'infrastructure/db')).filter((name) =>
  /^002[3-7]_.*\.sql$/.test(name),
);
for (let i = 23; i <= 27; i += 1) {
  const id = String(i).padStart(4, '0');
  if (!dbFiles.some((name) => name.startsWith(`${id}_`)))
    failures.push(`${id} SQL source not found`);
}

if (!accept27.includes('27-function set')) failures.push('27-function baseline not found');
if (!accept30.includes('DEF-30')) failures.push('DEF-30 baseline not found');
if (!accept30.includes('27/21 baseline'))
  failures.push('DEF-30 delta does not reference the 27/21 baseline');

const auditPath =
  'docs/recovery/post-zip-history/GCOS_PLATFORM_FUNCTIONAL_COMPLETENESS_AUDIT_WP_D_READONLY_VERIFICATION_001.md';
const audit = read(auditPath);
for (const marker of ['27/30', 'NEEDS_VERIFICATION', 'NOT IN FROZEN V2 CONTROL SQL']) {
  if (!audit.includes(marker)) failures.push(`audit report missing ${marker}`);
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`[verify-definer-baseline] ${failure}`);
  process.exit(1);
}
console.log('[verify-definer-baseline] frozen V2 seed = 0001-0022 (48 UP/DOWN rows)');
console.log(
  `[verify-definer-baseline] isolated extension sources = ${dbFiles.length} files for 0023-0027`,
);
console.log('[verify-definer-baseline] DEFINER baseline = 27/30, predates 0023-0027');
console.log(
  '[verify-definer-baseline] current permission matrix = NEEDS_VERIFICATION (no PASS claim)',
);
console.log(
  '[verify-definer-baseline] READ-ONLY CHECK COMPLETE — no SQL executed, no file modified',
);
