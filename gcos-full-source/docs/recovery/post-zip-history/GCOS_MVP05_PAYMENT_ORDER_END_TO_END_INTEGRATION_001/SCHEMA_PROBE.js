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
  application_name: 'gcos_payment_order_schema_probe',
});

async function main() {
  const identity = await pool.query(
    "SELECT current_database() AS db, current_user AS usr, current_setting('server_version') AS version",
  );
  console.log(JSON.stringify(identity.rows[0]));

  const tables = [
    'tenant', 'product', 'file_object', 'quote', 'customer_order', 'order_item',
    'delivery_entitlement', 'order_fulfillment_bridge', 'checkout_attempt',
    'guest_order_trust_anchor', 'order_access',
  ];
  for (const table of tables) {
    const result = await pool.query(
      `SELECT column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1
        ORDER BY ordinal_position`,
      [table],
    );
    console.log(`\n[${table}]`);
    for (const row of result.rows) {
      const required = row.is_nullable === 'NO' ? '!' : '';
      const defaulted = row.column_default ? `=${row.column_default}` : '';
      console.log(`${row.column_name}:${row.data_type}${required}${defaulted}`);
    }
  }
  await pool.end();
}

main().catch(async (error) => {
  console.error(error.message);
  await pool.end().catch(() => undefined);
  process.exit(1);
});
