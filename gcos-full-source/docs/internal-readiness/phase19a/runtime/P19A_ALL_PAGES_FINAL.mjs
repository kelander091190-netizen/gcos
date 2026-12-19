#!/usr/bin/env node
/**
 * Capture EVERY accessible page of the running desktop preview with real Edge
 * via CDP. Public pages are captured directly; merchant/platform dashboard
 * pages are captured after a real demo-account login (session cookie reuse).
 * Output: screenshots/ALL/*.png + FR_AFTER_ALL_PAGES.evidence.json
 */
import { spawn } from 'node:child_process';
import { readFileSync as _readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, '../screenshots/FINAL');
const BASE = 'http://127.0.0.1:3000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9299);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-all-pages-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, 'about:blank',
], { stdio: 'ignore' });

async function waitForTargets() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok && (await res.json()).some((t) => t.type === 'page')) return;
    } catch { /* not ready */ }
    await sleep(250);
  }
  throw new Error('EDGE_DEVTOOLS_TIMEOUT');
}

class Page {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id); this.pending.delete(msg.id);
        msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails.text ?? 'EXCEPTION');
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'EVAL_FAILED');
    return r.result.value;
  }
  async poll(expression, predicate, label) {
    for (let i = 0; i < 80; i += 1) {
      const v = await this.evaluate(expression);
      if (predicate(v)) return v;
      await sleep(150);
    }
    throw new Error(`POLL_TIMEOUT: ${label}`);
  }
  async navigate(url) {
    await this.send('Page.navigate', { url });
    await this.poll('document.readyState', (v) => v === 'complete', `load ${url}`);
  }
  close() { try { this.ws.close(); } catch { /* best effort */ } }
}

async function openPage(width = 1440, height = 900) {
  const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const page = new Page(ws);
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return page;
}

// Public/static pages (no auth). Chinese + W3 templates + storefront.
const PUBLIC_PAGES = [
  ['001-home', '/'],
  ['002-zh-home', '/zh'],
  ['003-login', '/login'],
  ['004-platform-login', '/platform/login'],
  ['005-register', '/register'],
  ['006-help', '/help'],
  ['007-zh-help', '/zh/help'],
  ['008-help-faq', '/help/faq'],
  ['009-zh-help-faq', '/zh/help/faq'],
  ['010-contact', '/contact'],
  ['011-zh-contact', '/zh/contact'],
  ['012-tpl-portfolio', '/w/p15-portfolio'],
  ['013-tpl-digital-store', '/w/p15-digital-store'],
  ['014-tpl-service-studio', '/w/p15-service-studio'],
  ['015-tpl-brand-landing', '/w/p15-brand-landing'],
  ['016-storefront', '/s/gcos-demo-store'],
  ['017-orders-guest', '/orders'],
  ['018-refunds-guest', '/refunds'],
  ['019-notifications-guest', '/notifications'],
  ['020-support-new', '/support/new'],
  ['021-support-tickets', '/support/tickets'],
];

// Merchant dashboard pages (after login).
const MERCHANT_PAGES = [
  ['M01-dashboard', '/dashboard'],
  ['M02-products', '/dashboard/products'],
  ['M03-products-new', '/dashboard/products/new'],
  ['M04-orders', '/dashboard/orders'],
  ['M05-fulfillment', '/dashboard/fulfillment'],
  ['M06-customers', '/dashboard/customers'],
  ['M07-transactions', '/dashboard/transactions'],
  ['M08-settlement', '/dashboard/settlement'],
  ['M09-refunds', '/dashboard/refunds'],
  ['M10-disputes', '/dashboard/disputes'],
  ['M11-reports', '/dashboard/reports'],
  ['M12-store', '/dashboard/store'],
  ['M13-website', '/dashboard/website'],
  ['M14-files', '/dashboard/files'],
  ['M15-notifications', '/dashboard/notifications'],
  ['M16-tickets', '/dashboard/tickets'],
  ['M17-settings', '/dashboard/settings'],
  ['M18-settings-profile', '/dashboard/settings/profile'],
  ['M19-settings-account', '/dashboard/settings/account'],
  ['M20-settings-identity', '/dashboard/settings/identity'],
  ['M21-settings-provider', '/dashboard/settings/provider'],
];

// Platform admin pages (after login).
const PLATFORM_PAGES = [
  ['P01-overview', '/platform'],
  ['P02-merchants', '/platform/merchants'],
  ['P03-stores', '/platform/stores'],
  ['P04-products', '/platform/products'],
  ['P05-orders', '/platform/orders'],
  ['P06-refunds', '/platform/refunds'],
  ['P07-disputes', '/platform/disputes'],
  ['P08-ledger', '/platform/ledger'],
  ['P09-reconciliation', '/platform/reconciliation'],
  ['P10-reports', '/platform/reports'],
  ['P11-risk', '/platform/risk'],
  ['P12-identity-cases', '/platform/identity/cases'],
  ['P13-users', '/platform/users'],
  ['P14-roles', '/platform/roles'],
  ['P15-audit', '/platform/audit'],
  ['P16-tickets', '/platform/tickets'],
  ['P17-notifications', '/platform/notifications'],
  ['P18-settings', '/platform/settings'],
  ['P19-system', '/platform/system'],
];


// Phase 19A: authenticate against the REAL API with isolated fictional
// accounts, then inject the session cookie via CDP. No credentials or tokens
// are ever printed or written to evidence.
async function apiLogin(page, accountKey) {
  // Reuse an already authenticated isolated session. Login is rate-limited;
  // repeated logins would hit AUTH_RATE_LIMITED (correct fail-closed behavior).
  const cacheFile = path.join(HERE, 'P19A_SESSION_CACHE.local.json');
  let value = null;
  try {
    const cache = JSON.parse(_readFileSync(cacheFile, 'utf8'));
    value = cache[accountKey] ?? null;
  } catch { /* cache absent */ }
  if (!value) throw new Error('SESSION_CACHE_MISSING');
  const cookieName = accountKey === 'platform' ? 'gcos_platform_session' : 'gcos_session';
  await page.send('Network.enable');
  await page.send('Network.deleteCookies', { name: cookieName, domain: '127.0.0.1', path: '/' });
  await page.send('Network.setCookie', {
    name: cookieName, value, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax',
  });
  return true;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  await waitForTargets();
  const page = await openPage();
  const results = [];
  const allErrors = [];

  async function capture(name, url, waitText) {
    try {
      await page.navigate(`${BASE}${url}`);
      if (waitText) {
        try { await page.poll('document.body.innerText', (v) => String(v).includes(waitText), `text ${name}`); }
        catch { /* page may not contain exact text; still capture */ }
      }
      // Wait for in-flight async content to settle so screenshots capture
      // the loaded state rather than a transient loading placeholder.
      for (let w = 0; w < 40; w += 1) {
        try {
          const busy = await page.evaluate(`(() => {
            const t = document.body?.innerText || '';
            return /加载中|loading\.\.\./i.test(t) && !/暂无|没有|共 |异常总数|全部|已支付|已完成/.test(t);
          })()`);
          if (!busy) break;
        } catch { /* ignore */ }
        await sleep(150);
      }
      await sleep(350);
      const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const buf = Buffer.from(shot.data, 'base64');
      const file = `${name}.png`;
      writeFileSync(path.join(OUT_DIR, file), buf);
      const metrics = await page.evaluate(`({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        title: document.title,
        bodyText: (document.body.innerText||'').slice(0,200)
      })`);
      results.push({
        name, url, file: `screenshots/FINAL/${file}`, bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        horizontalOverflow: metrics.scrollW > metrics.clientW + 2,
        title: metrics.title,
        previewText: metrics.bodyText.replace(/\s+/g, ' ').slice(0, 120),
      });
      const errs = page.errors.slice();
      allErrors.push(...errs.map((e) => `${name}: ${String(e).slice(0, 200)}`));
      page.errors.length = 0;
      console.log(`[OK] ${name}  ${url}  (${buf.length}B)`);
    } catch (e) {
      results.push({ name, url, error: String(e.message ?? e).slice(0, 300) });
      page.errors.length = 0;
      console.log(`[ERR] ${name}  ${url}  ${String(e.message ?? e).slice(0, 120)}`);
    }
  }

  // 1. Public pages
  for (const [name, url] of PUBLIC_PAGES) await capture(name, url);

  // 2. Merchant login via demo button, then dashboard pages
  await apiLogin(page, 'owner');
  await page.navigate(`${BASE}/dashboard`);
  await page.poll('document.body.innerText', (v) => String(v).includes('经营'), 'merchant dashboard loaded');
  for (const [name, url] of MERCHANT_PAGES) await capture(name, url);

  // 3. Platform login via demo button, then platform pages
  await apiLogin(page, 'platform');
  await page.navigate(`${BASE}/platform`);
  await page.poll('document.body.innerText', (v) => String(v).includes('运营'), 'platform dashboard loaded');
  for (const [name, url] of PLATFORM_PAGES) await capture(name, url);

  const ok = results.filter((r) => !r.error);
  const errs = results.filter((r) => r.error);
  const output = {
    generated_at: new Date().toISOString(),
    base_url: BASE,
    browser: 'Microsoft Edge headless via CDP',
    viewport: '1440x900',
    total: results.length,
    captured: ok.length,
    failed: errs.length,
    console_errors: allErrors,
    pages: results,
    status: errs.length === 0 && allErrors.length === 0 ? 'PASS' : (errs.length === 0 ? 'PASS_WITH_CONSOLE_ERRORS' : 'PARTIAL'),
  };
  writeFileSync(path.join(HERE, 'P19A_FINAL.evidence.json'), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    status: output.status, total: output.total, captured: ok.length,
    failed: errs.length, console_errors: allErrors.length,
  }, null, 2));
  page.close();
}

try { await main(); } finally {
  edge.kill('SIGTERM');
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
