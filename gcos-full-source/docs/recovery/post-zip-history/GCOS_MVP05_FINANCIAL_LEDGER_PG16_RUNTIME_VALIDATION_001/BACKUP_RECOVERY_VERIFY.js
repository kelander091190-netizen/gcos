'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const CONTAINER = 'gcos-mvp05-s2-pg16-test';
const SRC_DB = 'gcos_fl_pg16_rt_001';
const RESTORE_DB = 'gcos_fl_pg16_restore_check';
const DUMP_CONTAINER = '/tmp/gcos_fl_pg16_rt_001_pretest.dump';
const DUMP_LOCAL = path.join(HERE, 'BACKUP_PRETEST.dump');
const OUT = path.join(HERE, 'BACKUP_RECOVERY_VERIFY.json');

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
function sha(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const password = readPassword();
  const base = { host: '127.0.0.1', port: 55432, user: 'gcos_test_admin', password, ssl: false, connectionTimeoutMillis: 10000 };
  const admin = new Pool({ ...base, database: 'postgres', application_name: 'gcos_fl_pg16_backup_admin' });
  const out = { started_at: new Date().toISOString(), source_db: SRC_DB, restore_db: RESTORE_DB, checks: {} };
  try {
    // Always regenerate the logical dump from the current post-fix database so
    // that the evidence cannot silently refer to a pre-reset snapshot.
    execFileSync('docker', [
      'exec', CONTAINER, 'sh', '-c',
      `PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U gcos_test_admin -Fc -d ${SRC_DB} -f ${DUMP_CONTAINER}`,
    ], { stdio: 'pipe' });
    out.checks.dump_created_from_current_db = true;
    execFileSync('docker', ['cp', `${CONTAINER}:${DUMP_CONTAINER}`, DUMP_LOCAL], { stdio: 'pipe' });
    out.checks.dump = { path: path.relative(ROOT, DUMP_LOCAL).replace(/\\/g, '/'), bytes: fs.statSync(DUMP_LOCAL).size, sha256: sha(DUMP_LOCAL) };

    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [RESTORE_DB]);
    if (exists.rowCount > 0) throw new Error('RESTORE_DB_ALREADY_EXISTS');
    await admin.query(`CREATE DATABASE ${RESTORE_DB} OWNER gcos_test_admin`);
    out.checks.restore_db_created = true;

    execFileSync('docker', [
      'exec', CONTAINER, 'sh', '-c',
      `PGPASSWORD="$POSTGRES_PASSWORD" pg_restore -U gcos_test_admin -d ${RESTORE_DB} ${DUMP_CONTAINER}`,
    ], { stdio: 'pipe' });
    out.checks.pg_restore = true;

    const restore = new Pool({ ...base, database: RESTORE_DB, application_name: 'gcos_fl_pg16_restore_verify' });
    try {
      const identity = await restore.query(
        `SELECT current_database() AS db, current_user AS db_user, current_setting('server_version') AS server_version`,
      );
      out.checks.identity = identity.rows[0];
      if (identity.rows[0].db !== RESTORE_DB) throw new Error('RESTORE_IDENTITY_MISMATCH');
      const q = await restore.query(
        `SELECT
           (SELECT count(*)::int FROM public.gcos_migration_registry_v2) AS registry,
           (SELECT count(*)::int FROM public.gcos_migration_current_v2) AS current,
           to_regclass('public.financial_event') IS NOT NULL AS financial_event,
           to_regclass('public.provider_event_inbox') IS NOT NULL AS provider_event_inbox,
           (SELECT count(*)::int FROM public.financial_account) AS accounts,
           (SELECT count(*)::int FROM public.account_mapping_policy) AS mappings`,
      );
      out.checks.restored_objects = q.rows[0];
      if (q.rows[0].registry !== 52 || q.rows[0].current !== 26 || !q.rows[0].financial_event || !q.rows[0].provider_event_inbox) {
        throw new Error('RESTORE_OBJECTS_MISMATCH');
      }
    } finally {
      await restore.end();
    }

    const active = await admin.query(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()',
      [RESTORE_DB],
    );
    if (active.rows[0].n !== 0) throw new Error('RESTORE_DB_HAS_ACTIVE_CONNECTIONS');
    await admin.query(`DROP DATABASE ${RESTORE_DB}`);
    out.checks.restore_db_dropped = true;
    out.status = 'PASS';
  } catch (error) {
    out.status = 'FAIL';
    out.failure = { name: error && error.name ? error.name : 'Error', message: error && error.message ? error.message : String(error) };
  } finally {
    await admin.end();
    out.finished_at = new Date().toISOString();
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({ status: out.status, failure: out.failure ?? null, out: OUT }, null, 2) + '\n');
    if (out.status !== 'PASS') process.exitCode = 1;
  }
}
main();
