'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'DATABASE_SETUP.json');
const HOST = '127.0.0.1';
const PORT = 55432;
const ADMIN_USER = 'gcos_test_admin';
const SOURCE_DB = 'gcos_mvp05_rt_test';
const TARGET_DB = 'gcos_fl_pg16_rt_001';

const FILES = {
  control: path.join(ROOT, 'infrastructure/db/postgres_migration_ledger_control_v2.sql'),
  baseline: path.join(ROOT, 'infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql'),
  ext0023: path.join(HERE, '../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/0023_REGISTRY_EXTENSION_V2.sql'),
  ext0024: path.join(HERE, '0024_REGISTRY_EXTENSION_V2.sql'),
  up0023: path.join(ROOT, 'infrastructure/db/0023_payment_event_intake.sql'),
  down0023: path.join(ROOT, 'infrastructure/db/0023_payment_event_intake.down.sql'),
  up0024: path.join(ROOT, 'infrastructure/db/0024_financial_ledger.sql'),
  down0024: path.join(ROOT, 'infrastructure/db/0024_financial_ledger.down.sql'),
};

const EXPECTED = {
  up0023: '7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8',
  down0023: '82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4',
  up0024: 'f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d',
  down0024: 'fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5',
};

function sha(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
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
function stripTx(sql) {
  return sql.split(/\r?\n/).filter((line) => !['BEGIN;', 'COMMIT;'].includes(line.trim())).join('\n');
}

async function ledgerSnapshot(pool) {
  const summary = await pool.query(
    `SELECT
       (SELECT count(*)::int FROM public.gcos_migration_registry_v2) AS registry,
       (SELECT count(*)::int FROM public.gcos_migration_current_v2) AS current,
       (SELECT count(*)::int FROM public.gcos_migration_applied_v2) AS applied,
       (SELECT count(*)::int FROM public.gcos_migration_attempt_v2) AS attempts,
       (SELECT count(*)::int FROM public.gcos_migration_attempt_v2
         WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')) AS blocking_attempts`,
  );
  const rows = await pool.query(
    `SELECT migration_id, direction, generation, file_sha256, evidence_ref
       FROM public.gcos_migration_current_v2
      WHERE migration_id IN ('0023_payment_event_intake','0024_financial_ledger')
      ORDER BY migration_id`,
  );
  return { ...summary.rows[0], extensions: rows.rows };
}

async function applyMigration(pool, migrationId, direction, filePath, expectedSha, evidencePrefix) {
  const digest = sha(filePath);
  if (digest !== expectedSha) throw new Error(`SHA_MISMATCH_${migrationId}_${direction}`);
  const client = await pool.connect();
  let attemptId = null;
  try {
    await client.query('BEGIN');
    const b = await client.query(
      'SELECT public.gcos_migration_attempt_begin_v2($1,$2,$3,$4)',
      [migrationId, direction, digest, `${evidencePrefix}:${migrationId}:${direction}`],
    );
    attemptId = b.rows[0].gcos_migration_attempt_begin_v2;
    await client.query('SELECT public.gcos_migration_assert_attempt_allowed_v2($1,$2)', [attemptId, digest]);
    await client.query(stripTx(fs.readFileSync(filePath, 'utf8')));
    await client.query('SELECT public.gcos_migration_mark_applied_v2($1,$2,$3)', [attemptId, digest, evidencePrefix]);
    await client.query(
      'SELECT public.gcos_migration_attempt_finish_v2($1,$2,NULL,NULL,$3)',
      [attemptId, 'SUCCEEDED', evidencePrefix],
    );
    await client.query('COMMIT');
    return { attempt_id: Number(attemptId), sha256: digest, result: 'SUCCEEDED' };
  } catch (error) {
    await client.query('ROLLBACK');
    if (attemptId !== null) {
      try {
        await client.query(
          'SELECT public.gcos_migration_attempt_finish_v2($1,$2,$3,$4,$5)',
          [attemptId, 'FAILED', error && error.code ? error.code : null,
            error && error.message ? error.message : String(error), evidencePrefix],
        );
      } catch (finishError) {
        // Preserve the primary error; the open attempt is recorded in the result.
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const password = readPassword();
  const base = { host: HOST, port: PORT, user: ADMIN_USER, password, ssl: false, connectionTimeoutMillis: 10000 };
  const admin = new Pool({ ...base, database: 'postgres', application_name: 'gcos_fl_pg16_setup_admin' });
  const out = {
    started_at: new Date().toISOString(),
    target: { host: HOST, port: PORT, database: TARGET_DB, user: ADMIN_USER },
    source: SOURCE_DB,
    files: {},
    checks: {},
  };

  let targetPool = null;
  try {
    for (const [key, file] of Object.entries(FILES)) out.files[key] = { path: path.relative(ROOT, file).replace(/\\/g, '/'), sha256: sha(file) };
    for (const key of ['up0023', 'down0023', 'up0024', 'down0024']) {
      if (out.files[key].sha256 !== EXPECTED[key]) throw new Error(`EXPECTED_SHA_MISMATCH:${key}`);
    }

    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [TARGET_DB]);
    if (exists.rowCount > 0) throw new Error('TARGET_DATABASE_ALREADY_EXISTS');
    const active = await admin.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`,
      [SOURCE_DB],
    );
    out.checks.source_active_connections = active.rows[0].n;
    if (active.rows[0].n !== 0) throw new Error('SOURCE_DATABASE_HAS_ACTIVE_CONNECTIONS');

    await admin.query(`CREATE DATABASE ${TARGET_DB} TEMPLATE ${SOURCE_DB} OWNER ${ADMIN_USER}`);
    out.checks.database_created = true;

    targetPool = new Pool({ ...base, database: TARGET_DB, application_name: 'gcos_fl_pg16_setup_target' });
    const identity = await targetPool.query(
      `SELECT current_database() AS db, current_user AS db_user, session_user AS session_user,
              current_setting('server_version') AS server_version`,
    );
    out.checks.target_identity = identity.rows[0];
    if (identity.rows[0].db !== TARGET_DB) throw new Error('TARGET_IDENTITY_MISMATCH');

    // Install authoritative V2 control structures and seed 0001-0022 registry.
    await targetPool.query(fs.readFileSync(FILES.control, 'utf8'));
    out.checks.control_installed = true;
    await targetPool.query(fs.readFileSync(FILES.baseline, 'utf8'));
    out.checks.baseline_extension_installed = true;

    const imported = await targetPool.query(
      'SELECT public.gcos_migration_import_legacy_applied_v2($1)',
      ['GCOS-FL-PG16-RUNTIME-20261203:LEGACY-APPLIED-IMPORT'],
    );
    out.checks.legacy_imported = Number(imported.rows[0].gcos_migration_import_legacy_applied_v2);
    if (out.checks.legacy_imported < 24) throw new Error('LEGACY_IMPORT_INCOMPLETE');

    await targetPool.query(fs.readFileSync(FILES.ext0023, 'utf8'));
    await targetPool.query(fs.readFileSync(FILES.ext0024, 'utf8'));
    out.checks.extensions_registered = true;
    out.checks.ledger_after_registration = await ledgerSnapshot(targetPool);

    out.checks.up0023 = await applyMigration(
      targetPool, '0023_payment_event_intake', 'UP', FILES.up0023, EXPECTED.up0023,
      'GCOS-FL-PG16-RUNTIME-20261203',
    );
    out.checks.ledger_after_0023 = await ledgerSnapshot(targetPool);

    out.checks.up0024 = await applyMigration(
      targetPool, '0024_financial_ledger', 'UP', FILES.up0024, EXPECTED.up0024,
      'GCOS-FL-PG16-RUNTIME-20261203',
    );
    out.checks.ledger_after_0024 = await ledgerSnapshot(targetPool);

    out.status = 'PASS';
  } catch (error) {
    out.status = 'FAIL';
    out.failure = { name: error && error.name ? error.name : 'Error', message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null };
  } finally {
    if (targetPool) await targetPool.end();
    await admin.end();
    out.finished_at = new Date().toISOString();
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({ status: out.status, database: TARGET_DB, failure: out.failure ?? null, out: OUT }, null, 2) + '\n');
    if (out.status !== 'PASS') process.exitCode = 1;
  }
}

main();
