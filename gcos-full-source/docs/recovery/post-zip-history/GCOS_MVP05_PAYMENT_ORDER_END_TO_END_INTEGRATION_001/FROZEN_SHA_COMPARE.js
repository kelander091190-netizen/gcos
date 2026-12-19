'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require(path.join(__dirname, '../../../../apps/api/node_modules/pg'));

const workspace = path.resolve(__dirname, '../../../..');
const envFile = '<USER_HOME>/.gcos_pg16_env/db.env';
const values = {};
for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const index = trimmed.indexOf('=');
  if (index < 0) continue;
  values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
}

const expectedFrozen = new Map([
  ['packages/contracts/src/payment-state-machine.ts', '10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869'],
  ['packages/contracts/src/payment.ts', 'fda2df1748438add559a8d6991119ad7a5d528c18f7a60c32adced86582e8d09'],
  ['packages/contracts/src/webhook.ts', '0e4a98e207a31ca223c92f9b5fbe57e7958cac36a2d86069eecddf8af03ee722'],
  ['packages/contracts/src/amount.ts', '608a46c926c73fe00452b82434a3b87ef2843a6ef5d215117012acd1b816eb07'],
  ['apps/api/src/order/order.service.ts', '9436e9f3ce0a0fd2d25e046540fae2e827ac46847413e8c343a2fac52fa881a2'],
  ['infrastructure/db/0023_payment_event_intake.sql', '7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8'],
  ['infrastructure/db/0023_payment_event_intake.down.sql', '82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4'],
  ['infrastructure/db/postgres_migration_ledger_control_v2.sql', 'a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2'],
  ['infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql', 'caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5'],
]);

function sha256(rel) {
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(workspace, rel))).digest('hex');
}

const pool = new Pool({
  host: '127.0.0.1',
  port: 55432,
  database: 'gcos_mvp05_rt_down_test',
  user: 'gcos_test_admin',
  password: values.POSTGRES_PASSWORD,
  ssl: false,
  max: 2,
  application_name: 'gcos_payment_order_frozen_sha_probe',
});

async function main() {
  console.log('[FROZEN_SOURCE_FILES]');
  let frozenMatch = 0;
  let frozenMismatch = 0;
  for (const [rel, expected] of expectedFrozen) {
    const actual = sha256(rel);
    const result = actual === expected ? 'MATCH' : 'MISMATCH';
    if (result === 'MATCH') frozenMatch += 1; else frozenMismatch += 1;
    console.log(`${result}\t${rel}\t${actual}\t${expected}`);
  }
  console.log(`[FROZEN_SUMMARY] total=${expectedFrozen.size} match=${frozenMatch} mismatch=${frozenMismatch}`);

  const registry = await pool.query(
    `SELECT migration_key, file_rel, expected_sha256
       FROM public.gcos_migration_registry_v2
      ORDER BY migration_key`,
  );
  console.log('\n[MIGRATION_REGISTRY_LOCAL_FILES]');
  let registryMatch = 0;
  let registryMismatch = 0;
  let registryMissing = 0;
  for (const row of registry.rows) {
    const abs = path.join(workspace, row.file_rel);
    if (!fs.existsSync(abs)) {
      registryMissing += 1;
      console.log(`MISSING\t${row.migration_key}\t${row.file_rel}`);
      continue;
    }
    const actual = sha256(row.file_rel);
    const expected = String(row.expected_sha256).trim();
    const result = actual === expected ? 'MATCH' : 'MISMATCH';
    if (result === 'MATCH') registryMatch += 1; else registryMismatch += 1;
    console.log(`${result}\t${row.migration_key}\t${row.file_rel}\t${actual}\t${expected}`);
  }
  console.log(`[REGISTRY_SUMMARY] total=${registry.rows.length} match=${registryMatch} mismatch=${registryMismatch} missing=${registryMissing}`);

  if (frozenMismatch || registryMismatch || registryMissing) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(async () => {
  await pool.end().catch(() => undefined);
});
