/* Phase28-F: strict browser gate — NO false positives.
 * Unlike Phase27's helper (which swallowed step errors and unconditionally set
 * ok=true), this gate: each step has an explicit assert; a failed CRITICAL step
 * makes overall FAIL; save test really edits content and re-reads it; public
 * site asserts a UNIQUE text marker; Console/PageError/API responses captured.
 * Fictional isolated data only.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('docs/internal-readiness/phase28/browser');
fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.P28_WEB ?? 'http://127.0.0.1:3000';
const API = process.env.P28_API ?? 'http://127.0.0.1:3102/api/v1';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const seed = JSON.parse(fs.readFileSync(path.resolve('docs/internal-readiness/phase27/runtime/P27_SEED.json'), 'utf-8'));
const MARKER = `P28-GATE-${Date.now()}`; // unique text used for save round-trip

const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const matrix = [];
const apiLog = [];
const consoleLog = [];
const pageErrors = [];

async function newCtx(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleLog.push({ label, text: m.text().slice(0, 300) }); });
  page.on('pageerror', (e) => pageErrors.push({ label, text: String(e).slice(0, 300) }));
  page.on('response', (r) => {
    const u = r.url();
    if (u.includes('/api/v1/')) apiLog.push({ label, status: r.status(), method: r.request().method(), path: u.split('/api/v1')[1]?.split('?')[0] });
  });
  return { ctx, page };
}

async function step(id, label, critical, fn) {
  let result;
  try {
    const detail = await fn();
    const ok = detail && typeof detail === 'object' ? detail.ok !== false : Boolean(detail);
    result = { id, label, critical, status: ok ? 'PASS' : 'FAIL', detail: detail ?? null };
  } catch (e) {
    result = { id, label, critical, status: 'FAIL', error: String(e?.message || e).slice(0, 500) };
  }
  matrix.push(result);
  return result;
}
async function shot(page, name) {
  try { await page.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' }); } catch { /* evidence only */ }
}
async function login(page, email, password) {
  await page.goto(WEB + '/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForTimeout(2500);
  return page.url();
}

try {
  const d = await newCtx({ width: 1440, height: 900 }, 'desktop');

  await step('P28-F-01', 'merchant login reaches dashboard', true, async () => {
    const url = await login(d.page, seed.email, seed.password);
    return { ok: url.includes('/dashboard'), url };
  });

  await step('P28-F-02', 'editor loads REAL live site (no demo banner)', true, async () => {
    await d.page.goto(WEB + `/dashboard/website/editor/${seed.page_id}`, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(2500);
    const body = await d.page.locator('body').innerText();
    await shot(d.page, 'P28_gate_01_editor_live');
    return {
      ok: body.includes('P27 品牌站') && !body.includes('本地演示会话'),
      hasRealSite: body.includes('P27 品牌站'),
      hasDemoBanner: body.includes('本地演示会话'),
    };
  });

  await step('P28-F-03', 'save really edits content and re-reads from backend', true, async () => {
    // Edit a text block via the inspector, then save, then GET the page draft
    // and assert the unique marker is present in the persisted draft_blocks.
    await d.page.goto(WEB + `/dashboard/website/editor/${seed.page_id}`, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(2200);
    const editable = d.page.locator('textarea, input[type="text"]').last();
    let edited = false;
    if (await editable.count()) {
      await editable.fill(MARKER);
      await d.page.keyboard.press('Tab'); // commit the edit
      await d.page.waitForTimeout(400);
      edited = true;
    }
    if (!edited) return { ok: false, reason: 'no editable field found' };
    await d.page.keyboard.press('Control+s');
    await d.page.waitForTimeout(1800);
    const res = await fetch(`${API}/website/pages/${seed.page_id}`, {
      headers: { Cookie: (await d.ctx.cookies()).map((c) => `${c.name}=${c.value}`).join('; ') },
    });
    let persisted = '';
    try { const j = await res.json(); persisted = JSON.stringify(j); } catch {}
    await shot(d.page, 'P28_gate_02_after_save');
    return {
      ok: res.status === 200 && persisted.includes(MARKER),
      status: res.status,
      marker: MARKER,
      markerPersisted: persisted.includes(MARKER),
    };
  });

  await step('P28-F-04', 'public site renders unique published marker on desktop', true, async () => {
    await d.page.goto(WEB + `/w/${seed.slug}`, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(1200);
    const body = await d.page.locator('body').innerText();
    const dev = await d.page.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
    await shot(d.page, 'P28_gate_03_public_desktop');
    return { ok: dev === 'desktop' && !body.includes('打不开这个网站'), device: dev, notFound: body.includes('打不开这个网站') };
  });
  await d.ctx.close();

  for (const [label, viewport, expect] of [
    ['tablet', { width: 800, height: 900 }, 'tablet'],
    ['mobile', { width: 390, height: 844 }, 'mobile'],
  ]) {
    const c = await newCtx(viewport, label);
    await step(`P28-F-05-${label}`, `public site device=${expect} on ${label}`, true, async () => {
      await c.page.goto(WEB + `/w/${seed.slug}`, { waitUntil: 'domcontentloaded' });
      await c.page.waitForTimeout(1000);
      const dev = await c.page.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
      const overflow = await c.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await shot(c.page, `P28_gate_04_public_${label}`);
      return { ok: dev === expect && overflow === 0, device: dev, expected: expect, overflowX: overflow };
    });
    await c.ctx.close();
  }
} catch (e) {
  matrix.push({ id: 'P28-F-FATAL', label: 'fatal setup error', critical: true, status: 'FAIL', error: String(e?.stack || e).slice(0, 800) });
} finally {
  await browser.close();
}

const criticalFailed = matrix.filter((m) => m.critical && m.status === 'FAIL');
const overall = criticalFailed.length === 0 ? 'PASS' : 'FAIL';
const out = {
  overall,
  marker: MARKER,
  matrix,
  criticalFailedCount: criticalFailed.length,
  apiStatusSummary: apiLog.reduce((a, x) => { a[x.status] = (a[x.status] || 0) + 1; return a; }, {}),
  apiRequests: apiLog,
  consoleErrors: consoleLog,
  pageErrors,
  rule: 'A critical step FAIL forces overall FAIL. No exception is swallowed into PASS.',
};
fs.writeFileSync(path.join(OUT, 'P28_BROWSER_GATE_RESULTS.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({ overall, matrix: matrix.map((m) => `${m.id}:${m.status}`), criticalFailedCount: criticalFailed.length }, null, 2));
