/* Phase 25 real browser acceptance against the isolated API + Web stack.
 * All data is fictional. No production endpoint, provider, funds or identity.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('docs/internal-readiness/phase25/runtime/browser');
fs.mkdirSync(OUT, { recursive: true });
const WEB = 'http://127.0.0.1:3000';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const EMAIL = process.env.P25_MERCHANT_EMAIL;
const PASSWORD = 'Phase25Test!123';
const STORE = process.env.P25_STORE_SLUG;
const SITE = process.env.P25_SITE_SLUG;
const PRODUCT = process.env.P25_PRODUCT_ID;

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const log = [];

async function newPage(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('response', (res) => {
    const url = res.url();
    if (url.includes('/api/v1/')) {
      log.push({ label, method: res.request().method(), status: res.status(), path: url.split('/api/v1')[1]?.split('?')[0] });
    }
  });
  return { ctx, page };
}

async function shot(page, name) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: false, animations: 'disabled' });
      return;
    } catch (error) {
      if (attempt === 2) throw error;
      await page.waitForTimeout(700);
    }
  }
}

const results = {};
try {
  // ---------- desktop merchant ----------
  const { ctx, page } = await newPage({ width: 1440, height: 900 }, 'desktop');
  await page.goto(WEB + '/login', { waitUntil: 'domcontentloaded' });
  await shot(page, '01_desktop_login');
  const emailInput = page.locator('input[type="email"]').first();
  const passInput = page.locator('input[type="password"]').first();
  if ((await emailInput.count()) && (await passInput.count())) {
    await emailInput.fill(EMAIL);
    await passInput.fill(PASSWORD);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForTimeout(2500);
  }
  results.login_url = page.url();
  await shot(page, '02_desktop_after_login');

  const routes = [
    ['dashboard', '/dashboard'],
    ['website', '/dashboard/website'],
    ['store', '/dashboard/store'],
    ['products', '/dashboard/products'],
    ['product_detail', `/dashboard/products/${PRODUCT}`],
    ['orders', '/dashboard/orders'],
  ];
  for (const [name, route] of routes) {
    await page.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    results['desktop_' + name] = { url: page.url(), title: await page.title() };
    await shot(page, `03_desktop_${name}`);
  }
  await ctx.close();

  // ---------- desktop buyer / public ----------
  const pub = await newPage({ width: 1440, height: 900 }, 'public');
  for (const [name, route] of [
    ['storefront', `/s/${STORE}`],
    ['product', `/s/${STORE}/products/${PRODUCT}`],
    ['checkout', `/checkout/${STORE}/${PRODUCT}`],
    ['w3_site', `/w/${SITE}`],
  ]) {
    await pub.page.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await pub.page.waitForTimeout(1200);
    results['public_' + name] = { url: pub.page.url(), title: await pub.page.title() };
    await shot(pub.page, `04_public_${name}`);
  }
  await pub.ctx.close();

  // ---------- mobile buyer ----------
  const mob = await newPage({ width: 390, height: 844 }, 'mobile');
  for (const [name, route] of [
    ['storefront', `/s/${STORE}`],
    ['product', `/s/${STORE}/products/${PRODUCT}`],
    ['w3_site', `/w/${SITE}`],
  ]) {
    await mob.page.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await mob.page.waitForTimeout(900);
    results['mobile_' + name] = { url: mob.page.url(), title: await mob.page.title() };
    await shot(mob.page, `05_mobile_${name}`);
  }
  await mob.ctx.close();

  results.ok = true;
} catch (error) {
  results.ok = false;
  results.error = String(error?.stack || error).slice(0, 2000);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'P25_BROWSER_RESULTS.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, 'P25_BROWSER_REQUESTS.json'), JSON.stringify(log, null, 2));
  console.log(JSON.stringify(results, null, 2));
}
