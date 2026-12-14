#!/usr/bin/env node
/**
 * GCOS lightweight browser smoke harness.
 *
 * Uses the locally installed Microsoft Edge through the Chrome DevTools
 * Protocol over a PAGE-level WebSocket (one connection per target page). This
 * avoids the browser-level + flattened sessionId dialect differences seen on
 * recent Edge versions for Runtime.evaluate. No third-party automation package
 * is required. Verifies real DOM rendering, a real language-switch interaction
 * and console health for a running local web server.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASE_URL = process.argv[2] ?? 'http://127.0.0.1:3000';
const OUTPUT = path.resolve(process.argv[3] ?? 'browser-smoke-results.json');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9223);
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-edge-smoke-'));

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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForTargets() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        if (targets.some((t) => t.type === 'page')) return;
      }
    } catch {
      // Browser not ready yet.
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
      if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(msg.params.exceptionDetails.text ?? 'EXCEPTION');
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
      const value = await this.evaluate(expression);
      if (predicate(value)) return value;
      await sleep(150);
    }
    throw new Error(`POLL_TIMEOUT: ${label}`);
  }

  close() {
    this.ws.close();
  }
}

async function openPage(url) {
  // Create a fresh page target via the browser endpoint, then connect to that
  // page's own WebSocket so every command is a direct page-level command.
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
  await sleep(300);
  return page;
}

async function main() {
  await waitForTargets();
  const checks = [];
  const consoleErrors = [];

  const zh = await openPage(`${BASE_URL}/zh`);
  checks.push({
    name: 'official-site-zh',
    path: '/zh',
    result: await zh.evaluate(
      `({title: document.title, lang: document.documentElement.lang, h1: document.querySelector('h1')?.textContent ?? '', hasLocaleSwitcher: Boolean(document.querySelector('.locale-switcher select'))})`,
    ),
  });

  await zh.evaluate(
    `(() => { const s = document.querySelector('.locale-switcher select'); s.value = 'en'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`,
  );
  const localePath = await zh.poll(
    'location.pathname',
    (v) => v === '/en',
    'language switch to /en',
  );
  checks.push({ name: 'language-switch', path: localePath, result: { path: localePath } });
  consoleErrors.push(...zh.consoleErrors);
  zh.close();

  const privacy = await openPage(`${BASE_URL}/zh/legal/privacy`);
  checks.push({
    name: 'privacy-policy',
    path: '/zh/legal/privacy',
    result: await privacy.evaluate(
      `({h1: document.querySelector('h1')?.textContent ?? '', sections: document.querySelectorAll('article section').length})`,
    ),
  });
  consoleErrors.push(...privacy.consoleErrors);
  privacy.close();

  const help = await openPage(`${BASE_URL}/zh/help`);
  checks.push({
    name: 'help-center',
    path: '/zh/help',
    result: await help.evaluate(
      `({h1: document.querySelector('h1')?.textContent ?? '', sections: document.querySelectorAll('article section').length})`,
    ),
  });
  consoleErrors.push(...help.consoleErrors);
  help.close();

  const output = {
    base_url: BASE_URL,
    browser: 'Microsoft Edge headless via CDP (page-level WebSocket)',
    checks,
    console_errors: consoleErrors,
    status:
      checks.every((c) => {
        if (c.name === 'official-site-zh')
          return c.result.h1.includes('GCOS') && c.result.hasLocaleSwitcher;
        if (c.name === 'language-switch') return c.result.path === '/en';
        return c.result.sections > 1;
      }) && consoleErrors.length === 0
        ? 'PASS'
        : 'FAIL',
  };
  writeFileSync(OUTPUT, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(output, null, 2));
  if (output.status !== 'PASS') process.exitCode = 1;
}

try {
  await main();
} finally {
  edge.kill('SIGTERM');
  try {
    rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    // Best effort cleanup.
  }
}
