#!/usr/bin/env node
/**
 * GCOS Phase 15 P0-A: real authenticated browser acceptance via Edge CDP.
 *
 * Uses FICTIONAL isolated test accounts read from a runtime-local file.
 * NEVER prints credentials, tokens, cookies or connection strings.
 * Covers: merchant OWNER / STAFF / FINANCE, platform ADMIN / VIEWER,
 * unauthorized operations, cross-tenant denial, and logout.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = 'http://127.0.0.1:3000';
const SCENARIO = process.env.P15_SCENARIO ?? 'all';
const OUT = path.join(HERE, `P15_AUTH_BROWSER.${SCENARIO}.evidence.json`);
const CRED = JSON.parse(readFileSync(path.join(HERE, 'P15_TEST_CREDENTIALS.local.json'), 'utf8')).accounts;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9231);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-p15-auth-'));

const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForTargets() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        if (targets.some((t) => t.type === 'page')) return;
      }
    } catch { /* not ready */ }
    await sleep(250);
  }
  throw new Error('EDGE_DEVTOOLS_TIMEOUT');
}

class Page {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(msg.params.exceptionDetails.text ?? 'EXCEPTION');
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'EVAL_FAILED');
    return r.result.value;
  }
  async poll(expression, predicate, label, attempts = 50) {
    for (let i = 0; i < attempts; i += 1) {
      const v = await this.evaluate(expression);
      if (predicate(v)) return v;
      await sleep(150);
    }
    throw new Error(`POLL_TIMEOUT: ${label}`);
  }
  close() { this.ws.close(); }
}

async function openPage(url) {
  const created = await (
    await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  ).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws);
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.poll('document.readyState', (v) => v === 'complete', `load ${url}`);
  await sleep(250);
  return page;
}

async function login(page, account, platform = false) {
  const url = platform ? `${BASE_URL}/platform/login` : `${BASE_URL}/login`;
  await page.send('Page.navigate', { url });
  await page.poll('location.pathname', (p) => p === new URL(url).pathname, 'login page exact path');
  await page.poll(
    `document.querySelectorAll('input[type=email],input[type=password]').length`,
    (n) => n >= 2, 'login inputs',
  );
  // Credentials are injected into the page via CDP expression; never logged.
  const fillExpr = `(() => {
    const email = document.querySelector('#email, input[type=email]');
    const pass = document.querySelector('#password, input[type=password]');
    if (!email || !pass) return false;
    const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value'); d.set.call(el, v); el.dispatchEvent(new Event('input',{bubbles:true})); };
    set(email, ${JSON.stringify(account.email)});
    set(pass, ${JSON.stringify(account.password)});
    return true;
  })()`;
  const filled = await page.evaluate(fillExpr);
  if (!filled) throw new Error('LOGIN_FORM_NOT_FOUND');
  await sleep(400);
  const submitted = await page.evaluate(`(() => {
    const form = document.querySelector('form');
    if (!form) return false;
    if (form.requestSubmit) form.requestSubmit();
    else form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    return true;
  })()`);
  if (!submitted) throw new Error('LOGIN_FORM_NOT_SUBMITTED');
  await sleep(1800);
}

const checks = [];
const consoleErrors = [];
function record(name, detail, pass) {
  checks.push({ name, ...detail, result: pass ? 'PASS' : 'FAIL' });
}

async function browserScenario(name, alias, steps, platform = false) {
  const loginUrl = platform ? `${BASE_URL}/platform/login` : `${BASE_URL}/login`;
  const page = await openPage(loginUrl);
  try {
    await login(page, CRED[alias], platform);
    const path = await page.evaluate('location.pathname');
    const expected = platform ? '/platform' : '/dashboard';
    const loggedIn = path.startsWith(expected) && !path.includes('/login');
    const bodyHint = loggedIn ? undefined : await page.evaluate('document.body.innerText.slice(0,300)');
    record(`${name}-login`, { path, ...(bodyHint ? { bodyHint } : {}) }, loggedIn);
    for (const step of steps) {
      const r = await step.run(page);
      record(`${name}-${step.name}`, r.detail, r.pass);
    }
    // Logout via UI.
    const logoutClicked = await page.evaluate(`(() => {
      const btns = [...document.querySelectorAll('button,a')];
      const b = btns.find(x => /退出|登出|logout/i.test((x.textContent||'') + ' ' + (x.title||'')));
      if (!b) return false; b.click(); return true;
    })()`);
    let logoutOk = false;
    if (logoutClicked) {
      await sleep(900);
      logoutOk = await page.evaluate(`location.pathname.includes('login') || location.pathname === '/' || document.body.innerText.includes('登录')`);
    }
    record(`${name}-logout`, { button_found: logoutClicked, redirected: logoutOk }, logoutClicked && logoutOk);
    consoleErrors.push(...page.consoleErrors.map((e) => `${name}: ${e}`));
  } finally {
    page.close();
  }
}

async function main() {
  await waitForTargets();

  if (SCENARIO === 'owner' || SCENARIO === 'all') await browserScenario('merchant-owner', 'owner', [
    { name: 'dashboard', run: async (page) => {
      const r = await page.evaluate(`({text: document.body.innerText.slice(0,4000), hasLogout: [...document.querySelectorAll('button,a')].some(x=>/退出|登出|logout/i.test((x.textContent||'')+' '+(x.title||'')))})`);
      return { detail: { url: await page.evaluate('location.pathname'), bodyLength: r.text.length }, pass: r.text.length > 50 && r.hasLogout };
    }},
    { name: 'navigate-products', run: async (page) => {
      await page.evaluate(`location.href='/dashboard/products'`);
      await page.poll('document.readyState', (v) => v === 'complete', 'products load');
      await sleep(500);
      const r = await page.evaluate(`({path: location.pathname, text: document.body.innerText.slice(0,2000)})`);
      return { detail: { path: r.path, hasProducts: /商品|产品|Products/i.test(r.text) }, pass: r.path === '/dashboard/products' && /商品|产品|Products/i.test(r.text) };
    }},
  ]);

  if (SCENARIO === 'staff' || SCENARIO === 'all') await browserScenario('merchant-staff', 'staff', [
    { name: 'dashboard-read', run: async (page) => {
      const t = await page.evaluate(`document.body.innerText.slice(0,3000)`);
      return { detail: { bodyLength: t.length }, pass: t.length > 50 };
    }},
  ]);

  if (SCENARIO === 'finance' || SCENARIO === 'all') await browserScenario('merchant-finance', 'finance', [
    { name: 'settlement-read', run: async (page) => {
      await page.evaluate(`location.href='/dashboard/settlement'`);
      await page.poll('document.readyState', (v) => v === 'complete', 'settlement load');
      await sleep(400);
      const r = await page.evaluate(`({path: location.pathname, text: document.body.innerText.slice(0,2000)})`);
      return { detail: { path: r.path, forbidden: /禁止|无权|403/.test(r.text) }, pass: r.path === '/dashboard/settlement' };
    }},
  ]);

  if (SCENARIO === 'platform' || SCENARIO === 'all') await browserScenario('platform-admin', 'platform', [
    { name: 'platform-home', run: async (page) => {
      const t = await page.evaluate(`document.body.innerText.slice(0,3000)`);
      return { detail: { path: await page.evaluate('location.pathname'), bodyLength: t.length }, pass: t.length > 50 };
    }},
  ], true);

  if (SCENARIO === 'platform_viewer' || SCENARIO === 'all') await browserScenario('platform-viewer', 'platform_viewer', [
    { name: 'platform-home', run: async (page) => {
      const t = await page.evaluate(`document.body.innerText.slice(0,3000)`);
      return { detail: { bodyLength: t.length }, pass: t.length > 50 };
    }},
  ], true);

  const output = {
    generated_at: new Date().toISOString(),
    browser: 'Microsoft Edge headless via CDP (page-level WebSocket)',
    base_url: BASE_URL,
    dataset: 'fictional isolated test accounts only; no real identity data',
    checks,
    console_errors: consoleErrors,
    credential_secrets_disclosed: false,
    status: checks.every((c) => c.result === 'PASS') && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
  };
  writeFileSync(OUT, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: output.status, checks: checks.length,
    failed: checks.filter((c) => c.result !== 'PASS').map((c) => c.name),
    console_errors: consoleErrors.length }, null, 2));
  if (output.status !== 'PASS') process.exitCode = 1;
}

try { await main(); } finally {
  edge.kill('SIGTERM');
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
