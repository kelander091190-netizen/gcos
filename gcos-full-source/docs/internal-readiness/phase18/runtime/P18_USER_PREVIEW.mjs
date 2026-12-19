#!/usr/bin/env node
/** Fresh user-facing screenshots from the currently running GCOS preview. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, 'user-preview');
const BASE_URL = 'http://127.0.0.1:3000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9237);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-p18-user-preview-'));

const CAPTURES = [
  { name: '01-home-desktop', url: '/zh', width: 1440, height: 900 },
  { name: '02-help-desktop', url: '/zh/help', width: 1440, height: 900 },
  { name: '03-portfolio-desktop', url: '/w/p15-portfolio', width: 1440, height: 900 },
  { name: '04-digital-store-desktop', url: '/w/p15-digital-store', width: 1440, height: 900 },
  { name: '05-service-studio-desktop', url: '/w/p15-service-studio', width: 1440, height: 900 },
  { name: '06-brand-landing-desktop', url: '/w/p15-brand-landing', width: 1440, height: 900 },
  { name: '07-portfolio-mobile', url: '/w/p15-portfolio', width: 390, height: 844, mobile: true },
  { name: '08-brand-landing-mobile', url: '/w/p15-brand-landing', width: 390, height: 844, mobile: true },
];

const edge = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, 'about:blank',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    this.ws = ws; this.id = 0; this.pending = new Map(); this.consoleErrors = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id); this.pending.delete(msg.id);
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
    const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => this.pending.set(id, { res, rej }));
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'EVAL_FAILED');
    return r.result.value;
  }
  async poll(expression, predicate, label) {
    for (let i = 0; i < 50; i += 1) {
      const v = await this.evaluate(expression); if (predicate(v)) return v; await sleep(150);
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
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const page = new Page(ws);
  await page.send('Runtime.enable'); await page.send('Page.enable');
  await page.poll('document.readyState', (v) => v === 'complete', `load ${url}`);
  await sleep(250);
  return page;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  await waitForTargets();
  const results = [];
  const allErrors = [];
  for (const c of CAPTURES) {
    const page = await openPage(`${BASE_URL}${c.url}`);
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: c.width, height: c.height, deviceScaleFactor: 1, mobile: Boolean(c.mobile),
    });
    await page.poll('document.readyState', (v) => v === 'complete', 'reflow');
    if (c.url.startsWith('/w/')) {
      await page.poll("document.querySelectorAll('.wb-block').length", (v) => v > 0, `blocks ${c.name}`);
    }
    await sleep(600);
    const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const buf = Buffer.from(shot.data, 'base64');
    const file = `${c.name}.png`;
    writeFileSync(path.join(OUT_DIR, file), buf);
    const metrics = await page.evaluate(`({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      title: document.title,
      blocks: document.querySelectorAll('.wb-block').length
    })`);
    results.push({
      ...c, file: `user-preview/${file}`, bytes: buf.length,
      sha256: createHash('sha256').update(buf).digest('hex'),
      horizontalOverflow: metrics.scrollW > metrics.clientW + 2,
      title: metrics.title, blocks: metrics.blocks,
    });
    allErrors.push(...page.consoleErrors.map((e) => `${c.name}: ${e}`));
    page.close();
  }
  const output = {
    generated_at: new Date().toISOString(), base_url: BASE_URL,
    browser: 'Microsoft Edge headless via CDP', captures: results,
    console_errors: allErrors,
    status: results.length === CAPTURES.length && allErrors.length === 0 && results.every((r) => !r.horizontalOverflow) ? 'PASS' : 'FAIL',
  };
  writeFileSync(path.join(HERE, 'P18_USER_PREVIEW.evidence.json'), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: output.status, captures: results.length, console_errors: allErrors.length }, null, 2));
  if (output.status !== 'PASS') process.exitCode = 1;
}

try { await main(); } finally {
  edge.kill('SIGTERM');
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
