'use strict';

const fs = require('node:fs');
const path = require('node:path');
const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const TARGET_DB = 'gcos_fl_pg16_rt_001';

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
    host: '127.0.0.1', port: 55432, user: 'gcos_test_admin', database: 'postgres',
    password: readPassword(), ssl: false, connectionTimeoutMillis: 10000,
    application_name: 'gcos_fl_pg16_reset_target',
  });
  const out = { target: TARGET_DB, started_at: new Date().toISOString() };
  try {
    const exists = await pool.query('SELECT 1 FROM pg_database WHERE datname=$1', [TARGET_DB]);
    out.existed = exists.rowCount > 0;
    if (out.existed) {
      const active = await pool.query(
        'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()',
        [TARGET_DB],
      );
      out.active_connections = active.rows[0].n;
      if (active.rows[0].n !== 0) throw new Error('TARGET_HAS_ACTIVE_CONNECTIONS');
      await pool.query(`DROP DATABASE ${TARGET_DB}`);
      out.dropped = true;
    }
    out.status = 'PASS';
  } catch (error) {
    out.status = 'FAIL';
    out.error = error && error.message ? error.message : String(error);
  } finally {
    out.finished_at = new Date().toISOString();
    await pool.end();
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    fs.writeFileSync(path.join(HERE, 'RESET_TARGET_DB.log'), JSON.stringify(out, null, 2) + '\n', 'utf8');
    if (out.status !== 'PASS') process.exitCode = 1;
  }
}
main();
