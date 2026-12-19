import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE);
const BASE = process.env.P23_BASE_URL ?? 'http://127.0.0.1:3000';
const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.P23_CDP_PORT ?? 9313);
const PRODUCT_ID = process.env.P23_PRODUCT_ID ?? '';
const STORE_SLUG = process.env.P23_STORE_SLUG ?? '';
const SITE_SLUG = process.env.P23_SITE_SLUG ?? '';

const targets = [
  { name: 'E2E_03_w3_site', url: `/w/${SITE_SLUG}`, expect: ['Phase23 Fictional Store', 'Phase23 Fictional Digital Guide'] },
  { name: 'E2E_03_public_store', url: `/s/${STORE_SLUG}`, expect: ['Phase23 Fictional Digital Guide'] },
  { name: 'E2E_03_product_detail', url: `/s/${STORE_SLUG}/products/${PRODUCT_ID}`, expect: ['Phase23 Fictional Digital Guide'] },
  { name: 'E2E_04_checkout', url: `/checkout/${STORE_SLUG}/${PRODUCT_ID}`, expect: ['Phase23 Fictional Digital Guide'] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ud = mkdtempSync(path.join(tmpdir(), 'gcos-p23-e2e-'));
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`, 'about:blank'], { stdio: 'ignore' });

async function main() {
  mkdirSync(OUT, { recursive: true });
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (r.ok && (await r.json()).some((t) => t.type === 'page')) break;
    } catch {}
    await sleep(200);
  }
  const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.reject(m.error) : p.resolve(m.result);
    }
  });
  const send = (method, params = {}) => {
    const n = ++id;
    ws.send(JSON.stringify({ id: n, method, params }));
    return new Promise((resolve, reject) => pending.set(n, { resolve, reject }));
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const summary = [];
  for (const t of targets) {
    const url = BASE + t.url;
    await send('Page.navigate', { url });
    for (let i = 0; i < 120; i++) {
      const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true });
      if (r.result.value === 'complete') break;
      await sleep(150);
    }
    for (let i = 0; i < 60; i++) {
      const r = await send('Runtime.evaluate', {
        expression: 'document.body ? document.body.innerText : ""',
        returnByValue: true,
      });
      if (!String(r.result.value ?? '').includes('加载中')) break;
      await sleep(150);
    }
    await sleep(700);
    const info = await send('Runtime.evaluate', {
      expression: `JSON.stringify({url:location.href,title:document.title,text:document.body?document.body.innerText.slice(0,6000):'',html:document.documentElement.outerHTML})`,
      returnByValue: true,
    });
    const parsed = JSON.parse(info.result.value);
    writeFileSync(path.join(OUT, `${t.name}.dom.html`), parsed.html);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(path.join(OUT, `${t.name}.png`), Buffer.from(shot.data, 'base64'));
    const missing = t.expect.filter((x) => !parsed.text.includes(x));
    summary.push({ name: t.name, url, title: parsed.title, expected: t.expect, missing, pass: missing.length === 0 });
    console.log(`${t.name} pass=${missing.length === 0} missing=${JSON.stringify(missing)}`);
  }
  writeFileSync(path.join(OUT, 'P23_BROWSER_E2E.json'), JSON.stringify(summary, null, 2));
}
try {
  await main();
} finally {
  edge.kill('SIGTERM');
  try { rmSync(ud, { recursive: true, force: true }); } catch {}
}
