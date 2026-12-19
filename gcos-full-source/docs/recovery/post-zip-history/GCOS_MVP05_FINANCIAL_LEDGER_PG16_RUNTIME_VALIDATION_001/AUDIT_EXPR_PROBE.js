'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../../../..');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
function envValues() { const v = {}; for (const l of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) { const t = l.trim(); if (!t || t.startsWith('#') || !t.includes('=')) continue; const i = t.indexOf('='); v[t.slice(0, i).trim()] = t.slice(i + 1).trim(); } return v; }
async function main() {
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const v = envValues();
  const p = new Pool({ host: '127.0.0.1', port: 55432, user: 'gcos_test_admin', password: v.POSTGRES_PASSWORD, database: 'gcos_fl_pg16_rt_001', ssl: false });
  const payload = JSON.stringify({ auditId: '', targetTable: 'financial_event', targetId: 'T', afterDigest: 'a'.repeat(64) });
  const tests = [
    ['bare_expr_as_in_function', `SELECT substr(md5('financial-audit:' || coalesce($1::jsonb->>'auditId', '') || ':' || $1::jsonb->>'targetTable' || ':' || $1::jsonb->>'targetId' || ':' || $1::jsonb->>'afterDigest'), 1, 26)`],
    ['parenthesized', `SELECT substr(md5('financial-audit:' || coalesce(($1::jsonb->>'auditId'), '') || ':' || ($1::jsonb->>'targetTable') || ':' || ($1::jsonb->>'targetId') || ':' || ($1::jsonb->>'afterDigest')), 1, 26)`],
    ['precedence_probe', `SELECT 'x' || $1::jsonb->>'targetTable' AS v`],
  ];
  for (const [name, sql] of tests) {
    try { const r = await p.query(sql, [payload]); console.log(`${name}: OK ${JSON.stringify(r.rows[0])}`); }
    catch (e) { console.log(`${name}: ERR ${e.code} ${e.message}`); }
  }
  await p.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
