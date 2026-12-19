#!/usr/bin/env node
/**
 * Phase-3 P0 cross-process outbox verification against the dedicated isolated
 * PG16 database gcos_phase3_runtime_integration_001 (0031 applied).
 *
 * This runs as a SEPARATE Node process from the API and from the seed script:
 *   - Worker A claims + delivers (NOOP) + marks SENT via the compiled
 *     PostgresOutboxRelay (apps/worker/dist/postgres-outbox-source.js).
 *   - The DB state is the only coordination channel (no shared memory).
 * No real email/SMS/HTTP/webhook is sent. APP_DB_PASSWORD is read from env only.
 */
const { Pool } = require('pg');
const path = require('node:path');

const APP = process.env.GCOS_PHASE3_APP_PASSWORD;
if (!APP) throw new Error('GCOS_PHASE3_APP_PASSWORD_REQUIRED');
const {
  PostgresOutboxRelay,
  PostgresOutboxSource,
} = require(path.resolve(__dirname, '../../../apps/worker/dist/postgres-outbox-source.js'));

const DB = 'gcos_phase3_runtime_integration_001';
const pool = new Pool({
  host: '127.0.0.1', port: 55432, database: DB,
  user: 'gcos_app', password: APP, ssl: false, max: 3,
});

async function main() {
  const out = {};
  const scenario = process.argv[2] || 'worker-a';
  const opts = { pool, workerId: scenario, leaseMs: 3000, maxAttempts: 3, batchSize: 30 };

  // 1) listPending is a pure read (source path used by status inspection).
  const src = new PostgresOutboxSource(opts);
  out.pendingBefore = (await src.listPending()).map((e) => e.id);

  // 2) Full claim -> NOOP deliver -> mark lifecycle from THIS process.
  const relay = new PostgresOutboxRelay(opts);
  const NOOP = { deliver: async () => 'SENT' };
  out.run = await relay.runOnce(NOOP);

  // 3) Read back authoritative state from PG (cross-process evidence).
  const r = await pool.query(
    `SELECT id, status, attempts, lease_owner, generation
       FROM public.ops_outbox_entry
      WHERE dedupe_key LIKE 'phase3-cross-%'
      ORDER BY dedupe_key`,
  );
  out.rows = r.rows;
  out.workerId = scenario;
  console.log(JSON.stringify(out, null, 2));
}

main()
  .catch((e) => { console.error(JSON.stringify({ error: e.message })); process.exitCode = 1; })
  .finally(() => pool.end());
