'use strict';
// R2 post-implementation frozen-boundary verification. Offline only: no database, SQL,
// migration execution, provider, real funds or production access.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const workspace = path.resolve(__dirname, '../../../..');
const evidenceDir = __dirname;
const finalGateLog = path.join(
  workspace,
  'docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_SOURCE_IMPLEMENTATION_001/FROZEN_SHA_COMPARE_FINAL_GATE.log',
);
const r1SourceManifest = path.join(
  workspace,
  'docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_R1/SOURCE_SHA256_R1.txt',
);
const decisionManifests = [
  {
    label: 'G0_SIGNED_DOCS',
    file: path.join(workspace, 'docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_G0/SHA256_MANIFEST.txt'),
  },
  {
    label: 'FOUNDER_DECISION_ARCHIVE',
    file: path.join(workspace, 'docs/recovery/post-zip-history/GCOS_MVP05_REFUND_FOUNDER_DECISION_ARCHIVE_001/SHA256_MANIFEST.txt'),
  },
  {
    label: 'REFUND_DESIGN_PROPOSAL',
    file: path.join(workspace, 'docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_DESIGN_AND_CHANGE_PROPOSAL_001/SHA256_MANIFEST.txt'),
  },
];

let failures = 0;
let checks = 0;
let matches = 0;

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function compareToExpected(label, rel, expected, root) {
  const base = root || workspace;
  const abs = path.isAbsolute(rel) ? rel : path.join(base, rel);
  checks += 1;
  if (!fs.existsSync(abs)) {
    failures += 1;
    console.log(`MISSING\t${label}\t${rel}`);
    return;
  }
  const actual = sha256(abs);
  const ok = actual === expected;
  if (!ok) failures += 1;
  if (ok) matches += 1;
  console.log(`${ok ? 'MATCH' : 'MISMATCH'}\t${label}\t${rel}\t${actual}\t${expected}`);
}

function compareManifest(label, file, root, filter) {
  let count = 0;
  let match = 0;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = raw.match(/^([0-9a-f]{64})\s+(\S+)$/);
    if (!m) continue;
    if (filter && !filter(m[2])) continue;
    const before = matches;
    compareToExpected(label, m[2], m[1], root);
    count += 1;
    if (matches > before) match += 1;
  }
  console.log(`[${label}_SUMMARY] total=${count} match=${match}`);
  if (count === 0 || count !== match) failures += 1;
}

console.log('[R2_FROZEN_BOUNDARY_AFTER_IMPLEMENTATION]');

console.log('\n[FROZEN_59]');
let frozenSection = '';
let frozenCount = 0;
let frozenMatch = 0;
for (const raw of fs.readFileSync(finalGateLog, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (line.startsWith('[FROZEN_SOURCE_FILES_OFFLINE]')) { frozenSection = 'source'; continue; }
  if (line.startsWith('[MIGRATION_REGISTRY_LOCAL_FILES_OFFLINE]')) { frozenSection = 'registry'; continue; }
  if (!line.startsWith('MATCH\t')) continue;
  const parts = line.split('\t');
  let label;
  let rel;
  let expected;
  if (frozenSection === 'source') {
    label = 'FROZEN_59_SOURCE';
    rel = parts[1];
    expected = parts[3];
  } else if (frozenSection === 'registry') {
    label = `FROZEN_59_REGISTRY:${parts[1]}`;
    rel = parts[2];
    expected = parts[4];
  } else {
    continue;
  }
  const before = matches;
  compareToExpected(label, rel, expected, workspace);
  frozenCount += 1;
  if (matches > before) frozenMatch += 1;
}
console.log(`[FROZEN_59_SUMMARY] total=${frozenCount} match=${frozenMatch}`);
if (frozenCount !== 59 || frozenMatch !== 59) failures += 1;

console.log('\n[R1_SOURCE_UNCHANGED_EXCEPT_MODULE]');
compareManifest(
  'R1_SOURCE_UNCHANGED',
  r1SourceManifest,
  workspace,
  (rel) => rel !== 'apps/api/src/refund/refund.module.ts',
);

console.log('\n[DECISION_ARCHIVES_UNCHANGED]');
for (const manifest of decisionManifests) {
  compareManifest(manifest.label, manifest.file, workspace);
}

console.log('\n[OTHER_FROZEN_FILES_EXPLICIT]');
const otherFrozen = [
  ['docs/07_OPENAPI_P0.yaml', '21d9365f5ee85f285a77366261ac98309944dfa90ebcdacdb1a96a4201886a36'],
  ['packages/contracts/openapi.m1a2.yaml', '0e038d9cee037550d0077ec9f240ed5e092d804f092be8918acce15cda732eea'],
  ['infrastructure/db/0024_financial_ledger.sql', 'f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d'],
  ['infrastructure/db/0024_financial_ledger.down.sql', 'fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5'],
  ['apps/api/src/app.module.ts', 'd7a8083da16b7e68919ce12b0bf0077c8ec4311d71236ca2eb362f0bb7b183fa'],
  ['apps/api/src/common/api-error.ts', '8efffbe264704f8d162397325e9b19e12537bc42f0a0f2abfeab1dd26845e33c'],
  ['apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts', '4452abf706325fbb4c6f3661b62cb39b578b34e112d9a67a4e4a3dcd48786c16'],
  ['apps/api/src/financial-ledger/tests/posting-services.test.ts', '2c76a3f555547454daa95f0f73037a108cdad9fc7deafecfde2478b6bb411149'],
];
for (const [rel, expected] of otherFrozen) compareToExpected('OTHER_FROZEN', rel, expected, workspace);

console.log('\n[R2_AUTHORIZED_CHANGES_EXPLICIT]');
const r2Authorized = [
  ['apps/api/src/refund/refund.module.ts', '4db08e6477cacacd3615c3b34c5e177a71a5310c4715f4648fa7073c2a824e96'],
  ['apps/api/src/refund/adapters/postgres-refund.repository.ts', 'bcd6547cfda7a09ab1110abb3ad833b0e5caf37e52babc6eb750e56157589412'],
  ['apps/api/src/refund/adapters/postgres-entitlement-revocation.adapter.ts', '027937215ee4bcdff382534d0804a1d323b9300364e656efded2db6e2c3d7035'],
  ['apps/api/tsconfig.refund-r2-build.json', 'e0008647d756d4943464550b524bbe078e74cfaa84709932f10d882fc1fa600a'],
  ['infrastructure/db/0025_refund_lifecycle.sql', '9adf2d08254dd7487db6e1cc00a10b164b2c2da26dfc7fb27edc634d27ae557e'],
  ['infrastructure/db/0025_refund_lifecycle.down.sql', '4ccf49aac053c84ece16a91201400b267c4ca3bbc7d7a7cc449f75df5f0a328f'],
  ['docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_R2_PG16_PERSISTENCE_AND_RUNTIME_001/0025_REGISTRY_EXTENSION_V2.sql', '29cb0fd0dad34246129e4d6c9505691d46d41a611b80ae8e41503c1c78dddeef'],
];
for (const [rel, expected] of r2Authorized) compareToExpected('R2_AUTHORIZED_CHANGE', rel, expected, workspace);

console.log('\n[R2_NEGATIVE_ASSERTIONS]');
const originalR1Module = 'aa82a7716a969f029e1d08ce8c89e2fbaf1db5c3421f0700cf2e3d194e75a986';
const moduleActual = sha256(path.join(workspace, 'apps/api/src/refund/refund.module.ts'));
const moduleChanged = moduleActual !== originalR1Module;
checks += 1;
if (moduleChanged) matches += 1;
else failures += 1;
console.log(`${moduleChanged ? 'OK' : 'UNEXPECTED'}\tR1_MODULE_CHANGED_AS_AUTHORIZED\t${moduleActual}\t${originalR1Module}`);

const negative = [
  'apps/api/src/refund/adapters/in-memory-refund.repository.ts',
  'apps/api/src/refund/adapters/in-memory-entitlement-revocation.adapter.ts',
  'apps/api/src/refund/refund.service.ts',
  'apps/api/src/refund/refund.state-machine.ts',
  'packages/contracts/src/payment-state-machine.ts',
];
for (const rel of negative) {
  const m = fs.readFileSync(r1SourceManifest, 'utf8').match(new RegExp(`^([0-9a-f]{64})\\s+${rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  let expected = m ? m[1] : null;
  if (!expected && rel.startsWith('packages/')) {
    expected = '10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869';
  }
  if (expected) compareToExpected('R2_NEGATIVE_UNCHANGED', rel, expected, workspace);
}

console.log(`\n[R2_FROZEN_SUMMARY] checks=${checks} matches=${matches} failures=${failures}`);
if (failures) process.exitCode = 1;
