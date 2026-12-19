/* Real browser acceptance for the NEW UI after integration.
 * Isolated API 3102 + Web 3000 (.next_newui). All accounts are fictional.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('docs/internal-readiness/new-ui-backend-integration/screenshots');
fs.mkdirSync(OUT, { recursive: true });
const WEB = 'http://127.0.0.1:3000';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const MERCHANT_EMAIL = process.env.P25_MERCHANT_EMAIL;
const PLATFORM = { email: 'p25-platform@example.test', password: 'PlatformPass!2026' };
const STORE = process.env.P25_STORE_SLUG;
const SITE = process.env.P25_SITE_SLUG;

const browser = await chromium.launch({
  executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const requests = [];
const results = {};

async function ctx(viewport, label) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await c.newPage();
  p.on('response', (r) => {
    if (r.url().includes('/api/v1/')) {
      requests.push({ label, status: r.status(), method: r.request().method(), path: r.url().split('/api/v1')[1]?.split('?')[0] });
    }
  });
  return { c, p };
}
async function shot(p, name) {
  for (let i = 0; i < 3; i += 1) {
    try { await p.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' }); return; }
    catch (e) { if (i === 2) throw e; await p.waitForTimeout(600); }
  }
}
async function login(p, url, email, password) {
  await p.goto(WEB + url, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(600);
  const e = p.locator('input[type="email"]').first();
  const pw = p.locator('input[type="password"]').first();
  await e.fill(email); await pw.fill(password);
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(4000);
}

try {
  const m = await ctx({ width: 1440, height: 900 }, 'merchant-desktop');
  await shot(m.p, '01_new_login_desktop');
  await login(m.p, '/login', MERCHANT_EMAIL, 'Phase25Test!123');
  results.merchant_after_login = m.p.url();
  await shot(m.p, '02_new_merchant_after_login');
  for (const [name, route] of [
    ['dashboard', '/dashboard'], ['products', '/dashboard/products'],
    ['orders', '/dashboard/orders'], ['customers', '/dashboard/customers'],
    ['store', '/dashboard/store'], ['website', '/dashboard/website'],
  ]) {
    await m.p.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await m.p.waitForTimeout(1000);
    results['merchant_' + name] = { url: m.p.url(), title: await m.p.title() };
    await shot(m.p, `03_new_merchant_${name}`);
  }
  await m.c.close();

  const pf = await ctx({ width: 1440, height: 900 }, 'platform-desktop');
  await pf.p.goto(WEB + '/platform/login', { waitUntil: 'domcontentloaded' });
  await pf.p.waitForTimeout(1000);
  await shot(pf.p, '04_new_platform_login');
  await login(pf.p, '/platform/login', PLATFORM.email, PLATFORM.password);
  results.platform_after_login = pf.p.url();
  for (const [name, route] of [
    ['overview', '/platform'], ['merchants', '/platform/merchants'], ['orders', '/platform/orders'],
  ]) {
    await pf.p.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await pf.p.waitForTimeout(900);
    results['platform_' + name] = { url: pf.p.url(), title: await pf.p.title() };
    await shot(pf.p, `05_new_platform_${name}`);
  }
  await pf.c.close();

  const pub = await ctx({ width: 1440, height: 900 }, 'public-desktop');
  for (const [name, route] of [
    ['store', `/s/${STORE}`], ['w3', `/w/${SITE}`],
  ]) {
    await pub.p.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await pub.p.waitForTimeout(900);
    results['public_' + name] = { url: pub.p.url(), title: await pub.p.title() };
    await shot(pub.p, `06_new_public_${name}`);
  }
  await pub.c.close();

  const mob = await ctx({ width: 390, height: 844 }, 'mobile');
  for (const [name, route] of [
    ['login', '/login'], ['store', `/s/${STORE}`], ['w3', `/w/${SITE}`],
  ]) {
    await mob.p.goto(WEB + route, { waitUntil: 'domcontentloaded' });
    await mob.p.waitForTimeout(700);
    results['mobile_' + name] = { url: mob.p.url(), title: await mob.p.title() };
    await shot(mob.p, `07_new_mobile_${name}`);
  }
  await mob.c.close();
  results.ok = true;
} catch (error) {
  results.ok = false;
  results.error = String(error?.stack || error).slice(0, 2000);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'NEW_UI_BROWSER_RESULTS.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, 'NEW_UI_BROWSER_REQUESTS.json'), JSON.stringify(requests, null, 2));
  console.log(JSON.stringify(results, null, 2));
}
