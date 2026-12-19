'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'MIGRATION_0024_LIFECYCLE.json');
const HOST = '127.0.0.1';
const PORT = 55432;
const ADMIN = 'gcos_test_admin';
const MAIN_DB = 'gcos_fl_pg16_rt_001';
const LIFECYCLE_DB = 'gcos_fl_pg16_lifecycle_001';
const SOURCE_DB = 'gcos_mvp05_rt_test';
const F = {
  control: path.join(ROOT, 'infrastructure/db/postgres_migration_ledger_control_v2.sql'),
  baseline: path.join(ROOT, 'infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql'),
  ext23: path.join(HERE, '../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/0023_REGISTRY_EXTENSION_V2.sql'),
  ext24: path.join(HERE, '0024_REGISTRY_EXTENSION_V2.sql'),
  up23: path.join(ROOT, 'infrastructure/db/0023_payment_event_intake.sql'),
  up24: path.join(ROOT, 'infrastructure/db/0024_financial_ledger.sql'),
  down24: path.join(ROOT, 'infrastructure/db/0024_financial_ledger.down.sql'),
};
const SHA = {
  up23: '7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8',
  up24: 'f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d',
  down24: 'fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5',
};
function readPassword() {
  const v = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    v[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  if (!v.POSTGRES_PASSWORD) throw new Error('PG_PASSWORD_MISSING');
  return v.POSTGRES_PASSWORD;
}
function sha(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
function stripTx(sql) { return sql.split(/\r?\n/).filter((l) => !['BEGIN;', 'COMMIT;'].includes(l.trim())).join('\n'); }

async function apply(pool, id, direction, file, expected, evidence) {
  const digest = sha(file);
  if (digest !== expected) throw new Error(`SHA_MISMATCH:${id}:${direction}`);
  const c = await pool.connect();
  let attempt = null;
  try {
    await c.query('BEGIN');
    const b = await c.query('SELECT public.gcos_migration_attempt_begin_v2($1,$2,$3,$4)', [id, direction, digest, evidence]);
    attempt = b.rows[0].gcos_migration_attempt_begin_v2;
    await c.query('SELECT public.gcos_migration_assert_attempt_allowed_v2($1,$2)', [attempt, digest]);
    await c.query(stripTx(fs.readFileSync(file, 'utf8')));
    await c.query('SELECT public.gcos_migration_mark_applied_v2($1,$2,$3)', [attempt, digest, evidence]);
    await c.query('SELECT public.gcos_migration_attempt_finish_v2($1,$2,NULL,NULL,$3)', [attempt, 'SUCCEEDED', evidence]);
    await c.query('COMMIT');
    return { attempt: Number(attempt), direction, generation: (await current(pool, id)).generation };
  } catch (e) {
    await c.query('ROLLBACK');
    if (attempt !== null) {
      try { await c.query('SELECT public.gcos_migration_attempt_finish_v2($1,$2,$3,$4,$5)', [attempt, 'FAILED', e.code ?? null, e.message ?? String(e), evidence]); } catch (_) { /* keep primary */ }
    }
    throw e;
  } finally { c.release(); }
}

async function current(pool, id) {
  const q = await pool.query('SELECT direction, generation, file_sha256 FROM public.gcos_migration_current_v2 WHERE migration_id=$1', [id]);
  return q.rows[0] ?? null;
}
async function snapshot(pool) {
  const q = await pool.query(
    `SELECT (SELECT count(*)::int FROM public.gcos_migration_registry_v2) registry,
            (SELECT count(*)::int FROM public.gcos_migration_current_v2) current,
            (SELECT count(*)::int FROM public.gcos_migration_applied_v2) applied,
            (SELECT count(*)::int FROM public.gcos_migration_attempt_v2) attempts,
            (SELECT count(*)::int FROM public.gcos_migration_attempt_v2 WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')) blocking`);
  return q.rows[0];
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const password = readPassword();
  const base = { host: HOST, port: PORT, user: ADMIN, password, ssl: false, connectionTimeoutMillis: 10000 };
  const postgres = new Pool({ ...base, database: 'postgres', application_name: 'gcos_fl_pg16_lifecycle_admin' });
  const out = { started_at: new Date().toISOString(), checks: {} };
  let mainPool = null;
  let lifePool = null;
  try {
    // Part 1: fail-closed DOWN on the nonempty validation database.
    mainPool = new Pool({ ...base, database: MAIN_DB, application_name: 'gcos_fl_pg16_down_failclosed' });
    const before = await snapshot(mainPool);
    const c = await mainPool.connect();
    let attempt = null;
    let observed = null;
    const evidence = 'GCOS-FL-PG16-RUNTIME-20261203:DOWN-FAIL-CLOSED';
    try {
      // Persist the attempt first so a failed migration can be recorded as FAILED.
      const b = await c.query('SELECT public.gcos_migration_attempt_begin_v2($1,$2,$3,$4)',
        ['0024_financial_ledger', 'DOWN', SHA.down24, evidence]);
      attempt = b.rows[0].gcos_migration_attempt_begin_v2;
      await c.query('BEGIN');
      await c.query('SELECT public.gcos_migration_assert_attempt_allowed_v2($1,$2)', [attempt, SHA.down24]);
      await c.query(stripTx(fs.readFileSync(F.down24, 'utf8')));
      await c.query('COMMIT');
      throw new Error('DOWN_UNEXPECTEDLY_SUCCEEDED');
    } catch (error) {
      observed = error && error.message ? error.message : String(error);
      try { await c.query('ROLLBACK'); } catch (_) { /* preserve original */ }
      if (attempt !== null) {
        await c.query('SELECT public.gcos_migration_attempt_finish_v2($1,$2,$3,$4,$5)',
          [attempt, 'FAILED', error.code ?? null, observed, evidence]);
      }
    } finally { c.release(); }
    if (!observed.includes('FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY')) throw new Error(`DOWN_NOT_FAIL_CLOSED:${observed}`);
    const after = await snapshot(mainPool);
    const currentAfter = await current(mainPool, '0024_financial_ledger');
    if (currentAfter.direction !== 'UP' || currentAfter.generation !== 1) throw new Error('DOWN_CHANGED_CURRENT_STATE');
    if (Number(after.blocking) !== 0) throw new Error(`BLOCKING_ATTEMPT_LEFT_OPEN:${JSON.stringify(after)}`);
    out.checks.down_fail_closed = {
      status: 'PASS', observed_error: observed, attempt: Number(attempt),
      ledger_before: before, ledger_after: after, current_after: currentAfter,
    };

    // Part 2: empty dedicated DB for controlled DOWN -> UP lifecycle.
    const exists = await postgres.query('SELECT 1 FROM pg_database WHERE datname=$1', [LIFECYCLE_DB]);
    if (exists.rowCount > 0) throw new Error('LIFECYCLE_DB_ALREADY_EXISTS');
    const active = await postgres.query('SELECT count(*)::int n FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()', [SOURCE_DB]);
    if (active.rows[0].n !== 0) throw new Error('SOURCE_HAS_ACTIVE_CONNECTIONS');
    await postgres.query(`CREATE DATABASE ${LIFECYCLE_DB} TEMPLATE ${SOURCE_DB} OWNER ${ADMIN}`);
    lifePool = new Pool({ ...base, database: LIFECYCLE_DB, application_name: 'gcos_fl_pg16_lifecycle' });
    await lifePool.query(fs.readFileSync(F.control, 'utf8'));
    await lifePool.query(fs.readFileSync(F.baseline, 'utf8'));
    const imported = await lifePool.query('SELECT public.gcos_migration_import_legacy_applied_v2($1)', ['GCOS-FL-PG16-LIFECYCLE:LEGACY-IMPORT']);
    if (Number(imported.rows[0].gcos_migration_import_legacy_applied_v2) < 24) throw new Error('LEGACY_IMPORT_INCOMPLETE');
    await lifePool.query(fs.readFileSync(F.ext23, 'utf8'));
    await lifePool.query(fs.readFileSync(F.ext24, 'utf8'));
    const steps = [];
    steps.push(await apply(lifePool, '0023_payment_event_intake', 'UP', F.up23, SHA.up23, 'GCOS-FL-PG16-LIFECYCLE'));
    steps.push(await apply(lifePool, '0024_financial_ledger', 'UP', F.up24, SHA.up24, 'GCOS-FL-PG16-LIFECYCLE'));
    steps.push(await apply(lifePool, '0024_financial_ledger', 'DOWN', F.down24, SHA.down24, 'GCOS-FL-PG16-LIFECYCLE'));
    steps.push(await apply(lifePool, '0024_financial_ledger', 'UP', F.up24, SHA.up24, 'GCOS-FL-PG16-LIFECYCLE'));
    const finalCurrent = await current(lifePool, '0024_financial_ledger');
    if (finalCurrent.direction !== 'UP' || finalCurrent.generation !== 3) throw new Error('LIFECYCLE_FINAL_GENERATION_INVALID');
    const objects = await lifePool.query(
      `SELECT to_regclass('public.financial_event') IS NOT NULL financial_event,
              to_regclass('public.journal') IS NOT NULL journal,
              (SELECT count(*)::int FROM public.financial_account) accounts`,
    );
    if (!objects.rows[0].financial_event || !objects.rows[0].journal || objects.rows[0].accounts !== 15) throw new Error('LIFECYCLE_OBJECTS_INVALID');
    out.checks.down_up_lifecycle = {
      status: 'PASS', steps, final_current: finalCurrent, objects_after: objects.rows[0],
      ledger_after: await snapshot(lifePool),
    };
    await lifePool.end();
    lifePool = null;
    await postgres.query(`DROP DATABASE ${LIFECYCLE_DB}`);
    out.checks.lifecycle_db_dropped = true;
    out.status = 'PASS';
  } catch (error) {
    out.status = 'FAIL';
    out.failure = { message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null };
  } finally {
    if (lifePool) await lifePool.end();
    if (mainPool) await mainPool.end();
    await postgres.end();
    out.finished_at = new Date().toISOString();
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({ status: out.status, failure: out.failure ?? null, out: OUT }, null, 2) + '\n');
    if (out.status !== 'PASS') process.exitCode = 1;
  }
}
main();
