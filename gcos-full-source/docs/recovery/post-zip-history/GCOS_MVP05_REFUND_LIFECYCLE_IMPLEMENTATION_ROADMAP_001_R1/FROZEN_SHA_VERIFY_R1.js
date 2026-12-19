'use strict';
// R1 frozen-boundary verification. Offline only: no database, SQL, migration, provider or production access.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const workspace = path.resolve(__dirname, '../../../..');
const preR1Backup = '<BACKUP_ROOT>/GCOS_BACKUP_20261203_151400';
const finalGateLog = path.join(
  workspace,
  'docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_SOURCE_IMPLEMENTATION_001/FROZEN_SHA_COMPARE_FINAL_GATE.log',
);
const g0Manifest = path.join(
  workspace,
  'docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_G0/SHA256_MANIFEST.txt',
);

let failures = 0;

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function currentAbs(rel) {
  return path.join(workspace, rel);
}

function baselineAbs(rel) {
  const candidates = [
    path.join(preR1Backup, 'source_code', rel),
    path.join(preR1Backup, 'project_workspace', 'GCOS_WORKSPACE_20261127', rel),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function compareToExpected(label, rel, expected) {
  const abs = currentAbs(rel);
  if (!fs.existsSync(abs)) {
    failures += 1;
    console.log(`MISSING\t${label}\t${rel}`);
    return;
  }
  const actual = sha256(abs);
  const result = actual === expected ? 'MATCH' : 'MISMATCH';
  if (result === 'MISMATCH') failures += 1;
  console.log(`${result}\t${label}\t${rel}\t${actual}\t${expected}`);
}

function compareToPreR1(label, rel, expectation) {
  const current = currentAbs(rel);
  const baseline = baselineAbs(rel);
  if (!fs.existsSync(current)) {
    failures += 1;
    console.log(`MISSING\t${label}\t${rel}`);
    return;
  }
  if (!baseline) {
    if (expectation === 'NEW') {
      console.log(`NEW\t${label}\t${rel}\t${sha256(current)}`);
      return;
    }
    failures += 1;
    console.log(`BASELINE_MISSING\t${label}\t${rel}`);
    return;
  }
  const currentHash = sha256(current);
  const baselineHash = sha256(baseline);
  const same = currentHash === baselineHash;
  const expectedSame = expectation === 'SAME';
  const result = same === expectedSame ? 'OK' : 'UNEXPECTED';
  if (result === 'UNEXPECTED') failures += 1;
  console.log(`${result}\t${label}\t${rel}\tcurrent=${currentHash}\tbaseline=${baselineHash}\texpectation=${expectation}`);
}

console.log('[R1_FROZEN_BASELINE_59]');
let baseline59 = 0;
let baseline59Match = 0;
let baselineSection = '';
for (const raw of fs.readFileSync(finalGateLog, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (line.startsWith('[FROZEN_SOURCE_FILES_OFFLINE]')) { baselineSection = 'source'; continue; }
  if (line.startsWith('[MIGRATION_REGISTRY_LOCAL_FILES_OFFLINE]')) { baselineSection = 'registry'; continue; }
  if (!line.startsWith('MATCH\t')) continue;
  const parts = line.split('\t');
  let label;
  let rel;
  let expected;
  if (baselineSection === 'source') {
    label = 'FINAL_GATE_FROZEN';
    rel = parts[1];
    expected = parts[3];
  } else if (baselineSection === 'registry') {
    label = `FINAL_GATE_REGISTRY:${parts[1]}`;
    rel = parts[2];
    expected = parts[4];
  } else {
    continue;
  }
  const abs = currentAbs(rel);
  if (!fs.existsSync(abs)) {
    failures += 1;
    console.log(`MISSING\t${label}\t${rel}`);
    baseline59 += 1;
    continue;
  }
  const actual = sha256(abs);
  const result = actual === expected ? 'MATCH' : 'MISMATCH';
  if (result === 'MISMATCH') failures += 1;
  if (result === 'MATCH') baseline59Match += 1;
  baseline59 += 1;
  console.log(`${result}\t${label}\t${rel}\t${actual}\t${expected}`);
}
console.log(`[R1_FROZEN_BASELINE_59_SUMMARY] total=${baseline59} match=${baseline59Match}`);

console.log('\n[R1_G0_DOCUMENTS]');
let g0Docs = 0;
let g0DocsMatch = 0;
for (const raw of fs.readFileSync(g0Manifest, 'utf8').split(/\r?\n/)) {
  const match = raw.match(/^([0-9a-f]{64})\s+(docs\/\S+)$/);
  if (!match) continue;
  compareToExpected('G0_DOC', match[2], match[1]);
  g0Docs += 1;
  if (sha256(currentAbs(match[2])) === match[1]) g0DocsMatch += 1;
}
console.log(`[R1_G0_DOCUMENTS_SUMMARY] total=${g0Docs} match=${g0DocsMatch}`);

console.log('\n[R1_ADDITIONAL_FROZEN_FILES_VS_PRE_R1_BACKUP]');
const additionalFrozen = [
  'docs/07_OPENAPI_P0.yaml',
  'packages/contracts/openapi.m1a2.yaml',
  'packages/contracts/src/payment-state-machine.ts',
  'packages/contracts/src/payment.ts',
  'packages/contracts/src/webhook.ts',
  'packages/contracts/src/amount.ts',
  'infrastructure/db/0024_financial_ledger.sql',
  'infrastructure/db/0024_financial_ledger.down.sql',
  'infrastructure/db/postgres_migration_ledger_control_v2.sql',
  'infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql',
];
for (const rel of additionalFrozen) compareToPreR1('ADDITIONAL_FROZEN', rel, 'SAME');

console.log('\n[R1_AUTHORIZED_CHANGED_FILES_VS_PRE_R1_BACKUP]');
const authorizedChanged = [
  'apps/api/src/app.module.ts',
  'apps/api/src/common/api-error.ts',
  'apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts',
  'apps/api/src/financial-ledger/tests/posting-services.test.ts',
];
for (const rel of authorizedChanged) compareToPreR1('AUTHORIZED_CHANGED', rel, 'DIFF');

const refundDir = currentAbs('apps/api/src/refund');
const refundFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(abs);
    else refundFiles.push(path.relative(workspace, abs).split(path.sep).join('/'));
  }
}
walk(refundDir);
for (const rel of refundFiles.sort()) compareToPreR1('R1_NEW_REFUND_SOURCE', rel, 'NEW');

console.log('\n[R1_MIGRATION_0025_ABSENCE]');
const dbDir = currentAbs('infrastructure/db');
const m25 = fs.readdirSync(dbDir).filter((name) => /^0025/i.test(name)).sort();
console.log(`COUNT=${m25.length}${m25.length ? `\t${m25.join(',')}` : ''}`);
if (m25.length) failures += 1;

console.log(`\n[R1_FROZEN_VERIFICATION_SUMMARY] failures=${failures}`);
if (failures) process.exitCode = 1;
