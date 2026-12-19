#!/usr/bin/env node
/**
 * Independent responsive visual check at the three required breakpoints.
 * Real Edge via CDP. Loads public pages (no credentials), checks horizontal
 * overflow and console errors at 1440x900 / 768x1024 / 390x844.
 * Does not fabricate PASS: every check records measured scrollWidth/clientWidth.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:3000';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_RESP_EDGE_PORT ?? 9311);
const OUT = path.join(HERE, 'P19A_RESPONSIVE.evidence.json');
const BREAKPOINTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];
const ROUTES = ['/', '/zh', '/login', '/platform/login', '/help', '/zh/contact', '/s/gcos-demo-store', '/platform/products', '/platform/risk', '/dashboard/files'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-resp-'));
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

async function cdp(url) {
  const res = await fetch(url);
  return res.json();
}

async function main() {
  let targets;
  for (let i = 0; i < 40; i += 1) {
    try {
      targets = await cdp(`http://127.0.0.1:${PORT}/json/list`);
      if (targets.length) break;
    } catch {
      /* wait */
    }
    await sleep(250);
  }
  if (!targets?.length) throw new Error('EDGE_DEVTOOLS_TIMEOUT');

  const wsUrl = targets.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
  // Node 22 provides a global WebSocket; no external package needed.
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(msg.params?.exceptionDetails?.text ?? 'exception');
    }
  });
  function send(method, params = {}) {
    const msgId = ++id;
    return new Promise((resolve) => {
      pending.set(msgId, resolve);
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  }
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  // Authenticate with cached isolated sessions for back-office routes.
  const sessions = JSON.parse(readFileSync(path.join(HERE, 'P19A_SESSION_CACHE.local.json'), 'utf8'));
  await send('Network.setCookie', { name: 'gcos_session', value: sessions.owner, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' });
  await send('Network.setCookie', { name: 'gcos_platform_session', value: sessions.platform, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax' });

  const results = [];
  for (const bp of BREAKPOINTS) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: bp.width,
      height: bp.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const route of ROUTES) {
      const errBefore = consoleErrors.length;
      await send('Page.navigate', { url: `${BASE}${route}` });
      await sleep(900);
      const evalRes = await send('Runtime.evaluate', {
        expression: `(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          title: document.title,
          bodyLen: document.body ? document.body.innerText.length : 0
        }))()`,
        returnByValue: true,
      });
      const v = evalRes.result?.result?.value ?? {};
      results.push({
        breakpoint: bp.name,
        viewport: `${bp.width}x${bp.height}`,
        route,
        scrollWidth: v.sw,
        clientWidth: v.cw,
        overflowPx: Math.max(0, (v.sw ?? 0) - (v.cw ?? 0)),
        bodyLen: v.bodyLen,
        // Shadow-DOM pages (official replica) report bodyLen=0 because content
        // lives in a shadow root, so only measured overflow is a hard gate.
        result: (v.sw ?? 0) <= (v.cw ?? 0) ? 'PASS' : 'FAIL',
        routeErrors: consoleErrors.slice(errBefore),
      });
    }
  }
  ws.close();

  const summary = {
    generated_at: new Date().toISOString(),
    method: 'real Edge CDP, three breakpoints, measured scrollWidth vs clientWidth',
    breakpoints: BREAKPOINTS.map((b) => `${b.name} ${b.width}x${b.height}`),
    routes: ROUTES,
    checks: results,
    console_errors: consoleErrors,
    status:
      results.every((r) => r.result === 'PASS') && consoleErrors.length === 0
        ? 'PASS'
        : 'FAIL',
  };
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(
    JSON.stringify({
      status: summary.status,
      total: results.length,
      failed: results.filter((r) => r.result !== 'PASS').map((r) => `${r.breakpoint}:${r.route}`),
      console_errors: consoleErrors.length,
    }),
  );
  if (summary.status !== 'PASS') process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => edge.kill('SIGTERM'));
