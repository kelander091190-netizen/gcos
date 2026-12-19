'use strict';

const fs = require('node:fs');
const path = require('node:path');
const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'PHASE_A_SOURCE_DB_PROBE.json');

function readPassword() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    values[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  if (!values.POSTGRES_PASSWORD) throw new Error('PG16_PASSWORD_MISSING');
  return values.POSTGRES_PASSWORD;
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const pool = new Pool({
    host: '127.0.0.1', port: 55432, user: 'gcos_test_admin',
    password: readPassword(), database: 'gcos_mvp05_rt_test', ssl: false,
    connectionTimeoutMillis: 10000, application_name: 'gcos_fl_pg16_source_probe',
  });
  const out = { started_at: new Date().toISOString(), checks: {} };
  try {
    out.checks.identity = (await pool.query(
      `SELECT current_database() AS db, current_user AS db_user, session_user AS session_user,
              current_setting('server_version') AS server_version`,
    )).rows[0];

    out.checks.registry_objects = (await pool.query(
      `SELECT to_regclass('public.gcos_migration_applied') IS NOT NULL AS legacy_applied,
              to_regclass('public.gcos_migration_registry') IS NOT NULL AS legacy_registry,
              to_regclass('public.gcos_migration_registry_v2') IS NOT NULL AS v2_registry,
              to_regclass('public.gcos_migration_current_v2') IS NOT NULL AS v2_current`,
    )).rows[0];

    const legacyColumns = await pool.query(
      `SELECT column_name, data_type FROM information_schema.columns
        WHERE table_schema='public' AND table_name='gcos_migration_applied' ORDER BY ordinal_position`,
    );
    out.checks.legacy_applied_columns = legacyColumns.rows;

    if (out.checks.registry_objects.legacy_applied) {
      out.checks.legacy_applied = (await pool.query(
        `SELECT migration_id, direction, file_sha256, file_rel
           FROM public.gcos_migration_applied ORDER BY migration_id`,
      )).rows;
    }

    out.checks.required_objects = (await pool.query(
      `SELECT
         to_regclass('public.customer_order') IS NOT NULL AS customer_order,
         to_regclass('public.quote') IS NOT NULL AS quote,
         to_regclass('public.checkout_attempt') IS NOT NULL AS checkout_attempt,
         to_regclass('public.guest_order_trust_anchor') IS NOT NULL AS guest_order_trust_anchor,
         to_regclass('public.order_fulfillment_bridge') IS NOT NULL AS order_fulfillment_bridge,
         to_regclass('public.cart') IS NOT NULL AS cart,
         to_regclass('public.provider_event_inbox') IS NOT NULL AS provider_event_inbox,
         to_regproc('public.gcos_tenant_id') IS NOT NULL AS gcos_tenant_id,
         to_regclass('public.financial_event') IS NOT NULL AS financial_event`,
    )).rows[0];

    const rowCounts = {};
    for (const table of ['customer_order','quote','checkout_attempt','guest_order_trust_anchor','order_fulfillment_bridge','cart']) {
      const q = await pool.query(`SELECT count(*)::int AS n FROM public.${table}`);
      rowCounts[table] = q.rows[0].n;
    }
    out.checks.row_counts = rowCounts;
    out.status = 'PASS';
  } catch (error) {
    out.status = 'FAIL';
    out.failure = { name: error && error.name ? error.name : 'Error', message: error && error.message ? error.message : String(error) };
  } finally {
    out.finished_at = new Date().toISOString();
    await pool.end();
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({ status: out.status, out: OUT, failure: out.failure ?? null }, null, 2) + '\n');
    if (out.status !== 'PASS') process.exitCode = 1;
  }
}
main();
