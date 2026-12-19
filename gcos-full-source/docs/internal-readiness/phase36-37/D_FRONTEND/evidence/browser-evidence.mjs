#!/usr/bin/env node
/**
 * D_FRONTEND Phase36 浏览器证据采集（受控 stub 传输，仅验证 UI 状态机）。
 *
 * 声明：本脚本配合 stub-api.mjs，证明：
 *   - 三方差异页未选择租户时【不发请求】，选择后才带 tenantId 请求；
 *   - 平台总览渲染服务端字段而非硬编码 148/$1,284,930，且无 /platform/trust 死链；
 *   - 身份页显示 INTERNAL_SIMULATION / NOT_PERFORMED，无 Provider authoritative；
 *   - 用量对账单显示 NOT_PRICED / 不收费不开票；
 *   - 系统运维逐项标注 NOOP；功能开关非布尔键只读。
 * 绝不把 stub 响应当成真实业务数据；所有截图显式含「STUB TRANSPORT」环境标记。
 *
 * Usage: node browser-evidence.mjs --out <dir> --web http://127.0.0.1:3000
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const OUT = path.resolve(arg('--out', 'docs/internal-readiness/phase36-37/D_FRONTEND/evidence/browser-run'));
const WEB = arg('--web', 'http://127.0.0.1:3000');
mkdirSync(OUT, { recursive: true });

const results = [];
const requests = [];
let browser;
function record(id, pass, detail) {
  results.push({ id, pass, detail });
  process.stdout.write(`[${pass ? 'PASS' : 'FAIL'}] ${id}: ${detail}\n`);
}

try {
  browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // 中间件只检查会话 cookie 是否存在（权限由 API 网关裁决）；此处仅注入占位 cookie
  // 让浏览器能进入页面外壳以验证 UI 状态机，不代表已通过真实鉴权。
  await ctx.addCookies([
    { name: 'gcos_session', value: 'stub-session-for-ui-state-verification', url: WEB },
    { name: 'gcos_platform_session', value: 'stub-platform-session-for-ui-state-verification', url: WEB },
  ]);
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('/api/v1/')) requests.push({ method: r.method(), url: u.replace(/\?.*$/, '?…') });
  });

  // ---------- 1. 对账差异页：未选租户不发请求 ----------
  await page.goto(`${WEB}/platform/reconciliation`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1500);
  const beforeCount = requests.filter((r) => r.url.includes('reconciliation/differences')).length;
  const emptyText = await page.locator('text=请先选择租户').count();
  record('CR19-未选租户不发请求', beforeCount === 0, `differences 请求数=${beforeCount}（期望0）`);
  record('CR19-显示请选择租户空态', emptyText > 0, `匹配节点=${emptyText}`);
  await page.screenshot({ path: path.join(OUT, '01-reconciliation-no-tenant.png'), fullPage: true });

  // 选择租户后应发一次带 tenantId 的请求
  const tenantInput = page.locator('input[placeholder="输入要查询的 tenantId"]');
  await tenantInput.fill('01JSTUBTENANTID0000000000');
  await page.getByRole('button', { name: '查询该租户差异' }).click();
  await page.waitForTimeout(1500);
  const afterReqs = requests.filter((r) => r.url.includes('reconciliation/differences'));
  record('CR19-选择租户后带作用域请求', afterReqs.length >= 1, `differences 请求数=${afterReqs.length}（期望>=1）`);
  await page.screenshot({ path: path.join(OUT, '02-reconciliation-with-tenant.png'), fullPage: true });

  // ---------- 2. 平台总览：服务端字段 + 无死链 ----------
  await page.goto(`${WEB}/platform`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1500);
  const bodyText = await page.locator('body').innerText();
  record('D02-不显示硬编码巨额GMV', !bodyText.includes('$1,284,930'), '页面不含旧硬编码 $1,284,930');
  record('D02-显示stub服务端标记', bodyText.includes('STUB TRANSPORT') || bodyText.includes('MOCK_PAYMENT'), '显示服务端 payment_notice/mode');
  const badLinks = await page.locator('a[href="/platform/trust"]').count();
  record('D01-无platform-trust死链', badLinks === 0, `死链节点=${badLinks}（期望0）`);
  await page.screenshot({ path: path.join(OUT, '03-platform-overview.png'), fullPage: true });

  // ---------- 3. 身份页：INTERNAL_SIMULATION ----------
  await page.goto(`${WEB}/dashboard/settings/identity`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1200);
  const idText = await page.locator('body').innerText();
  record('CR18-无Provider-authoritative', !idText.includes('Provider authoritative'), '页面不含误导权威文案');
  record('CR18-显示INTERNAL_SIMULATION', idText.includes('INTERNAL_SIMULATION') && idText.includes('NOT_PERFORMED'), '显示模拟/未执行标记');
  await page.screenshot({ path: path.join(OUT, '04-identity-page.png'), fullPage: true });

  // ---------- 4. 系统运维：NOOP 标注 ----------
  await page.goto(`${WEB}/platform/system`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(800);
  const sysText = await page.locator('body').innerText();
  record('D03-NOOP逐项标注', (sysText.match(/NOOP/g) ?? []).length >= 2, `NOOP 出现次数>=2`);
  await page.screenshot({ path: path.join(OUT, '05-system-noop.png'), fullPage: true });

  // ---------- 5. 用量对账单：NOT_PRICED ----------
  await page.goto(`${WEB}/dashboard/settings/subscription`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1000);
  const tabs = page.getByRole('tab', { name: '用量对账单' });
  if (await tabs.count()) {
    await tabs.click();
    await page.waitForTimeout(1500);
  }
  const subText = await page.locator('body').innerText();
  record('BILLING-不收费不开票标注', subText.includes('不收费、不开票') || subText.includes('NOT_PRICED'), '显示未计价/不收费标注');
  await page.screenshot({ path: path.join(OUT, '06-usage-statement.png'), fullPage: true });

  await ctx.close();
} catch (err) {
  record('HARNESS-RUN', false, String(err));
} finally {
  if (browser) await browser.close();
}

const pass = results.every((r) => r.pass);
const out = {
  generatedAt: new Date().toISOString(),
  transport: 'STUB_API (controlled empty/error envelopes) — UI state-machine verification ONLY, NOT real business data',
  webBase: WEB,
  pass,
  results,
  apiRequestsObserved: requests,
};
const json = JSON.stringify(out, null, 2);
writeFileSync(path.join(OUT, 'browser-evidence.json'), json);
writeFileSync(path.join(OUT, 'browser-evidence.json.sha256'), sha256(Buffer.from(json)) + '  browser-evidence.json\n');
process.stdout.write(`\nRESULT: ${pass ? 'PASS' : 'FAIL'} | ${results.filter((r) => r.pass).length}/${results.length}\nOUT: ${OUT}\n`);
process.exit(pass ? 0 : 1);
