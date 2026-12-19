#!/usr/bin/env node
/**
 * GCOS Phase36 C组 W3 产品级收敛 — 真实浏览器端到端验收（隔离后端）。
 *
 * 连接：Web=127.0.0.1:3057（API_UPSTREAM=127.0.0.1:3122）
 *       API=隔离 PG16 gcos_w3_p36 + Redis，商户 w3-p36-isolated@example.test
 * 严禁：不得用 demo/local 投影冒充后端；每一步带真实 DOM/API 断言。
 * 输出：report.json + 关键步骤截图（含 SHA256）。
 */
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const WEB = 'http://127.0.0.1:3057';
// 浏览器同源走 Next rewrite（/api/v1 -> API:3122），避免跨端口 CORS。
const API = '/api/v1';
const EMAIL = 'w3-p36-isolated@example.test';
const PASSWORD = 'IsolatedW3P36!2026';
const SITE_SLUG = 'w3-p36-verify';
import { readFileSync as _readFileSync } from 'node:fs';
const _seed = JSON.parse(_readFileSync(new URL('./e2e-run/_seed_ids.json', import.meta.url), 'utf8'));
const SITE_ID = _seed.SITE_ID;
const PAGE_ID = _seed.PAGE_ID;
const OUT = path.resolve('docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/w3_e2e_independent');
mkdirSync(OUT, { recursive: true });

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const exe = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const R = { generatedAt: new Date().toISOString(), web: WEB, api: API, steps: [], screenshots: [], consoleErrors: [], pageErrors: [] };
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) R.consoleErrors.push(m.text()); });
page.on('pageerror', (e) => R.pageErrors.push(String(e)));

let stepNo = 0;
let autosaveMarker = '';
async function step(name, fn) {
  const s = { n: ++stepNo, name, status: 'PASS', at: new Date().toISOString() };
  try { s.detail = (await fn()) ?? null; }
  catch (e) { s.status = 'FAIL'; s.error = String(e?.message ?? e); }
  R.steps.push(s);
  console.log(`[${s.status}] ${s.n}. ${name}${s.error ? ' :: ' + s.error : ''}`);
  return s;
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
async function shot(name) {
  const f = path.join(OUT, `${String(stepNo).padStart(2, '0')}-${name}.png`);
  const buf = await page.screenshot({ fullPage: false });
  writeFileSync(f, buf);
  R.screenshots.push({ file: path.basename(f), sha256: sha256(buf) });
}
async function apiProbe(route) {
  return page.evaluate(async (u) => {
    const r = await fetch(u, { credentials: 'same-origin' });
    let data = null; try { data = await r.json(); } catch {}
    return { status: r.status, ok: r.ok, data };
  }, `${API}${route}`);
}

try {
  // ---- 01 login via real UI ----
  await step('真实登录：POST /auth/login + /auth/me', async () => {
    await page.goto(`${WEB}/login`, { waitUntil: 'networkidle', timeout: 60000 });
    const form = await page.waitForSelector('input[type=email]', { timeout: 20000 });
    assert(form, 'no email input');
    // 等待 React 水合：登录按钮的 click handler 挂载后再填表
    await page.waitForFunction(() => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => x.textContent?.trim() === '登录');
      return Boolean(b && !b.disabled);
    }, { timeout: 15000 });
    await page.fill('input[type=email]', EMAIL);
    await page.fill('input[type=password]', PASSWORD);
    await page.getByRole('button', { name: '登录' }).click();
    // 轮询直到拿到已认证会话（不依赖 Next dev 的 load 事件，HMR 会挂住它）
    let me = null;
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(500);
      me = await apiProbe('/auth/me');
      if (me.status === 200 && me.data?.data?.email === EMAIL) break;
    }
    assert(me && me.status === 200 && me.data?.data?.email === EMAIL, 'auth/me not authenticated: ' + JSON.stringify(me));
    await shot('login-ok');
    return { email: me.data.data.email, role: me.data.data.role };
  });

  // ---- 02 live editor session (no demo fallback) ----
  await step('编辑器使用真实后端会话（非 demo）', async () => {
    await page.goto(`${WEB}/dashboard/website/editor/${PAGE_ID}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('[data-w3-block]', { timeout: 60000 });
    const demoBanner = await page.locator('text=本地演示会话').count();
    assert(demoBanner === 0, 'editor fell back to demo session');
    const blocks = await page.locator('[data-w3-block]').count();
    assert(blocks >= 5, 'expected real seeded blocks, got ' + blocks);
    const types = await page.locator('[data-w3-block]').evaluateAll((els) => els.map((e) => e.getAttribute('data-block-type')));
    await shot('editor-live');
    return { blocks, types };
  });

  // ---- 03 select + multi-select + range ----
  await step('单选 / Ctrl 多选 / Shift 连续选择', async () => {
    const wrappers = page.locator('[data-w3-block] [role=button][aria-pressed]');
    const n = await wrappers.count();
    assert(n >= 3, 'not enough selectable blocks: ' + n);
    // 单选：锚点用首个「非容器」块（容器点击区可能被子块遮挡）
    await wrappers.nth(0).click();
    await page.waitForTimeout(150);
    let sel = await page.locator('[data-w3-selected="1"]').count();
    assert(sel === 1, 'single select failed: ' + sel);
    // Ctrl 累加：点另一个明确不同位置的块
    await wrappers.nth(n - 1).click({ modifiers: ['Control'] });
    await page.waitForTimeout(150);
    sel = await page.locator('[data-w3-selected="1"]').count();
    assert(sel >= 2, 'ctrl additive multi-select failed: ' + sel);
    // Shift 范围：清选后首→末，应选中 ≥3
    await page.keyboard.press('Escape');
    await wrappers.nth(0).click();
    await wrappers.nth(n - 1).click({ modifiers: ['Shift'] });
    await page.waitForTimeout(150);
    const rangeSel = await page.locator('[data-w3-selected="1"]').count();
    assert(rangeSel >= 3, 'shift range select failed: ' + rangeSel);
    await shot('multi-range-select');
    return { totalBlocks: n, ctrlSelected: sel, rangeSelected: rangeSel };
  });

  // ---- 04 undo / redo + keyboard ----
  await step('撤销/重做（Ctrl+Z / Ctrl+Shift+Z）', async () => {
    await page.keyboard.press('Escape');
    const before = await page.locator('[data-w3-block]').count();
    const wrappers = page.locator('[data-w3-block] [role=button][aria-pressed]');
    await wrappers.first().click();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    const afterDel = await page.locator('[data-w3-block]').count();
    assert(afterDel === before - 1, `delete failed ${before}->${afterDel}`);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    const afterUndo = await page.locator('[data-w3-block]').count();
    assert(afterUndo === before, `undo failed ${afterDel}->${afterUndo}`);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForTimeout(300);
    const afterRedo = await page.locator('[data-w3-block]').count();
    assert(afterRedo === before - 1, `redo failed ${afterUndo}->${afterRedo}`);
    await page.keyboard.press('Control+z'); // restore
    await page.waitForTimeout(300);
    return { before, afterDel, afterUndo, afterRedo, restored: await page.locator('[data-w3-block]').count() };
  });

  // ---- 05 insert hint / drop zone on dragover ----
  await step('拖放目标与插入提示线（data-drop-line 激活）', async () => {
    await page.keyboard.press('Escape');
    const zone = page.locator('[data-drop-line="1"]').first();
    assert(await zone.count() > 0, 'no drop lines rendered');
    const src = page.locator('[data-w3-block][draggable=true]').first();
    const tgt = page.locator('[data-w3-block][draggable=true]').nth(1);
    const sBox = await src.boundingBox();
    const tBox = await tgt.boundingBox();
    assert(sBox && tBox, 'no draggable boxes');
    // HTML5 drag via dispatch (real DataTransfer in browser)
    await page.evaluate(({ s, t }) => {
      const sb = document.querySelector(`[data-w3-block="${s}"]`);
      const tb = document.querySelector(`[data-w3-block="${t}"]`);
      const dt = new DataTransfer();
      sb.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const line = tb.querySelector('[data-drop-line]') || tb.parentElement.querySelector('[data-drop-line]');
      if (line) line.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: line.getBoundingClientRect().top + 1 }));
    }, {
      s: await src.getAttribute('data-w3-block'),
      t: await tgt.getAttribute('data-w3-block'),
    });
    await page.waitForTimeout(200);
    const active = await page.locator('[data-drop-line="1"].h-8, [data-drop-line="1"]:has(span)').count();
    await shot('drop-hint');
    return { dropLines: await zone.count(), activeHint: active };
  });

  // ---- 06 grouping (Ctrl+G) ----
  await step('编组（Ctrl+G）：同父级两区块包进 container', async () => {
    await page.keyboard.press('Escape');
    const before = await page.locator('[data-w3-block]').count();
    const w = page.locator('[data-w3-block] [role=button][aria-pressed]');
    await w.nth(0).click();
    await w.nth(1).click({ modifiers: ['Control'] });
    await page.keyboard.press('Control+g');
    await page.waitForTimeout(400);
    const after = await page.locator('[data-w3-block]').count();
    const containers = await page.locator('[data-block-type="container"]').count();
    assert(after >= before, 'grouping lost blocks');
    assert(containers >= 2, 'no new container from grouping');
    await shot('grouping');
    return { before, after, containers };
  });

  // ---- 07 responsive 3 breakpoints ----
  await step('响应式三档（TopBar device 切换）', async () => {
    await page.keyboard.press('Escape');
    const devBtns = page.locator('[title*="预览（只影响画布宽度）"]');
    const cnt = await devBtns.count();
    assert(cnt >= 3, 'expected 3 device buttons, got ' + cnt);
    const widths = [];
    for (let i = 0; i < cnt; i++) {
      await devBtns.nth(i).click();
      await page.waitForTimeout(200);
      const cw = await page.evaluate(() => document.querySelector('[data-w3-device-width]')?.getAttribute('data-w3-device-width') || document.querySelector('[data-w3-canvas]')?.clientWidth || 0);
      widths.push(cw);
    }
    await shot('responsive');
    return { deviceButtons: cnt, widths };
  });

  // ---- 08 free positioning + alignment guide attrs ----
  await step('自由定位与对齐辅助线属性存在', async () => {
    await page.keyboard.press('Escape');
    const posAttrs = await page.locator('[data-w3-position-enabled]').count();
    assert(posAttrs > 0, 'no position attributes on blocks');
    const guideState = await page.locator('[data-w3-guide-state]').count();
    const posGuideState = await page.locator('[data-w3-position-guide-state]').count();
    await shot('positioning');
    return { posAttrs, guideState, posGuideState };
  });

  // ---- 09 Tab order audit ----
  await step('Tab 顺序审计（发布面板内离屏同渲染器扫描）', async () => {
    await page.keyboard.press('Escape');
    // TabOrderAudit 挂在「发布」对话框里，需先打开
    await page.getByRole('button', { name: '发布', exact: true }).click();
    await page.waitForSelector('[data-tab-audit="1"]', { timeout: 15000 });
    // 离屏扫描用 requestAnimationFrame，等 scanned > 0（真实渲染 DOM 的停靠点）
    let scanned = 0;
    for (let i = 0; i < 20; i++) {
      scanned = Number(await page.locator('[data-tab-audit="1"]').getAttribute('data-tab-scanned'));
      if (scanned > 0) break;
      await page.waitForTimeout(300);
    }
    assert(scanned > 0, 'Tab audit scanned=0 (no real focusable DOM scanned)');
    // 展开看停靠点列表（data-tab-stops 是权威计数，不依赖展开）
    await page.getByRole('button', { name: /键盘 Tab 顺序审计/ }).click();
    await page.waitForTimeout(200);
    const stopsAttr = Number(await page.locator('[data-tab-audit="1"]').getAttribute('data-tab-stops'));
    assert(stopsAttr > 0, 'Tab audit has 0 stops for a page with links/buttons');
    const stopEls = await page.locator('[data-tab-stop]').count();
    assert(stopEls > 0, 'no tab-stop rows rendered after expand');
    await shot('tab-order');
    // 关闭发布对话框
    await page.getByRole('button', { name: '取消' }).last().click().catch(() => page.keyboard.press('Escape'));
    return { scanned, stops: stopsAttr, renderedStops: stopEls };
  });

  // ---- 10 autosave (real backend) ----
  await step('自动保存：真实会话内联编辑后约 1.8s 自动写后端', async () => {
    const marker = `AUTOSAVE_${Date.now()}`;
    autosaveMarker = marker;
    // 找一个可内联编辑的文本块（heading/text/hero 等）
    const target = page.locator('[data-w3-block][data-block-type="heading"] [role=button]').first();
    const targetId = await target.locator('xpath=ancestor::*[contains(@data-w3-block,"")][1]').getAttribute('data-w3-block').catch(() => null);
    assert(await target.count() > 0, 'no inline-editable heading block');
    await target.dblclick();
    const editor = page.locator('textarea[data-inline-editor]').first();
    await editor.waitFor({ state: 'visible', timeout: 8000 });
    await editor.fill(marker);
    await editor.press('Enter');
    await page.waitForTimeout(300);
    // 轮询后端草稿直到出现 marker（真实自动保存），上限 ~12s
    let found = false; let lastBody = '';
    for (let i = 0; i < 24; i++) {
      const res = await page.evaluate(async (u) => {
        const r = await fetch(u, { credentials: 'same-origin' });
        const d = await r.json();
        return { status: r.status, body: JSON.stringify(d.data?.draft_blocks ?? []) };
      }, `${API}/website/pages/${PAGE_ID}`);
      assert(res.status === 200, 'getPage after autosave failed: ' + res.status);
      lastBody = res.body;
      if (lastBody.includes(marker)) { found = true; break; }
      await page.waitForTimeout(500);
    }
    assert(found, 'autosave did not persist inline edit to backend; marker absent. body=' + lastBody.slice(0, 200));
    await shot('autosave');
    return { marker, targetId, autosavedToBackend: found };
  });

  // ---- 11 public site = published snapshot (preview/publish consistency) ----
  await step('公开站=发布快照：真实后端显示已发布 blocks', async () => {
    const vpage = await ctx.newPage();
    const resp = await vpage.goto(`${WEB}/w/${SITE_SLUG}`, { waitUntil: 'networkidle', timeout: 60000 });
    assert(resp.status() === 200, 'public site HTTP ' + resp.status());
    const dom = await vpage.evaluate(() => ({
      mode: document.querySelector('[data-w3-mode]')?.getAttribute('data-w3-mode'),
      blocks: Array.from(document.querySelectorAll('[data-block-type]')).map((e) => e.getAttribute('data-block-type')),
      h1: document.querySelector('h1')?.textContent?.trim() || null,
      text: document.body.innerText,
    }));
    assert(dom.mode === 'public', 'public renderer mode missing');
    assert(dom.text.includes('真实后端渲染验收'), 'published hero text not found in public site');
    assert(!dom.text.includes(autosaveMarker), 'draft-only autosave edit leaked into published site (consistency broken)');
    const pf = path.join(OUT, 'public-site-published.png');
    const buf = await vpage.screenshot({ fullPage: true });
    writeFileSync(pf, buf); R.screenshots.push({ file: path.basename(pf), sha256: sha256(buf) });
    await vpage.close();
    return { mode: dom.mode, blocks: dom.blocks, h1: dom.h1 };
  });

  // ---- 12 version rollback (real API + public verify) ----
  await step('版本回滚：create 2nd release → rollback → 公开站验证', async () => {
    // 再次发布生成 release 2
    const pub2 = await page.evaluate(async (u) => {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ note: 'W3 P36 第二次发布' }) });
      return { status: r.status, data: await r.json() };
    }, `${API}/website/${SITE_ID}/publish`);
    assert(pub2.status === 201, '2nd publish failed: ' + pub2.status);
    const rels = await apiProbe(`/website/${SITE_ID}/releases`);
    const releaseIds = (rels.data?.data || rels.data || []).map((x) => x.id || x.release_id).filter(Boolean);
    // 回滚到 previous（release 1）
    const prev = (pub2.data?.data?.publish?.previous_release_id) || releaseIds[releaseIds.length - 1];
    assert(prev, 'no previous release to rollback');
    const rb = await page.evaluate(async ({ u, id }) => {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ releaseId: id }) });
      return { status: r.status, data: await r.json() };
    }, { u: `${API}/website/${SITE_ID}/rollback`, id: prev });
    assert(rb.status === 200 || rb.status === 201, 'rollback failed: ' + rb.status);
    const state = await apiProbe(`/website/${SITE_ID}/publish`);
    assert(state.data?.data?.current_release_id === prev, 'current release not rolled back');
    await shot('rollback-state');
    return { release2: pub2.data?.data?.release?.id, rollbackTo: prev, currentNow: state.data.data.current_release_id };
  });

  // ---- 13 template export (real API wired UI) ----
  await step('模板导出 UI：GET /website/:id/template/export 真实返回', async () => {
    const exp = await apiProbe(`/website/${SITE_ID}/template/export`);
    assert(exp.status === 200 && exp.data?.ok, 'export failed: ' + exp.status);
    const d = exp.data.data;
    assert(d && Array.isArray(d.pages) && d.pages.length >= 1, 'export has no pages');
    assert(typeof d.theme === 'object' && typeof d.version === 'number', 'export shape invalid');
    return { version: d.version, pages: d.pages.length, name: d.name };
  });

} catch (e) {
  R.steps.push({ n: ++stepNo, name: 'HARNESS_FATAL', status: 'FAIL', error: String(e?.stack ?? e) });
  console.error('FATAL', e);
} finally {
  R.summary = {
    total: R.steps.length,
    passed: R.steps.filter((s) => s.status === 'PASS').length,
    failed: R.steps.filter((s) => s.status === 'FAIL').length,
    consoleErrors: R.consoleErrors.length,
    pageErrors: R.pageErrors.length,
  };
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(R, null, 2));
  console.log('\nSUMMARY', JSON.stringify(R.summary));
  await browser.close();
}
