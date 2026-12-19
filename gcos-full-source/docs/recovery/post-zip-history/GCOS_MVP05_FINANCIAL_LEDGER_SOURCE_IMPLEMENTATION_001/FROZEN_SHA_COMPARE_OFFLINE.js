'use strict';
// Offline frozen SHA checker. No database connection, no SQL, no migration run.
// Baseline: GCOS_MVP05_PAYMENT_ORDER_END_TO_END_INTEGRATION_001/FROZEN_SHA_COMPARE.log
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const workspace = path.resolve(__dirname, '../../../..');
const baselinePath = path.join(
  workspace,
  'docs/recovery/post-zip-history/GCOS_MVP05_PAYMENT_ORDER_END_TO_END_INTEGRATION_001/FROZEN_SHA_COMPARE.log',
);

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(workspace, rel))).digest('hex');
}

const sourceEntries = [];
const registryEntries = [];
let section = '';
for (const raw of fs.readFileSync(baselinePath, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line) continue;
  if (line.startsWith('[FROZEN_SOURCE_FILES]')) { section = 'source'; continue; }
  if (line.startsWith('[MIGRATION_REGISTRY_LOCAL_FILES]')) { section = 'registry'; continue; }
  if (line.startsWith('[FROZEN_SUMMARY]') || line.startsWith('[REGISTRY_SUMMARY]')) continue;
  if (!line.startsWith('MATCH\t')) continue;
  const parts = line.split('\t');
  if (section === 'source') {
    sourceEntries.push({ rel: parts[1], expected: parts[3] });
  } else if (section === 'registry') {
    registryEntries.push({ key: parts[1], rel: parts[2], expected: parts[4] });
  }
}

let sourceMatch = 0;
let sourceMismatch = 0;
let sourceMissing = 0;

console.log('[FROZEN_SOURCE_FILES_OFFLINE]');
for (const entry of sourceEntries) {
  const abs = path.join(workspace, entry.rel);
  if (!fs.existsSync(abs)) {
    sourceMissing += 1;
    console.log(`MISSING\t${entry.rel}`);
    continue;
  }
  const actual = sha256(entry.rel);
  const result = actual === entry.expected ? 'MATCH' : 'MISMATCH';
  if (result === 'MATCH') sourceMatch += 1; else sourceMismatch += 1;
  console.log(`${result}\t${entry.rel}\t${actual}\t${entry.expected}`);
}
console.log(`[FROZEN_SOURCE_SUMMARY_OFFLINE] total=${sourceEntries.length} match=${sourceMatch} mismatch=${sourceMismatch} missing=${sourceMissing}`);

let registryMatch = 0;
let registryMismatch = 0;
let registryMissing = 0;
console.log('\n[MIGRATION_REGISTRY_LOCAL_FILES_OFFLINE]');
for (const entry of registryEntries) {
  const abs = path.join(workspace, entry.rel);
  if (!fs.existsSync(abs)) {
    registryMissing += 1;
    console.log(`MISSING\t${entry.key}\t${entry.rel}`);
    continue;
  }
  const actual = sha256(entry.rel);
  const result = actual === entry.expected ? 'MATCH' : 'MISMATCH';
  if (result === 'MATCH') registryMatch += 1; else registryMismatch += 1;
  console.log(`${result}\t${entry.key}\t${entry.rel}\t${actual}\t${entry.expected}`);
}
console.log(`[REGISTRY_SUMMARY_OFFLINE] total=${registryEntries.length} match=${registryMatch} mismatch=${registryMismatch} missing=${registryMissing}`);
console.log(`[COMBINED_SUMMARY_OFFLINE] total=${sourceEntries.length + registryEntries.length} match=${sourceMatch + registryMatch} mismatch=${sourceMismatch + registryMismatch} missing=${sourceMissing + registryMissing}`);

if (sourceMismatch || registryMismatch || sourceMissing || registryMissing) process.exitCode = 1;
