#!/usr/bin/env node
/** Read-only diagnostic for the isolated platform E2E 5xx gap. No secrets printed. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const creds = JSON.parse(
  readFileSync(path.join(ROOT, 'docs/internal-readiness/phase15/runtime/P15_TEST_CREDENTIALS.local.json'), 'utf8'),
).accounts.platform;
const API = 'http://127.0.0.1:3102/api/v1';

const login = await fetch(`${API}/platform/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: creds.email, password: creds.password }),
});
const raw = login.headers.get('set-cookie') ?? '';
const cookie = raw.split(',').map((part) => part.split(';')[0]).join('; ');
console.log(JSON.stringify({ login: login.status, cookie_present: cookie.length > 0 }));
for (const route of ['/platform/refunds', '/platform/risk', '/platform/ledger', '/platform/reconciliation']) {
  try {
    const r = await fetch(`${API}${route}`, { headers: { cookie } });
    const text = await r.text();
    console.log(JSON.stringify({ route, status: r.status, body: text.slice(0, 300) }));
  } catch (e) {
    console.log(JSON.stringify({ route, status: 'THREW', error: String(e).slice(0, 200) }));
  }
}
