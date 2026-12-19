'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const DB = 'gcos_fl_pg16_rt_001';
const HOST = '127.0.0.1';
const PORT = 55432;

function envValues() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    values[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return values;
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const env = envValues();
  const p = new Pool({
    host: HOST, port: PORT, user: 'gcos_test_admin', password: env.POSTGRES_PASSWORD,
    database: DB, ssl: false, max: 3, connectionTimeoutMillis: 10000,
    application_name: 'gcos_fl_pg16_e2e_schema_probe',
  });
  const tables = [
    'checkout_attempt', 'guest_order_trust_anchor', 'order_fulfillment_bridge',
    'customer_order', 'quote', 'order_item', 'delivery_entitlement',
    'provider_event_inbox', 'event_conflict', 'alert_outbox', 'payment_operation',
    'financial_event', 'financial_event_state_transition', 'journal', 'journal_line',
    'financial_observation', 'financial_audit_log', 'financial_idempotency',
  ];
  const r = await p.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ANY($1::text[]) ORDER BY table_name`,
    [tables],
  );
  const present = r.rows.map((x) => x.table_name);
  console.log('PRESENT:', present.join(', '));
  const missing = tables.filter((t) => !present.includes(t));
  console.log('MISSING:', missing.join(', ') || '(none)');
  for (const t of present) {
    const c = await p.query(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
      [t],
    );
    console.log(`--- ${t} ---`);
    console.log(c.rows.map((x) => `${x.column_name}:${x.data_type}${x.is_nullable === 'NO' ? '!' : ''}`).join(' | '));
  }
  await p.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
