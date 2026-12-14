#!/usr/bin/env node
/**
 * Work package D — read-only static gate.
 * Never connects to a database, never writes a file, never touches a frozen
 * control SQL or acceptance script.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
const failures = [];
const notes = [];

function requireFile(relative) {
  if (!existsSync(path.join(root, relative))) failures.push(`MISSING ${relative}`);
  return existsSync(path.join(root, relative)) ? read(relative) : '';
}

function refuse(relative, patterns) {
  const content = requireFile(relative);
  for (const [label, pattern] of patterns) {
    if (pattern.test(content)) failures.push(`${relative}: forbidden ${label}`);
  }
}

const runtimeDir = 'apps/api/src/payment-intake/runtime';
const observationDir = 'apps/api/src/financial-ledger/observation';

const runtimeSources = readdirSync(path.join(root, runtimeDir))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => `${runtimeDir}/${name}`);
const observationSources = readdirSync(path.join(root, observationDir))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => `${observationDir}/${name}`);

for (const file of runtimeSources) {
  refuse(file, [
    ['network call', /\bfetch\s*\(/i],
    ['mail library', /nodemailer/i],
    ['mail send', /sendmail/i],
  ]);
}
for (const file of observationSources) {
  refuse(file, [
    ['spendable funds vocabulary', /\b(wallet|balance|payout|posting)\b/i],
    ['verified-money claim', /真实|REAL/i],
  ]);
}
for (const file of [
  'apps/web/src/lib/fact-mode-label.ts',
  'apps/web/src/lib/reconciliation-api.ts',
  'apps/web/src/app/platform/reconciliation/page.tsx',
]) {
  refuse(file, [
    ['spendable funds vocabulary', /\b(wallet|balance|payout|posting)\b/i],
    ['verified-money claim', /真实|REAL/i],
  ]);
}

const noop = requireFile(`${runtimeDir}/noop-alert.transport.ts`);
if (!noop.includes('NOOP_NO_EXTERNAL_IO')) failures.push('runtime: no-op mode label missing');

const controller = requireFile(`${runtimeDir}/recovery-runtime.controller.ts`);
for (const marker of ["@Post('worker/run-once')", 'timingSafeEqual', 'ForbiddenException']) {
  if (!controller.includes(marker)) failures.push(`runtime controller: missing ${marker}`);
}

const observationController = requireFile(`${observationDir}/financial-observation.controller.ts`);
for (const marker of ["@Get('financial-observation')", 'platform:ledger:read', 'PlatformGuard']) {
  if (!observationController.includes(marker))
    failures.push(`observation controller: missing ${marker}`);
}

const appModule = requireFile('apps/api/src/app.module.ts');
for (const required of [
  'RecoveryRuntimeModule',
  'FinancialObservationModule',
  'FinancialRecoveryModule',
  'PaymentIntakeModule',
  'FinancialLedgerModule',
  'RefundModule',
  'IdentityModule',
  'OrderBindingModule',
]) {
  if (!appModule.includes(required)) failures.push(`app.module.ts missing ${required}`);
}
for (const [file, patterns] of [
  ['apps/api/src/main.ts', [/RecoveryRuntime|FinancialObservation|RecoveryOrchestrator/]],
  ['apps/worker/src/main.ts', [/PaymentRecovery|AlertOutbox|LedgerRecovery/]],
]) {
  const content = requireFile(file);
  for (const pattern of patterns) {
    if (pattern.test(content)) failures.push(`${file}: process composition root was changed`);
  }
}
const packageJson = requireFile('package.json');
if (/nodemailer|sendgrid|mailgun/i.test(packageJson))
  failures.push('package.json: external mail dependency');

const audit = requireFile(
  'docs/recovery/post-zip-history/GCOS_PLATFORM_FUNCTIONAL_COMPLETENESS_AUDIT_WP_D_READONLY_VERIFICATION_001.md',
);
for (const marker of [
  '0001',
  '0022',
  '0023',
  '0027',
  'SOURCE EXISTS',
  'ISOLATED EXTENSION ONLY',
  'NOT IN FROZEN V2 CONTROL SQL',
  '27/30',
  'NEEDS_VERIFICATION',
]) {
  if (!audit.includes(marker)) failures.push(`audit report: missing ${marker}`);
}
if (/^\s*PASS\s*$/m.test(audit))
  failures.push('audit report: PASS is not permitted for the current permission matrix');

notes.push(`runtime sources checked: ${runtimeSources.length}`);
notes.push(`observation sources checked: ${observationSources.length}`);

if (failures.length > 0) {
  for (const failure of failures) console.error(`[verify-work-package-d] ${failure}`);
  process.exit(1);
}
for (const note of notes) console.log(`[verify-work-package-d] ${note}`);
console.log('[verify-work-package-d] STATIC CHECK OK (read-only; no database access)');
