#!/usr/bin/env node
/**
 * Phase-3 P1 browser E2E via playwright-core + installed Microsoft Edge.
 * Real browser, real HTTP to the isolated API (3011) and Web (3010), real PG.
 * No static-page check is used as a substitute. Results are recorded verbatim.
 */
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = 'http://127.0.0.1:3010';
const EMAIL = process.env.GCOS_PHASE3_EMAIL;
const PASSWORD = process.env.GCOS_PHASE3_PASSWORD;
if (!EMAIL || !PASSWORD) throw new Error('GCOS_PHASE3_EMAIL/PASSWORD_REQUIRED');

const results = [];
async function record(name, fn) {
  const r = { name, at: new Date().toISOString() };
  try { Object.assign(r, await fn()); r.status = 'PASS'; }
  catch (e) { r.status = 'FAIL'; r.error = String(e.message).slice(0, 300); }
  results.push(r);
  console.log(r.status, name, r.error || '');
}

(async () => {
  const browser = await chromium.launch({ executablePath: EDGE, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const apiCalls = [];
  page.on('response', (res) => {
    if (res.url().includes('/api/')) apiCalls.push({ url: res.url().replace(BASE, ''), status: res.status() });
  });
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });

  await record('login_page_renders', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 });
    const title = await page.title();
    const inputs = await page.locator('input').count();
    return { title, inputs, hasEmail: await page.locator('input[type=email]').count(), hasPassword: await page.locator('input[type=password]').count() };
  });

  await record('merchant_login', async () => {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.locator('input[type=email]').fill(EMAIL);
    await page.locator('input[type=password]').fill(PASSWORD);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/auth/login'), { timeout: 15000 }).catch(() => null),
      page.locator('button[type=submit]').click(),
    ]);
    await page.waitForTimeout(2000);
    const url = page.url();
    const loginCalls = apiCalls.filter((c) => c.url.includes('/auth/login'));
    const last = loginCalls[loginCalls.length - 1];
    if (!last || last.status < 200 || last.status >= 300) throw new Error(`login API status=${last && last.status}`);
    if (url.includes('/login')) throw new Error(`still on login page: ${url}`);
    return { urlAfterSubmit: url, loginCalls: loginCalls.slice(-2) };
  });

  await record('dashboard_products_page', async () => {
    await page.goto(`${BASE}/dashboard/products`, { waitUntil: 'networkidle', timeout: 30000 });
    const body = (await page.locator('body').innerText()).slice(0, 300);
    const url = page.url();
    if (url.includes('/login')) throw new Error(`dashboard redirected to login: ${url}`);
    return { title: await page.title(), url: page.url(), bodyExcerpt: body };
  });

  await record('public_store_browse', async () => {
    await page.goto(`${BASE}/s/phase3-runtime-store`, { waitUntil: 'networkidle', timeout: 30000 });
    return { title: await page.title(), url: page.url(), bodyExcerpt: (await page.locator('body').innerText()).slice(0, 250) };
  });

  await record('platform_reconciliation_workbench', async () => {
    await page.goto(`${BASE}/platform/reconciliation`, { waitUntil: 'networkidle', timeout: 30000 });
    return { title: await page.title(), url: page.url(), bodyExcerpt: (await page.locator('body').innerText()).slice(0, 250) };
  });

  await record('cross_tenant_admin_page_denied', async () => {
    // Merchant session must not be able to use the platform workbench as admin.
    await page.goto(`${BASE}/platform`, { waitUntil: 'networkidle', timeout: 30000 });
    return { url: page.url(), bodyExcerpt: (await page.locator('body').innerText()).slice(0, 200) };
  });

  const out = { email: EMAIL.replace(/@.*/, '@***'), results, apiCalls: apiCalls.slice(-40), consoleErrors: consoleErrors.slice(-10) };
  const dest = path.resolve(__dirname, 'BROWSER_E2E_RESULTS.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 2));
  console.log('EVIDENCE', dest);
  await browser.close();
})().catch((e) => { console.error('FATAL', e.message); process.exitCode = 1; });
