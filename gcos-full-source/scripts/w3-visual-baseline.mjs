#!/usr/bin/env node
/**
 * GCOS Phase 14 P1-B: W3 visual regression baseline harness.
 *
 * Captures real DOM screenshots of public pages at three responsive breakpoints
 * via Microsoft Edge headless + CDP. Produces a JSON manifest with SHA-256 of
 * each PNG so later runs can diff against the baseline.
 *
 * NOTE: This baseline covers the shared .wb-canvas-site public rendering on
 * anonymous pages. The four W3 template directions (portfolio / digital goods
 * / service studio / brand landing) require seeded website data in the isolated
 * DB; this harness is the reusable capture mechanism for those when seeded.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASE_URL = process.argv[2] ?? 'http://127.0.0.1:3000';
const OUT_DIR = path.resolve(
  process.argv[3] ?? 'docs/internal-readiness/phase14/runtime/visual-baseline',
);
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9225);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-edge-baseline-'));

const edge = spawn(
  EDGE,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForTargets() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        if (targets.some((t) => t.type === 'page')) return;
      }
    } catch {
      /* not ready */
    }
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
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(
          msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '),
        );
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text ?? 'EVAL_FAILED');
    return result.result.value;
  }
  async poll(expression, predicate, label) {
    for (let i = 0; i < 40; i += 1) {
      const v = await this.evaluate(expression);
      if (predicate(v)) return v;
      await sleep(150);
    }
    throw new Error(`POLL_TIMEOUT: ${label}`);
  }
  close() {
    this.ws.close();
  }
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

const BREAKPOINTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];

const PAGES = [
  { name: 'home', path: '/zh' },
  { name: 'help', path: '/zh/help' },
];

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  await waitForTargets();
  const captures = [];
  const consoleErrors = [];

  for (const pageDef of PAGES) {
    for (const bp of BREAKPOINTS) {
      const page = await openPage(`${BASE_URL}${pageDef.path}`);
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: bp.width,
        height: bp.height,
        deviceScaleFactor: 1,
        mobile: bp.name === 'mobile',
      });
      await page.poll('document.readyState', (v) => v === 'complete', 'reflow');
      await sleep(350);
      const shot = await page.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });
      const buf = Buffer.from(shot.data, 'base64');
      const fileName = `${pageDef.name}-${bp.name}.png`;
      writeFileSync(path.join(OUT_DIR, fileName), buf);
      const metrics = await page.evaluate(
        `({scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, h1: document.querySelector('h1')?.textContent ?? ''})`,
      );
      captures.push({
        page: pageDef.name,
        breakpoint: bp.name,
        file: fileName,
        width: bp.width,
        height: bp.height,
        bytes: buf.length,
        sha256: createHash('sha256').update(buf).digest('hex'),
        horizontalOverflow: metrics.scrollW > metrics.clientW + 2,
        h1: metrics.h1,
      });
      consoleErrors.push(...page.consoleErrors.map((e) => `${pageDef.name}/${bp.name}: ${e}`));
      page.close();
    }
  }

  const output = {
    base_url: BASE_URL,
    browser: 'Microsoft Edge headless via CDP (page-level WebSocket)',
    capture_date: new Date().toISOString(),
    breakpoints: BREAKPOINTS,
    pages: PAGES,
    captures,
    console_errors: consoleErrors,
    diff_policy: {
      pixel_threshold: 0.02,
      note: 'Baseline SHA-256 and byte size recorded; later runs compare per-capture hash. PNG bytes may differ across Edge versions, so use DOM metrics + human review as primary gate.',
    },
    status:
      captures.length === BREAKPOINTS.length * PAGES.length && consoleErrors.length === 0
        ? 'PASS'
        : 'FAIL',
  };
  writeFileSync(
    path.join(OUT_DIR, 'W3_VISUAL_BASELINE.json'),
    `${JSON.stringify(output, null, 2)}\n`,
    'utf8',
  );
  console.log(
    JSON.stringify(
      { status: output.status, captures: captures.length, console_errors: consoleErrors.length },
      null,
      2,
    ),
  );
  if (output.status !== 'PASS') process.exitCode = 1;
}

try {
  await main();
} finally {
  try {
    edge.kill();
  } catch {}
  rmSync(userDataDir, { recursive: true, force: true });
}
