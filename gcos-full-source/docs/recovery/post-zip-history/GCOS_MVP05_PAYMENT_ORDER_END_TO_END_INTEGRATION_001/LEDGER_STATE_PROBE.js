'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require(path.join(__dirname, '../../../../apps/api/node_modules/pg'));

const envFile = '<USER_HOME>/.gcos_pg16_env/db.env';
const values = {};
for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const index = trimmed.indexOf('=');
  if (index < 0) continue;
  values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
}

const pool = new Pool({
  host: '127.0.0.1',
  port: 55432,
  database: 'gcos_mvp05_rt_down_test',
  user: 'gcos_test_admin',
  password: values.POSTGRES_PASSWORD,
  ssl: false,
  max: 2,
  application_name: 'gcos_payment_order_ledger_probe',
});

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');

    const identity = await client.query(
      "SELECT current_database() AS db, current_user AS usr, current_setting('server_version') AS version",
    );
    console.log('[IDENTITY]');
    console.log(JSON.stringify(identity.rows[0]));

    const registry = await client.query(
      'SELECT count(*)::int AS count FROM public.gcos_migration_registry_v2',
    );
    console.log('\n[REGISTRY]');
    console.log(JSON.stringify(registry.rows[0]));

    const current = await client.query(
      `SELECT migration_id, direction, generation, file_rel, file_sha256
         FROM public.gcos_migration_current_v2
        ORDER BY migration_id`,
    );
    console.log('\n[CURRENT]');
    for (const row of current.rows) {
      console.log(`${row.migration_id}:${row.direction}:g${row.generation}:${row.file_sha256}`);
    }

    const applied = await client.query(
      `SELECT count(*)::int AS count FROM public.gcos_migration_applied_v2`,
    );
    console.log('\n[APPLIED_COUNT]');
    console.log(JSON.stringify(applied.rows[0]));

    const attempts = await client.query(
      `SELECT attempt_status, transaction_result, count(*)::int AS count
         FROM public.gcos_migration_attempt_v2
        GROUP BY attempt_status, transaction_result
        ORDER BY attempt_status, transaction_result`,
    );
    console.log('\n[ATTEMPTS]');
    for (const row of attempts.rows) {
      console.log(`${row.attempt_status}/${row.transaction_result}=${row.count}`);
    }

    const blocking = await client.query(
      `SELECT attempt_id, migration_id, direction, generation, attempt_status, transaction_result
         FROM public.gcos_migration_attempt_v2
        WHERE attempt_status IN ('ATTEMPTING','UNKNOWN')
        ORDER BY attempt_id`,
    );
    console.log('\n[BLOCKING_ATTEMPTS]');
    console.log(JSON.stringify(blocking.rows));

    const tables = [
      'checkout_attempt',
      'guest_order_trust_anchor',
      'order_fulfillment_bridge',
      'payment_operation',
      'provider_event_inbox',
    ];
    const exists = await client.query(
      `SELECT t.table_name,
              to_regclass('public.' || t.table_name) IS NOT NULL AS present
         FROM unnest($1::text[]) AS t(table_name)
        ORDER BY t.table_name`,
      [tables],
    );
    console.log('\n[TABLE_PRESENCE]');
    for (const row of exists.rows) {
      console.log(`${row.table_name}=${row.present}`);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

main().catch(async (error) => {
  console.error(error.message);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
