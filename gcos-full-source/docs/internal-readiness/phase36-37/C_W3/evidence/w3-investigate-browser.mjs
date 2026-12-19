#!/usr/bin/env node
/** W3 current-state investigation: real-browser capture of the single renderer. */
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3055';
const OUT = path.resolve('docs/internal-readiness/phase33/w3-investigate-evidence');
mkdirSync(OUT, { recursive: true });

const exe = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const report = { generatedAt: new Date().toISOString(), base: BASE, checks: [], screenshots: [], consoleErrors: [] };

for (const vp of [
  { name: 'desktop', width: 1366, height: 900 },
  { name: 'tablet', width: 834, height: 1000 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(`${vp.name}: ${m.text()}`); });
  const resp = await page.goto(`${BASE}/w/studio-koto`, { waitUntil: 'networkidle', timeout: 60000 });
  const status = resp?.status() ?? 0;
  // W3 public renderer canonical markers
  const dom = await page.evaluate(() => ({
    bodyTextLen: document.body.innerText.length,
    hasSiteCanvas: !!document.querySelector('[data-w3-site], [data-w3-canvas-site], .wb-canvas-site'),
    markers: Array.from(document.querySelectorAll('[data-w3-mode],[data-w3-device],[data-block-type],[data-rendered-block]')).slice(0, 12).map((e) => e.getAttribute('data-w3-mode') || e.getAttribute('data-w3-device') || e.getAttribute('data-block-type') || e.getAttribute('data-rendered-block')),
    h1: document.querySelector('h1')?.innerText ?? null,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  }));
  const png = path.join(OUT, `studio-koto-${vp.name}.png`);
  await page.screenshot({ path: png, fullPage: true });
  const hash = createHash('sha256').update(await import('node:fs').then((fs) => fs.readFileSync(png))).digest('hex');
  report.checks.push({ viewport: vp.name, width: vp.width, http: status, ...dom });
  report.screenshots.push({ file: path.basename(png), sha256: hash });
  await ctx.close();
}
await browser.close();
writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
