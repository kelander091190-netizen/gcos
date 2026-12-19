#!/usr/bin/env node
/**
 * GCOS Phase 17 P17-C: three-side core business browser acceptance.
 * Real Edge via CDP. Isolated PG16 + fictional accounts only.
 * Never prints credentials, tokens, cookies or connection strings.
 * Distinguishes BROWSER_UI (real clicks/typing) from API_FROM_BROWSER
 * (fetch issued inside the page) and from API_SETUP (runner fixture).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../../..');
const EVIDENCE = path.join(HERE, '../evidence');
mkdirSync(EVIDENCE, { recursive: true });
const BASE = 'http://127.0.0.1:3000';
const SCENARIO = process.env.P17_SCENARIO ?? 'buyer';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_P17_EDGE_PORT ?? 9240);
const OUT = path.join(EVIDENCE, `P17_BROWSER_${SCENARIO}.evidence.json`);
const FIXTURES = JSON.parse(readFileSync(path.join(HERE, 'P17_E2E_FIXTURES.local.json'), 'utf8'));
const CREDS = JSON.parse(
  readFileSync(
    path.join(ROOT, 'docs/internal-readiness/phase15/runtime/P15_TEST_CREDENTIALS.local.json'),
    'utf8',
  ),
).accounts;
const STORE = 'e2e-cy2x1en7e39tehw8w7b1ncb9yp';
const PRODUCT = '01M96T9JV5Q69NEF5RQC906YKX';
// Fresh fictional guest per run: an active cart is Quote-anchored, so reusing
// one email across runs would hit CART_QUOTE_CONFLICT (correct server behavior).
const BUYER_EMAIL = `p17-buyer-${Date.now()}@example.test`;
// Separate fictional guest for Quote/Checkout: the Cart step leaves an active
// Quote-anchored cart; a fresh Buyer Session is the documented way to isolate
// the two key paths without mutating the cart under test.
const CHECKOUT_EMAIL = `p17-checkout-${Date.now()}@example.test`;

const edge = spawn(
  EDGE,
  [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'gcos-p17-'))}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const consoleErrors = [];
const apiCalls = [];
let screenshotIndex = 0;

function safeBody(raw) {
  try {
    const d = JSON.parse(raw);
    if (d.error) return { error_code: d.error.code, message: String(d.error.message).slice(0, 120) };
    if (d.ok && d.data !== undefined) {
      const keys = Array.isArray(d.data) ? [`array(${d.data.length})`] : Object.keys(d.data ?? {});
      const scalars = {};
      if (d.data && !Array.isArray(d.data)) {
        for (const [k, v] of Object.entries(d.data)) {
          if (/token|secret|password|cookie|csrf|authorization|email|user_id|tenant_id|request_id/i.test(k)) continue;
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            scalars[k] = String(v).slice(0, 80);
          }
        }
      }
      return { ok: true, keys, scalars };
    }
    return { keys: Object.keys(d) };
  } catch {
    return { non_json: true };
  }
}

class Page {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      if (msg.method === 'Network.responseReceived') {
        const r = msg.params.response;
        if (!r.url.includes('/api/v1/')) return;
        const item = {
          method: msg.params.requestId ? (msg.params.type ?? '') : '',
          url: r.url.replace(BASE, '').split('?')[0],
          status: r.status,
          resource: r.resourceType,
          body: null,
        };
        apiCalls.push(item);
        if (item.status >= 400 || /checkout|pay|refund|login|session/.test(item.url)) {
          void this.send('Network.getResponseBody', { requestId: msg.params.requestId })
            .then((b) => { item.body = safeBody(b.body ?? ''); })
            .catch(() => {});
        }
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(msg.params.exceptionDetails.text ?? 'EXCEPTION');
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'EVAL_FAILED');
    return r.result.value;
  }
  async poll(expression, predicate, label, attempts = 60) {
    for (let i = 0; i < attempts; i += 1) {
      const v = await this.evaluate(expression);
      if (predicate(v)) return v;
      await sleep(150);
    }
    throw new Error(`POLL_TIMEOUT: ${label}`);
  }
  async goto(url, expectedPath) {
    await this.send('Page.navigate', { url });
    await this.poll('document.readyState', (v) => v === 'complete', `load ${url}`);
    if (expectedPath) await this.poll('location.pathname', (p) => p === expectedPath, `path ${expectedPath}`);
    await sleep(400);
  }
  async screenshot(label) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    const name = `P17_${SCENARIO}_${String(++screenshotIndex).padStart(2, '0')}_${label}.png`;
    writeFileSync(path.join(EVIDENCE, name), Buffer.from(r.data, 'base64'));
    return name;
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
  await page.send('Network.enable');
  await page.poll('document.readyState', (v) => v === 'complete', 'initial load');
  return page;
}

function record(name, detail, pass, mode = 'BROWSER_UI') {
  checks.push({ name, mode, ...detail, result: pass ? 'PASS' : 'FAIL' });
}

const text = (page, n = 2000) => page.evaluate(`document.body.innerText.slice(0,${n})`);
async function clickText(page, pattern, selector = 'button,a') {
  return page.evaluate(`(() => {
    const re = new RegExp(${JSON.stringify(pattern)});
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(x => re.test((x.textContent||'') + ' ' + (x.title||'')));
    if (!el) return false;
    el.click(); return true;
  })()`);
}
async function fill(page, selector, value) {
  return page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const d = Object.getOwnPropertyDescriptor(
      el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value');
    d.set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
}
async function login(page, alias, platform = false) {
  const acc = CREDS[alias];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.goto(platform ? `${BASE}/platform/login` : `${BASE}/login`,
      platform ? '/platform/login' : '/login');
    const inputsReady = await page.poll(
      `document.querySelectorAll('input[type=email],input[type=password]').length`,
      (n) => n >= 2, 'login inputs');
    if (!inputsReady) return false;
    const okFill = await fill(page, 'input[type=email]', acc.email)
      && await fill(page, 'input[type=password]', acc.password);
    if (!okFill) return false;
    await sleep(250);
    await page.evaluate(`(() => { const f = document.querySelector('form');
      if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})); return true; })()`);
    await sleep(1500);
    const p = await page.evaluate('location.pathname');
    if (p.startsWith(platform ? '/platform' : '/dashboard') && !p.includes('/login')) return true;
    await sleep(1000);
  }
  return false;
}
async function visit(page, section, route, label, expect) {
  const beforeIndex = apiCalls.length;
  await page.goto(`${BASE}${route}`);
  await sleep(500);
  const body = await text(page, 3000);
  const pass = body.length > 40 && (!expect || expect.test(body));
  const calls = apiCalls.slice(beforeIndex);
  record(`${section}-${label}`, {
    route, path: await page.evaluate('location.pathname'),
    body_length: body.length, body_match: expect ? expect.test(body) : undefined,
    screenshot: await page.screenshot(label),
    api_calls: calls.slice(-6),
    api_5xx: calls.filter((c) => c.status >= 500).map((c) => `${c.status} ${c.url}`),
  }, pass);
  return body;
}

async function buyerScenario(page) {
  await page.goto(`${BASE}/zh`);
  const home = await text(page, 1000);
  record('buyer-public-home', {
    route: '/zh', body_length: home.length, screenshot: await page.screenshot('home'),
  }, home.length > 50);

  await page.goto(`${BASE}/s/${STORE}`);
  await page.poll('document.body.innerText.includes("Digital e20")', (v) => v === true, 'store product');
  record('buyer-store-browse', {
    route: `/s/${STORE}`, product_visible: true,
    api_calls: apiCalls.filter((c) => c.url.includes('/public/stores')).slice(-3),
    screenshot: await page.screenshot('store'),
  }, true);

  const searchFilled = await fill(page, 'input[type=search]', 'Digital e20');
  await sleep(700);
  const searchText = await text(page, 2000);
  record('buyer-product-search', {
    route: `/s/${STORE}`, search_input: searchFilled, found: searchText.includes('Digital e20'),
    api_calls: apiCalls.filter((c) => c.url.includes('/public/stores')).slice(-3),
  }, searchFilled && searchText.includes('Digital e20'));

  await page.goto(`${BASE}/s/${STORE}/products/${PRODUCT}`);
  await page.poll('document.body.innerText.includes("Digital e20")', (v) => v === true, 'product detail');
  const detail = await text(page, 1500);
  record('buyer-product-detail', {
    route: `/s/${STORE}/products/${PRODUCT}`, has_price: /\$|USD|¥|CNY/.test(detail),
    screenshot: await page.screenshot('product'),
  }, /Digital e20/.test(detail));

  const emailFilled = await fill(page, 'input[type=email]', BUYER_EMAIL);
  const cartClicked = await clickText(page, '加入购物车并管理');
  let cartRedirected = false;
  try {
    await page.poll('location.pathname.startsWith("/cart/")', (v) => v === true, 'cart redirect', 50);
    cartRedirected = true;
  } catch { /* recorded below with body evidence */ }
  try {
    await page.poll(
      `document.body.innerText.includes('Digital e20')`,
      (v) => v === true, 'cart product render', 150,
    );
  } catch { /* body evidence below */ }
  const cartPath = await page.evaluate('location.pathname');
  const cartText = await text(page, 2500);
  const cartDiag = await page.evaluate(`Promise.all([
    fetch('/api/v1/buyer/session',{credentials:'include'}).then(r=>r.json()),
    fetch('/api/v1/buyer/carts/'+location.pathname.split('/').pop(),{credentials:'include'}).then(r=>({status:r.status}))
  ]).then(([s,c])=>({session_email:s.email, cart_get_status:c.status})).catch(e=>({diag_error:String(e)}))`);
  record('buyer-cart-prepare', {
    diag: cartDiag,
    route: cartPath, email_filled: emailFilled, clicked: cartClicked, redirected: cartRedirected,
    product_in_cart: cartText.includes('Digital e20'),
    body: cartRedirected && cartText.includes('Digital e20') ? undefined : cartText.slice(0, 700),
    api_calls: apiCalls.filter((c) => /buyer\/(session|carts)/.test(c.url)).slice(-6),
    screenshot: await page.screenshot('cart'),
  }, cartRedirected && cartText.includes('Digital e20'));

  await page.goto(`${BASE}/checkout/${STORE}/${PRODUCT}`);
  await page.poll('document.body.innerText.includes("确认订单")', (v) => v === true, 'checkout page');
  const checkoutMail = await fill(page, 'input[type=email]', CHECKOUT_EMAIL);
  const submitClicked = await clickText(page, '确认订单并前往模拟支付', 'button');
  let checkoutRedirected = false;
  let reconfirmed = false;
  try {
    await page.poll('location.pathname.startsWith("/pay/")', (v) => v === true, 'checkout redirect', 60);
    checkoutRedirected = true;
  } catch {
    // A Quote-anchored cart from the prior cart step legitimately returns 409;
    // the UI's documented "重新确认订单" path re-prepares a fresh Quote.
    reconfirmed = await clickText(page, '重新确认订单', 'button');
    if (reconfirmed) {
      try {
        await page.poll('location.pathname.startsWith("/pay/")', (v) => v === true, 'checkout reconfirm redirect', 80);
        checkoutRedirected = true;
      } catch { /* recorded below with body evidence */ }
    }
  }
  const payPath = await page.evaluate('location.pathname');
  const orderNo = checkoutRedirected ? payPath.split('/').pop() : null;
  record('buyer-quote-checkout', {
    route: `/checkout/${STORE}/${PRODUCT}`, email_filled: checkoutMail, submit_clicked: submitClicked,
    redirected: checkoutRedirected, reconfirmed, created_order_no: orderNo,
    body: checkoutRedirected ? undefined : (await text(page, 700)),
    api_calls: apiCalls.filter((c) => /buyer\/(session|checkout)|quotes/.test(c.url)).slice(-8),
    screenshot: await page.screenshot('checkout'),
  }, checkoutRedirected && Boolean(orderNo));

  let paidClicked = false;
  if (checkoutRedirected) {
    await page.poll('document.body.innerText.includes("模拟支付并确认订单")', (v) => v === true, 'pay button');
    paidClicked = await clickText(page, '模拟支付并确认订单', 'button');
    try {
      await page.poll('location.pathname.startsWith("/order/")', (v) => v === true, 'order redirect', 100);
    } catch { /* recorded as a failed check with page evidence */ }
  }
  await sleep(500);
  const orderText = await text(page, 2500);
  record('buyer-mock-payment', {
    route: payPath, button_clicked: paidClicked,
    body: (await page.evaluate('location.pathname')).startsWith('/order/') ? undefined : (await text(page, 700)),
    api_calls: apiCalls.filter((c) => /public\/orders.*pay/.test(c.url)).slice(-3),
    screenshot: await page.screenshot('paid'),
  }, paidClicked && orderText.includes('Digital e20'));

  const orderPath = await page.evaluate('location.pathname');
  record('buyer-order-delivery', {
    route: orderPath, order_no: orderNo, shows_product: orderText.includes('Digital e20'),
    has_download_button: /下载/.test(orderText), body: orderText.slice(0, 400),
    screenshot: await page.screenshot('order'),
  }, orderText.includes('Digital e20'));

  await visit(page, 'buyer', '/notifications', 'notifications', /消息|通知/);
  await visit(page, 'buyer', '/refunds', 'refund-entry', /退款申请/);
  const negative = await page.evaluate(`fetch('/api/v1/buyer/orders',{credentials:'include'}).then(r=>({status:r.status}))`);
  record('buyer-order-list-from-browser', { api: '/api/v1/buyer/orders', status: negative.status },
    negative.status === 200, 'API_FROM_BROWSER');
}

async function merchantScenario(page) {
  const logged = await login(page, 'tpl_digital_store');
  record('merchant-login', { route: '/login', redirected_to: await page.evaluate('location.pathname') },
    logged);
  if (!logged) return;
  for (const [label, route, expect] of [
    ['dashboard', '/dashboard', /概览|商品|订单/],
    ['products', '/dashboard/products', /商品|产品/],
    ['store', '/dashboard/store', /店铺|Store|名称/],
    ['orders', '/dashboard/orders', /订单/],
    ['fulfillment', '/dashboard/fulfillment', /履约/],
    ['refunds', '/dashboard/refunds', /退款/],
    ['settlement', '/dashboard/settlement', /结算/],
    ['reports', '/dashboard/reports', /报表/],
    ['tickets', '/dashboard/tickets', /工单|支持/],
    ['website', '/dashboard/website', /网站|页面|发布/],
    ['notifications', '/dashboard/notifications', /消息|通知/],
  ]) {
    await visit(page, 'merchant', route, label, expect);
  }
  const pdp = await page.evaluate(`fetch('/api/v1/products/${FIXTURES.product_id}',{credentials:'include'}).then(r=>r.json()).then(d=>({ok:d.ok,name:d.data?.name}))`);
  record('merchant-product-detail-from-browser', {
    api: `/api/v1/products/${FIXTURES.product_id}`, name_matches: pdp.name === FIXTURES.product_name,
  }, pdp.ok === true && pdp.name === FIXTURES.product_name, 'API_FROM_BROWSER');
  const cross = await page.evaluate(`fetch('/api/v1/products/01M96T9JV5Q69NEF5RQC906YKX',{credentials:'include'}).then(r=>({status:r.status,code:r.body?.error?.code}))`);
  record('merchant-cross-tenant-denied', {
    api: '/api/v1/products/<other-tenant>', status: cross.status,
  }, cross.status === 403 || cross.status === 404, 'API_FROM_BROWSER');
}

async function platformScenario(page) {
  const logged = await login(page, 'platform', true);
  record('platform-login', { route: '/platform/login', redirected_to: await page.evaluate('location.pathname') },
    logged);
  if (!logged) return;
  for (const [label, route, expect] of [
    ['home', '/platform', /平台|商户|订单/],
    ['merchants', '/platform/merchants', /商户/],
    ['roles', '/platform/roles', /角色|权限/],
    ['refunds', '/platform/refunds', /退款/],
    ['risk', '/platform/risk', /风险/],
    ['ledger', '/platform/ledger', /账|Ledger/],
    ['reconciliation', '/platform/reconciliation', /对账/],
    ['reports', '/platform/reports', /报表/],
    ['system', '/platform/system', /系统|状态/],
    ['audit', '/platform/audit', /审计/],
    ['tickets', '/platform/tickets', /工单/],
    ['users', '/platform/users', /无权限访问|平台用户/],
  ]) {
    await visit(page, 'platform', route, label, expect);
  }
  const usersBody = await visit(page, 'platform', '/platform/users', 'users-permission-gate', /无权限访问/);
  record('platform-owner-only-user-management-denied', {
    route: '/platform/users', role: 'PLATFORM_ADMIN',
    denied: usersBody.includes('无权限访问'),
  }, usersBody.includes('无权限访问'));
  const ops = await page.evaluate(`fetch('/api/v1/platform/ops/outbox',{credentials:'include'}).then(r=>({status:r.status}))`);
  record('platform-outbox-from-browser', { api: '/api/v1/platform/ops/outbox', status: ops.status },
    ops.status === 200, 'API_FROM_BROWSER');
}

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

try {
  await waitForTargets();
  const page = await openPage(`${BASE}/`);
  if (SCENARIO === 'buyer' || SCENARIO === 'all') await buyerScenario(page);
  if (SCENARIO === 'merchant' || SCENARIO === 'all') await merchantScenario(page);
  if (SCENARIO === 'platform' || SCENARIO === 'all') await platformScenario(page);
  page.close();
  const summary = {
    generated_at: new Date().toISOString(),
    scenario: SCENARIO,
    browser: 'Microsoft Edge headless via CDP; real page navigation and UI clicks',
    dataset: 'fictional isolated test accounts only; no real identity data',
    fixture: {
      store: STORE, product: PRODUCT, product_name: 'Digital e20',
      cart_guest_email: BUYER_EMAIL, checkout_guest_email: CHECKOUT_EMAIL,
    },
    checks,
    api_calls: apiCalls,
    console_errors: consoleErrors,
    credential_secrets_disclosed: false,
    status: checks.length === 0 || checks.some((c) => c.result !== 'PASS') || consoleErrors.length > 0
      ? 'FAIL'
      : apiCalls.some((c) => c.status >= 500)
        ? 'PASS_WITH_GAPS'
        : 'PASS',
  };
  writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    scenario: SCENARIO, status: summary.status, checks: checks.length,
    failed: checks.filter((c) => c.result !== 'PASS').map((c) => c.name),
    console_errors: consoleErrors.length, evidence: path.relative(ROOT, OUT),
  }));
  if (summary.status !== 'PASS') process.exitCode = 1;
} finally {
  edge.kill('SIGTERM');
}
