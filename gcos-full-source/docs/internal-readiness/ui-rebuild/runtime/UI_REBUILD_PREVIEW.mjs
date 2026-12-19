#!/usr/bin/env node
/** Fresh screenshot evidence for the UI rebuild, from the running desktop preview. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, 'screenshots');
const BASE_URL = 'http://127.0.0.1:3000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9241);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-ui-rebuild-'));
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
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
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
  close() { this.ws.close(); }
}

async function openPage(width = 1440, height = 900) {
  const created = await (
    await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const page = new Page(ws);
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  return page;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  await waitForTargets();
  const page = await openPage();
  const results = [];
  const allErrors = [];

  async function capture(name, url, waitText) {
    await page.navigate(`${BASE_URL}${url}`);
    if (waitText) {
      await page.poll('document.body.innerText', (v) => String(v).includes(waitText), `text ${name}`);
    }
    await sleep(500);
    const shot = await page.send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: false,
    });
    const buf = Buffer.from(shot.data, 'base64');
    const file = `${name}.png`;
    writeFileSync(path.join(OUT_DIR, file), buf);
    const metrics = await page.evaluate(`({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      title: document.title
    })`);
    results.push({
      name, url, file: `screenshots/${file}`, bytes: buf.length,
      sha256: createHash('sha256').update(buf).digest('hex'),
      horizontalOverflow: metrics.scrollW > metrics.clientW + 2,
      title: metrics.title,
    });
    allErrors.push(...page.consoleErrors.map((e) => `${name}: ${e}`));
    page.consoleErrors.length = 0;
  }

  await capture('01-home-desktop', '/zh', 'GCOS');
  await capture('02-login-desktop', '/login', '欢迎回来');
  await capture('03-platform-login-desktop', '/platform/login', '平台管理员登录');
  await capture('04-portfolio-desktop', '/w/p15-portfolio', '作品');
  await capture('05-digital-store-desktop', '/w/p15-digital-store', '商品');

  // Merchant demo login via the visible quick-login button.
  await page.navigate(`${BASE_URL}/login`);
  await page.poll('document.body.innerText', (v) => String(v).includes('商户后台演示账号'), 'merchant demo button');
  await page.evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('商户后台演示账号'));
    if (!b) throw new Error('MERCHANT_DEMO_BUTTON_MISSING');
    b.click(); return true;
  })()`);
  await page.poll('location.pathname', (v) => v === '/dashboard', 'merchant dashboard route');
  await capture('06-merchant-dashboard', '/dashboard', '经营仪表板');

  // Platform demo login via the visible quick-login button.
  await page.navigate(`${BASE_URL}/platform/login`);
  await page.poll('document.body.innerText', (v) => String(v).includes('平台后台演示账号'), 'platform demo button');
  await page.evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('平台后台演示账号'));
    if (!b) throw new Error('PLATFORM_DEMO_BUTTON_MISSING');
    b.click(); return true;
  })()`);
  await page.poll('location.pathname', (v) => v === '/platform', 'platform dashboard route');
  await capture('07-platform-dashboard', '/platform', '运营数据仪表板');

  // Mobile homepage.
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
  });
  await capture('08-home-mobile', '/zh', 'GCOS');

  const output = {
    generated_at: new Date().toISOString(),
    base_url: BASE_URL,
    browser: 'Microsoft Edge headless via CDP',
    captures: results,
    console_errors: allErrors,
    status: results.length === 8 && allErrors.length === 0 &&
      results.every((r) => !r.horizontalOverflow) ? 'PASS' : 'FAIL',
  };
  writeFileSync(path.join(HERE, 'UI_REBUILD_PREVIEW.evidence.json'), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({
    status: output.status,
    captures: results.length,
    console_errors: allErrors.length,
    overflow: results.filter((r) => r.horizontalOverflow).map((r) => r.name),
  }, null, 2));
  if (output.status !== 'PASS') process.exitCode = 1;
  page.close();
}

try { await main(); } finally {
  edge.kill('SIGTERM');
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
