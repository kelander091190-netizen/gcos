#!/usr/bin/env node
/**
 * GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION — Stage E / task #72 (E5).
 *
 * Real-browser client XHR verification for the Next.js /api/* rewrite and the
 * API_UPSTREAM build/runtime contract. Uses the repo-declared `playwright-core`
 * with the locally installed Microsoft Edge in headless mode (no downloads).
 *
 * NO real credentials: the login case uses a throwaway probe (e.g. __xhr_probe__)
 * and only asserts that the request is rewritten to the API host and returns a
 * JSON content-type — never a successful authentication.
 *
 * Preconditions:
 *   - Web (production `next start`) built/running with API_UPSTREAM explicitly set
 *     to the local API base, and the local API running.
 *   - For case 4, a second Web instance (or restart) with a DIFFERENT API_UPSTREAM.
 *
 * Env:
 *   GCOS_XHR_WEB_BASE     default http://127.0.0.1:3104  (web origin)
 *   GCOS_XHR_API_BASE     default http://127.0.0.1:3103  (expected rewrite target)
 *   GCOS_XHR_WEB_BASE_2   optional second web origin with a different upstream (case 4)
 *   PHASE_E_EDGE_EXE      default C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe
 *   GCOS_XHR_OUT          default /e/tmp/gcos_task72_xhr_verify.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const WEB = (process.env.GCOS_XHR_WEB_BASE ?? 'http://127.0.0.1:3104').replace(/\/+$/, '');
const API = (process.env.GCOS_XHR_API_BASE ?? 'http://127.0.0.1:3103').replace(/\/+$/, '');
const WEB2 = process.env.GCOS_XHR_WEB_BASE_2
  ? process.env.GCOS_XHR_WEB_BASE_2.replace(/\/+$/, '')
  : null;
const EDGE =
  process.env.PHASE_E_EDGE_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const OUT = process.env.GCOS_XHR_OUT ?? '/e/tmp/gcos_task72_xhr_verify.json';

const results = [];
const notes = [];
function assert(id, title, cond, detail) {
  results.push({ id, title, pass: Boolean(cond), detail: detail ?? '' });
}

function apiHost(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}
function isJson(headers) {
  const ct = (headers['content-type'] ?? headers['Content-Type'] ?? '').toLowerCase();
  return ct.includes('application/json');
}

function attachCapture(page, bucket) {
  page.on('request', (req) => {
    const u = req.url();
    if (u.includes('/api/')) bucket.requests.push({ url: u, method: req.method() });
  });
  page.on('response', (res) => {
    const u = res.url();
    if (u.includes('/api/')) {
      bucket.responses.push({ url: u, status: res.status(), headers: res.headers() });
    }
  });
  page.on('requestfailed', (req) => bucket.failed.push({ url: req.url(), error: req.failure()?.errorText }));
  page.on('console', (m) => {
    if (m.type() === 'error' && /cors|access-control/i.test(m.text())) bucket.corsErrors.push(m.text());
  });
}

let browser;
let exitCode = 1;
try {
  if (!fs.existsSync(EDGE)) throw new Error(`Edge not found: ${EDGE}`);
  browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const context = await browser.newContext();

  // Case 1: login XHR is rewritten to the API host and returns JSON (no real login).
  {
    const page = await context.newPage();
    const b = { requests: [], responses: [], failed: [], corsErrors: [] };
    attachCapture(page, b);
    await page.goto(WEB + '/login', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    // Trigger a same-origin /api/* call with a throwaway credential via fetch in page context.
    await page.evaluate(async () => {
      try {
        await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: '__xhr_probe__@example.invalid', password: '__xhr_probe__' }),
        });
      } catch {
        /* network assertion is done from captured events, not this result */
      }
    });
    await page.waitForTimeout(800);
    const login = b.responses.find((r) => r.url.includes('/api/auth/login'));
    // A Next.js rewrite is server-side and transparent: the browser observes the
    // SAME-ORIGIN /api/* URL, never the upstream host. Proof of a working rewrite
    // is therefore a same-origin URL that returns a JSON contract (not the SPA
    // HTML fallback), plus no default-3102 leak (XHR-5a).
    assert('XHR-1a', 'login /api/* observed same-origin (server-side rewrite)', !!login && apiHost(login.url) === apiHost(WEB),
      login ? `resp host=${apiHost(login.url)} origin=${apiHost(WEB)} (upstream ${apiHost(API)} hidden as designed)` : 'no response captured');
    assert('XHR-1b', 'login response is JSON content-type', !!login && isJson(login.headers),
      login ? String(login.headers['content-type'] ?? '') : 'no response');
    assert('XHR-1c', 'no CORS console error', b.corsErrors.length === 0, b.corsErrors.join(' | '));
    await page.close();
  }

  // Case 2: GET /api/health reaches upstream and returns JSON.
  {
    const page = await context.newPage();
    const b = { requests: [], responses: [], failed: [], corsErrors: [] };
    attachCapture(page, b);
    await page.goto(WEB + '/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.evaluate(async () => {
      try { await fetch('/api/health', { method: 'GET' }); } catch { /* captured below */ }
    });
    await page.waitForTimeout(800);
    const health = b.responses.find((r) => r.url.includes('/api/health'));
    assert('XHR-2a', 'health /api/* observed same-origin (server-side rewrite)', !!health && apiHost(health.url) === apiHost(WEB),
      health ? `resp host=${apiHost(health.url)} origin=${apiHost(WEB)}` : 'no response');
    assert('XHR-2b', 'health JSON content-type', !!health && isJson(health.headers),
      health ? String(health.headers['content-type'] ?? '') : 'no response');
    await page.close();
  }

  // Case 3: unknown /api/* path returns upstream JSON 404 contract (not Next default HTML).
  {
    const page = await context.newPage();
    const b = { requests: [], responses: [], failed: [], corsErrors: [] };
    attachCapture(page, b);
    await page.goto(WEB + '/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.evaluate(async () => {
      try { await fetch('/api/__gcos_xhr_missing__', { method: 'GET' }); } catch { /* captured below */ }
    });
    await page.waitForTimeout(800);
    const miss = b.responses.find((r) => r.url.includes('/api/__gcos_xhr_missing__'));
    assert('XHR-3a', 'unknown path observed same-origin (server-side rewrite)', !!miss && apiHost(miss.url) === apiHost(WEB),
      miss ? `resp host=${apiHost(miss.url)} origin=${apiHost(WEB)}` : 'no response');
    assert('XHR-3b', 'unknown path JSON 404 contract', !!miss && isJson(miss.headers) && miss.status === 404,
      miss ? `status=${miss.status} ct=${miss.headers['content-type'] ?? ''}` : 'no response');
    await page.close();
  }

  // Case 4: rewrite target follows runtime API_UPSTREAM (requires a second web origin
  // built/running with a different upstream). Skipped-with-note if not configured.
  if (WEB2) {
    const page = await context.newPage();
    const b = { requests: [], responses: [], failed: [], corsErrors: [] };
    attachCapture(page, b);
    await page.goto(WEB2 + '/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    await page.evaluate(async () => {
      try { await fetch('/api/health', { method: 'GET' }); } catch { /* captured below */ }
    });
    await page.waitForTimeout(800);
    const h2 = b.responses.find((r) => r.url.includes('/api/health'));
    // The browser cannot see the upstream host through a rewrite. What it CAN
    // prove is that the second web origin also serves a JSON /api/* contract.
    // Strict proof that the target followed a changed API_UPSTREAM requires a
    // server-side upstream marker endpoint; recorded here as a limitation.
    assert('XHR-4a', 'second web origin serves JSON /api/* contract', !!h2 && isJson(h2.headers),
      h2 ? `resp host=${apiHost(h2.url)} ct=${h2.headers['content-type'] ?? ''}` : 'no response');
    notes.push('XHR-4 LIMITATION: browser-side URL cannot reveal rewrite upstream host; a server-side marker endpoint is needed to strictly prove runtime API_UPSTREAM switch. Do not treat XHR-4a as strict upstream proof.');
    await page.close();
  } else {
    notes.push('XHR-4 SKIPPED: GCOS_XHR_WEB_BASE_2 not set (needs second web with different runtime API_UPSTREAM). NOT a PASS.');
  }

  // Cross-cutting: no default localhost:3102 leaked to browser JS bundle.
  {
    const page = await context.newPage();
    const b = { requests: [], responses: [], failed: [], corsErrors: [] };
    attachCapture(page, b);
    await page.goto(WEB + '/login', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    const leakedTo3102 = b.requests.some((r) => apiHost(r.url) === '127.0.0.1:3102') && apiHost(API) !== '127.0.0.1:3102';
    assert('XHR-5a', 'no request leaked to default 127.0.0.1:3102', !leakedTo3102,
      leakedTo3102 ? 'default upstream address observed in requests' : 'clean');
    await page.close();
  }

  // A documented SKIP (with explicit "NOT a PASS" marker) is recorded honestly
  // but does not turn executed cases into failures. Hard failures => exit 1.
  exitCode = results.every((r) => r.pass) ? 0 : 1;
} catch (err) {
  notes.push(`FATAL: ${String(err)}`);
  exitCode = 1;
} finally {
  if (browser) await browser.close();
}

const payload = {
  verifiedAt: new Date().toISOString(),
  webBase: WEB,
  apiBase: API,
  secondWebBase: WEB2,
  edge: EDGE,
  results,
  notes,
  passed: results.filter((r) => r.pass).length,
  failed: results.filter((r) => !r.pass).length,
  exitCode,
  disclaimer: 'No real credentials; login case is a throwaway probe asserting rewrite/JSON only. Results pending team-lead confirmation before evidence archival.',
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(payload, null, 2));
console.log(JSON.stringify({ passed: payload.passed, failed: payload.failed, exitCode, out: OUT, notes }, null, 2));
process.exit(exitCode);
