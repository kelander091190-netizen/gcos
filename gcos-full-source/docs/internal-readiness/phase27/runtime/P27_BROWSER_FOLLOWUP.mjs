/* Phase 27 browser acceptance — focused follow-up for the two fixes:
 *  - public site responsive device switching (P27-FIX-02 enabled SSR)
 *  - editor dirty -> save round trip (real backend write)
 * Fictional data only. Isolated Web 3000 + API 3102.
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('docs/internal-readiness/phase27/runtime/browser');
const seed = JSON.parse(fs.readFileSync(path.resolve('docs/internal-readiness/phase27/runtime/P27_SEED.json'), 'utf-8'));
const WEB = 'http://127.0.0.1:3000';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const requests = [];
const results = {};
const errors = [];

async function page(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on('response', (r) => {
    const u = r.url();
    if (u.includes('/api/v1/')) requests.push({ label, status: r.status(), method: r.request().method(), path: u.split('/api/v1')[1]?.split('?')[0] });
  });
  return { ctx, p };
}
async function shot(p, name) {
  for (let i = 0; i < 3; i += 1) {
    try { await p.screenshot({ path: path.join(OUT, name + '.png'), animations: 'disabled' }); return; }
    catch (e) { if (i === 2) errors.push({ shot: name, error: String(e).slice(0, 200) }); await p.waitForTimeout(500); }
  }
}
async function step(name, fn) {
  try { results[name] = await fn(); }
  catch (e) { results[name] = { ok: false, error: String(e?.message || e).slice(0, 400) }; }
}

try {
  // ---- public site at desktop / tablet / mobile viewports ----
  for (const [label, vp, expect] of [
    ['desktop', { width: 1440, height: 900 }, 'desktop'],
    ['tablet', { width: 800, height: 900 }, 'tablet'],
    ['mobile', { width: 390, height: 844 }, 'mobile'],
  ]) {
    const { ctx, p } = await page(vp, `public-${label}`);
    await step(`public_device_${label}`, async () => {
      await p.goto(WEB + `/w/${seed.slug}`, { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(1600);
      const dev = await p.locator('[data-w3-device]').first().getAttribute('data-w3-device').catch(() => null);
      const mode = await p.locator('[data-w3-mode]').first().getAttribute('data-w3-mode').catch(() => null);
      const text = await p.locator('body').innerText();
      await shot(p, `15_public_${label}`);
      return { device: dev, mode, expectedDevice: expect, deviceMatches: dev === expect,
               rendered: text.includes('P27') || text.includes('欢迎'), notFound: text.includes('打不开这个网站'),
               overflowX: await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
    });
    await ctx.close();
  }

  // ---- editor: make the doc dirty then save, verify backend write ----
  const { ctx, p } = await page({ width: 1440, height: 900 }, 'editor-save');
  await p.goto(WEB + '/login', { waitUntil: 'domcontentloaded' });
  await p.locator('input[type="email"]').first().fill(seed.email);
  await p.locator('input[type="password"]').first().fill(seed.password);
  await p.locator('button[type="submit"]').first().click();
  await p.waitForTimeout(3000);
  await step('editor_save_roundtrip', async () => {
    await p.goto(WEB + `/dashboard/website/editor/${seed.page_id}`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(2800);
    // select a block in the canvas, then edit its text in the inspector
    const canvasBlock = p.locator('[data-block-id], [data-w3-node-id], [role="button"]').first();
    let selected = false;
    if (await canvasBlock.count()) { await canvasBlock.click({ force: true }).catch(() => {}); selected = true; await p.waitForTimeout(400); }
    // find a text input/textarea in the inspector and type to make dirty
    const editable = p.locator('input[type="text"], textarea').last();
    let edited = false;
    if (await editable.count()) {
      const old = await editable.inputValue().catch(() => '');
      await editable.fill(old + ' P27E2E');
      await p.waitForTimeout(500);
      edited = true;
    }
    const beforeText = await p.locator('body').innerText();
    const dirty = beforeText.includes('未保存') || beforeText.includes('有未保存');
    // save via keyboard shortcut (works even if button disabled edge cases)
    await p.keyboard.press('Control+s').catch(() => {});
    await p.waitForTimeout(1800);
    const afterText = await p.locator('body').innerText();
    await shot(p, '16_editor_after_save');
    return { selected, edited, wasDirty: dirty, savedLabel: afterText.includes('已保存'), stillDirty: afterText.includes('未保存'), failed: afterText.includes('保存失败') };
  });
  await ctx.close();

  results.ok = true;
} catch (e) {
  results.ok = false;
  results.error = String(e?.stack || e).slice(0, 1500);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'P27_BROWSER_FOLLOWUP_RESULTS.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, 'P27_BROWSER_FOLLOWUP_REQUESTS.json'), JSON.stringify(requests, null, 2));
  fs.writeFileSync(path.join(OUT, 'P27_BROWSER_FOLLOWUP_ERRORS.json'), JSON.stringify(errors, null, 2));
  console.log(JSON.stringify(results, null, 2));
}
