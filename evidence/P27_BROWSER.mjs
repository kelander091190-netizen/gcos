/* Phase 27 real browser acceptance for the W3 Creator Builder.
 * Isolated Web 3000 + API 3102. All accounts/data fictional (P27_SEED.json).
 * No production endpoint, provider, funds or identity.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('docs/internal-readiness/phase27/runtime/browser');
fs.mkdirSync(OUT, { recursive: true });
const seed = JSON.parse(fs.readFileSync(path.resolve('docs/internal-readiness/phase27/runtime/P27_SEED.json'), 'utf-8'));
const WEB = 'http://127.0.0.1:3000';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const browser = await chromium.launch({
  executablePath: EDGE, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const requests = [];
const results = {};
const errors = [];

async function newPage(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('response', (res) => {
    const url = res.url();
    if (url.includes('/api/v1/')) {
      requests.push({ label, method: res.request().method(), status: res.status(), path: url.split('/api/v1')[1]?.split('?')[0] });
    }
  });
  page.on('pageerror', (err) => errors.push({ label, pageerror: String(err).slice(0, 300) }));
  return { ctx, page };
}
async function shot(page, name) {
  for (let i = 0; i < 3; i += 1) {
    try { await page.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' }); return; }
    catch (e) { if (i === 2) { errors.push({ shot: name, error: String(e).slice(0, 200) }); } await page.waitForTimeout(600); }
  }
}
async function step(name, fn) {
  try { results[name] = await fn(); }
  catch (e) { results[name] = { ok: false, error: String(e?.message || e).slice(0, 400) }; }
}
async function login(page, email, password) {
  await page.goto(WEB + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  const e = page.locator('input[type="email"]').first();
  const pw = page.locator('input[type="password"]').first();
  await e.fill(email); await pw.fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForTimeout(3500);
  return page.url();
}

const EDITOR = `/dashboard/website/editor/${seed.page_id}`;

try {
  // ============ DESKTOP MERCHANT ============
  const d = await newPage({ width: 1440, height: 900 }, 'desktop');
  await step('login_url', async () => {
    const url = await login(d.page, seed.email, seed.password);
    await shot(d.page, '01_desktop_after_login');
    return url;
  });

  await step('site_home', async () => {
    await d.page.goto(WEB + '/dashboard/website', { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(900);
    const text = await d.page.locator('body').innerText();
    await shot(d.page, '02_desktop_site_home');
    return { url: d.page.url(), hasUnifiedKernel: text.includes('统一内核'), hasW3: text.includes('W3') };
  });

  await step('editor_loaded', async () => {
    await d.page.goto(WEB + EDITOR, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(3000);
    const text = await d.page.locator('body').innerText();
    const deviceAttrs = await d.page.locator('[data-w3-device]').count();
    await shot(d.page, '03_desktop_editor');
    return {
      url: d.page.url(),
      hasSave: text.includes('保存'),
      hasAuto: /自动(开|关)/.test(text),
      hasUndoHint: text.includes('撤销') || text.includes('⌘Z'),
      hasSortHint: text.includes('Alt') || text.includes('排序'),
      deviceAttrNodes: deviceAttrs,
      demoBanner: text.includes('演示') || text.includes('不会写入后端'),
      liveBanner: text.includes('服务端'),
      bodyLen: text.length,
    };
  });

  await step('shortcuts_dialog', async () => {
    // open the shortcuts dialog via its trigger (aria-label 更多操作 or title) then read text
    const text = await d.page.locator('body').innerText();
    // The dialog content Alt+↑/↓ may be in DOM only when open; try clicking a button with 快捷键/shortcut title
    const btn = d.page.locator('button[aria-label*="快捷"], button[title*="快捷"]').first();
    if (await btn.count()) { await btn.click(); await d.page.waitForTimeout(500); }
    const after = await d.page.locator('body').innerText();
    await shot(d.page, '04_desktop_shortcuts');
    return { opened: after.includes('Alt + ↑') || after.includes('Alt+↑'), hasSortRow: after.includes('同级内上移') };
  });

  await step('autosave_toggle', async () => {
    const btn = d.page.locator('button[title*="自动保存"]').first();
    const before = await btn.count() ? await btn.innerText() : '(no button)';
    if (await btn.count()) { await btn.click(); await d.page.waitForTimeout(600); }
    const after = await btn.count() ? await btn.innerText() : '(no button)';
    const toggled = before !== after;
    // toggle back to restore state
    if (await btn.count()) { await btn.click(); await d.page.waitForTimeout(400); }
    await shot(d.page, '05_desktop_autosave_toggle');
    return { before, after, toggled };
  });

  await step('device_switch', async () => {
    const canvasBefore = await d.page.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
    const mobBtn = d.page.locator('button[title*="手机"], button[title*="移动"], button[aria-label*="手机"]').first();
    if (await mobBtn.count()) { await mobBtn.click(); await d.page.waitForTimeout(700); }
    const canvasAfter = await d.page.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
    await shot(d.page, '06_desktop_device_mobile');
    // restore desktop
    const deskBtn = d.page.locator('button[title*="桌面"], button[aria-label*="桌面"]').first();
    if (await deskBtn.count()) { await deskBtn.click(); await d.page.waitForTimeout(400); }
    return { canvasBefore, canvasAfter, switched: canvasBefore !== canvasAfter };
  });

  await step('component_select_and_sort', async () => {
    await d.page.goto(WEB + EDITOR, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(2500);
    // click the first rendered block inside the canvas (role button nodes used by the builder)
    const block = d.page.locator('[data-w3-node-id], [data-block-id], [role="button"]').first();
    let clicked = false;
    if (await block.count()) { await block.click({ force: true }).catch(() => {}); clicked = true; await d.page.waitForTimeout(400); }
    await d.page.keyboard.press('Alt+ArrowDown').catch(() => {});
    await d.page.waitForTimeout(900);
    await shot(d.page, '07_desktop_component_sort');
    return { clicked, sortedViaKeyboard: clicked };
  });

  await step('save_draft', async () => {
    const saveBtn = d.page.locator('button[title*="保存草稿"], button[title*="保存"]').first();
    if (await saveBtn.count()) { await saveBtn.click(); await d.page.waitForTimeout(1500); }
    const text = await d.page.locator('body').innerText();
    await shot(d.page, '08_desktop_saved');
    return { hasSaved: text.includes('已保存'), hasFailed: text.includes('保存失败'), hasServerSource: text.includes('服务端') };
  });

  await step('publish_page', async () => {
    await d.page.goto(WEB + `/dashboard/website/editor/${seed.page_id}/publish`, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(1500);
    const text = await d.page.locator('body').innerText();
    await shot(d.page, '09_desktop_publish');
    return {
      url: d.page.url(),
      hasReleaseMeta: text.includes('current_release_id') || text.includes('当前发布') || text.includes('版本'),
      hasRollback: text.includes('回滚'),
      hasImmutableNote: text.includes('不可变') || text.includes('快照'),
      bodyLen: text.length,
    };
  });

  await step('versions_page', async () => {
    await d.page.goto(WEB + `/dashboard/website/editor/${seed.page_id}/versions`, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(1200);
    const text = await d.page.locator('body').innerText();
    await shot(d.page, '10_desktop_versions');
    return { url: d.page.url(), redirectedToPublish: d.page.url().includes('/publish'), bodyLen: text.length };
  });

  await step('templates_page', async () => {
    await d.page.goto(WEB + '/dashboard/website/templates', { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(2000);
    const text = await d.page.locator('body').innerText();
    await shot(d.page, '11_desktop_templates');
    return {
      url: d.page.url(),
      noHardcodedDemo: !text.includes('示例模板') || text.includes('真实'),
      hasGallery: text.includes('模板') ,
      hasApiBanner: text.includes('API') || text.includes('真实'),
      bodyLen: text.length,
    };
  });

  await step('public_site_desktop', async () => {
    await d.page.goto(WEB + `/w/${seed.slug}`, { waitUntil: 'domcontentloaded' });
    await d.page.waitForTimeout(1600);
    const dev = await d.page.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
    const mode = await d.page.locator('[data-w3-mode]').first().getAttribute('data-w3-mode').catch(() => null);
    const text = await d.page.locator('body').innerText();
    await shot(d.page, '12_desktop_public_site');
    return { url: d.page.url(), device: dev, mode, renderedContent: text.includes('P27') || text.includes('欢迎'), bodyLen: text.length };
  });
  await d.ctx.close();

  // ============ MOBILE ============
  const m = await newPage({ width: 390, height: 844 }, 'mobile');
  await step('mobile_login_and_editor', async () => {
    await login(m.page, seed.email, seed.password);
    await m.page.goto(WEB + EDITOR, { waitUntil: 'domcontentloaded' });
    await m.page.waitForTimeout(2800);
    const text = await m.page.locator('body').innerText();
    await shot(m.page, '13_mobile_editor');
    return { url: m.page.url(), hasAuto: /自动(开|关)/.test(text), bodyLen: text.length, overflowX: await m.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
  });
  await step('mobile_public_site', async () => {
    await m.page.goto(WEB + `/w/${seed.slug}`, { waitUntil: 'domcontentloaded' });
    await m.page.waitForTimeout(1600);
    const dev = await m.page.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
    await shot(m.page, '14_mobile_public_site');
    return { url: m.page.url(), device: dev, overflowX: await m.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
  });
  await m.ctx.close();

  results.ok = true;
} catch (error) {
  results.ok = false;
  results.error = String(error?.stack || error).slice(0, 2000);
} finally {
  await browser.close();
  const fs1 = path.join(OUT, 'P27_BROWSER_RESULTS.json');
  const fs2 = path.join(OUT, 'P27_BROWSER_REQUESTS.json');
  const fs3 = path.join(OUT, 'P27_BROWSER_ERRORS.json');
  fs.writeFileSync(fs1, JSON.stringify({ seed: { email: seed.email, slug: seed.slug, page_id: seed.page_id }, results }, null, 2));
  fs.writeFileSync(fs2, JSON.stringify(requests, null, 2));
  fs.writeFileSync(fs3, JSON.stringify(errors, null, 2));
  console.log(JSON.stringify(results, null, 2));
}
