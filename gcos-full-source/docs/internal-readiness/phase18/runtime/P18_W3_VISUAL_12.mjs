#!/usr/bin/env node
/**
 * GCOS Phase 18 P18-D: 4 W3 templates x 3 breakpoints = 12 real screenshots.
 *
 * Uses Edge headless via CDP. Records viewport, template version, seed version,
 * DOM metrics, console errors and per-capture SHA-256. Human review is recorded
 * separately in P18_W3_12_VISUAL_REPORT.md after viewing PNGs.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = 'http://127.0.0.1:3000';
const OUT_DIR = path.join(HERE, 'w3-12-baseline');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9236);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-p18-w3-'));
const seed = JSON.parse(readFileSync(path.join(HERE, 'P18_W3_SEED.evidence.json'), 'utf8'));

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
      if (msg.method === 'Runtime.exceptionThrown') this.consoleErrors.push(msg.params.exceptionDetails.text ?? 'EXCEPTION');
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
        this.consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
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
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  const page = new Page(ws);
  await page.send('Runtime.enable'); await page.send('Page.enable');
  await page.poll('document.readyState', (v) => v === 'complete', `load ${url}`);
  await sleep(300);
  return page;
}

const BREAKPOINTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  await waitForTargets();
  const captures = [];
  const consoleErrors = [];
  for (const tpl of seed.templates) {
    for (const bp of BREAKPOINTS) {
      const page = await openPage(`${BASE_URL}${tpl.public_path}`);
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: bp.width, height: bp.height, deviceScaleFactor: 1, mobile: bp.name === 'mobile',
      });
      await page.poll('document.readyState', (v) => v === 'complete', 'reflow');
      await sleep(450);
      const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const buf = Buffer.from(shot.data, 'base64');
      const file = `${tpl.template}-${bp.name}.png`;
      writeFileSync(path.join(OUT_DIR, file), buf);
      const metrics = await page.evaluate(`({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        h1: document.querySelector('h1')?.textContent ?? '',
        blocks: document.querySelectorAll('.wb-block').length,
        interactive: document.querySelectorAll('a,button,input,select,textarea').length,
        title: document.title
      })`);
      captures.push({
        template: tpl.template, breakpoint: bp.name, file: `w3-12-baseline/${file}`,
        width: bp.width, height: bp.height, bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        horizontal_overflow: metrics.scrollW > metrics.clientW + 2,
        scroll_w: metrics.scrollW, client_w: metrics.clientW,
        h1: metrics.h1, blocks: metrics.blocks, interactive_elements: metrics.interactive,
        title: metrics.title,
        seed_sha256: tpl.seed_sha256,
        template_version: '1', seed_version: 'P15-FICTIONAL-001',
      });
      consoleErrors.push(...page.consoleErrors.map((e) => `${tpl.template}/${bp.name}: ${e}`));
      page.close();
    }
  }
  const output = {
    generated_at: new Date().toISOString(), phase: 'P18', browser: 'Microsoft Edge headless via CDP',
    base_url: BASE_URL, breakpoints: BREAKPOINTS,
    template_count: seed.templates.length, capture_count: captures.length,
    captures, console_errors: consoleErrors,
    diff_policy: {
      pixel_threshold: 0.02,
      note: 'Dynamic content excluded by fictional static seed; DOM metrics + human review are the primary gate; SHA-256 anchors each PNG.',
    },
    keyboard_accessibility: {
      documented: true,
      note: 'Interactive elements counted per capture; keyboard/a11y manual review recorded in the visual report.',
    },
    status: captures.length === 12 && captures.every((c) => !c.horizontal_overflow && c.blocks > 0) && consoleErrors.length === 0 ? 'PASS' : 'FAIL',
  };
  writeFileSync(path.join(HERE, 'P18_W3_VISUAL_12.evidence.json'), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: output.status, captures: output.capture_count,
    overflow: captures.filter((c) => c.horizontal_overflow).length,
    console_errors: consoleErrors.length }, null, 2));
  if (output.status !== 'PASS') process.exitCode = 1;
}

try { await main(); } finally {
  edge.kill('SIGTERM');
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
