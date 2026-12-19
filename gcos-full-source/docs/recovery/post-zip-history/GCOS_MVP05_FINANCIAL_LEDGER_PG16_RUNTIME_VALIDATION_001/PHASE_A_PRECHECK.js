'use strict';

const fs = require('node:fs');
const path = require('node:path');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'PHASE_A_PRECHECK.json');
const HOST = '127.0.0.1';
const PORT = 55432;
const ADMIN_USER = 'gcos_test_admin';

function readPassword() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const i = trimmed.indexOf('=');
    values[trimmed.slice(0, i).trim()] = trimmed.slice(i + 1).trim();
  }
  if (!values.POSTGRES_PASSWORD) throw new Error('PG16_PASSWORD_MISSING');
  return values.POSTGRES_PASSWORD;
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const password = readPassword();
  const base = { host: HOST, port: PORT, user: ADMIN_USER, password, ssl: false, connectionTimeoutMillis: 10000 };
  const admin = new Pool({ ...base, database: 'postgres', application_name: 'gcos_fl_pg16_phase_a' });
  const result = {
    started_at: new Date().toISOString(),
    host: HOST,
    port: PORT,
    admin_user: ADMIN_USER,
    checks: {},
    databases: {},
  };

  try {
    const id = await admin.query(
      `SELECT current_database() AS db, current_user AS db_user, session_user AS session_user,
              current_setting('server_version') AS server_version,
              current_setting('server_version_num')::int AS server_version_num,
              inet_server_addr()::text AS server_addr, inet_server_port() AS server_port`,
    );
    result.checks.instance_identity = id.rows[0];

    const dbs = await admin.query(
      `SELECT datname, datallowconn, datistemplate, pg_get_userbyid(datdba) AS owner
         FROM pg_database WHERE datistemplate = false ORDER BY datname`,
    );
    result.checks.databases = dbs.rows;

    const roles = await admin.query(
      `SELECT r.rolname, r.rolsuper, r.rolcanlogin, r.rolbypassrls,
              ARRAY(
                SELECT s.rolname FROM pg_auth_members m JOIN pg_roles s ON s.oid = m.member
                 WHERE m.roleid = r.oid ORDER BY s.rolname
              ) AS members
         FROM pg_roles r
        WHERE r.rolname IN (
          'gcos_app','gcos_test_app','gcos_test_admin','gcos_financial_owner',
          'gcos_financial_platform_reader','gcos_financial_platform_app'
        ) ORDER BY r.rolname`,
    );
    result.checks.roles = roles.rows;

    for (const row of dbs.rows) {
      const dbName = row.datname;
      if (!dbName.startsWith('gcos_')) continue;
      const pool = new Pool({ ...base, database: dbName, application_name: 'gcos_fl_pg16_phase_a_db' });
      const entry = { owner: row.owner, allow_conn: row.datallowconn };
      try {
        const objectQ = await pool.query(
          `SELECT
             to_regclass('public.gcos_migration_registry_v2') IS NOT NULL AS has_registry,
             to_regclass('public.provider_event_inbox') IS NOT NULL AS has_0023,
             to_regclass('public.checkout_attempt') IS NOT NULL AS has_checkout_attempt,
             to_regclass('public.guest_order_trust_anchor') IS NOT NULL AS has_trust_anchor,
             to_regclass('public.order_fulfillment_bridge') IS NOT NULL AS has_fulfillment_bridge,
             to_regproc('public.gcos_tenant_id') IS NOT NULL AS has_tenant_fn,
             to_regclass('public.financial_event') IS NOT NULL AS has_0024`,
        );
        entry.objects = objectQ.rows[0];
        if (entry.objects.has_registry) {
          const ledger = await pool.query(
            `SELECT
               (SELECT count(*)::int FROM public.gcos_migration_registry_v2) AS registry,
               (SELECT count(*)::int FROM public.gcos_migration_current_v2) AS current,
               (SELECT count(*)::int FROM public.gcos_migration_applied_v2) AS applied,
               (SELECT count(*)::int FROM public.gcos_migration_attempt_v2) AS attempts,
               (SELECT count(*)::int FROM public.gcos_migration_attempt_v2
                 WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')) AS blocking_attempts`,
          );
          entry.ledger = ledger.rows[0];
          const rows = await pool.query(
            `SELECT migration_key, direction, file_rel, expected_sha256, step_order
               FROM public.gcos_migration_registry_v2
              WHERE migration_id IN ('0023_payment_event_intake','0024_financial_ledger')
              ORDER BY migration_id, direction`,
          );
          entry.extension_rows = rows.rows;
        }
      } catch (error) {
        entry.error = { name: error && error.name ? error.name : 'Error', message: error && error.message ? error.message : String(error) };
      } finally {
        await pool.end();
      }
      result.databases[dbName] = entry;
    }
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL';
    result.failure = { name: error && error.name ? error.name : 'Error', message: error && error.message ? error.message : String(error) };
  } finally {
    result.finished_at = new Date().toISOString();
    await admin.end();
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({ status: result.status, out: OUT, failure: result.failure ?? null }, null, 2) + '\n');
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}

main();
