'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const DB = 'gcos_fl_pg16_rt_001';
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
  const p = new Pool({ host: '127.0.0.1', port: 55432, user: 'gcos_test_admin',
    password: env.POSTGRES_PASSWORD, database: DB, ssl: false, max: 2 });
  for (const fn of ['gcos_financial_record_event', 'gcos_financial_transition_event', 'gcos_financial_idempotency_finalize', 'gcos_financial_write_audit']) {
    const r = await p.query("SELECT prosrc FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace", [fn]);
    const src = r.rows[0]?.prosrc || '';
    const requiresEventId = /v_event_id TEXT := p_payload->>'eventId'/.test(src) ||
      /p_payload->>'eventId'/.test(src);
    const guard = /FINANCIAL_EVENT_ID_INVALID/.test(src);
    console.log(`${fn}: eventIdRef=${requiresEventId} idGuard=${guard} len=${src.length}`);
  }
  await p.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
