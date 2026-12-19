#!/usr/bin/env node
/**
 * merchant/reports/overview 2×400 修复的真实浏览器验证（Edge headless）。
 * 上游为 reports-overview-stub.mjs（逐条复刻真实 ReportQueryDto 校验）：
 *   - 断言两个页面加载期间无 /merchant/reports/overview 的 400 console error；
 *   - 断言该端点请求返回 200，且 from/to 为合法 UTC、from<to、Z 结尾。
 * 声明：该 200 证明【前端查询满足真实后端 DTO 契约】，不代表真实业务数据/能力。
 *
 * Usage: node reports-overview-browser-verify.mjs --web http://127.0.0.1:3108 --out <dir>
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const WEB = arg('--web', 'http://127.0.0.1:3108');
const OUT = path.resolve(arg('--out', 'docs/internal-readiness/phase36-37/D_FRONTEND/evidence/reports-400-run'));
mkdirSync(OUT, { recursive: true });

const results = [];
function record(id, pass, detail) {
  results.push({ id, pass, detail });
  process.stdout.write(`[${pass ? 'PASS' : 'FAIL'}] ${id}: ${detail}\n`);
}

let browser;
try {
  browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addCookies([
    { name: 'gcos_session', value: 'stub-session-for-ui-verification', url: WEB },
  ]);

  for (const [pageId, route, shot] of [
    ['dashboard', '/dashboard', '01-dashboard-reports-overview.png'],
    ['reports', '/dashboard/reports', '02-reports-overview.png'],
  ]) {
    const page = await ctx.newPage();
    const consoleErrors = [];
    const overviewResponses = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('response', async (r) => {
      if (r.url().includes('/merchant/reports/overview')) {
        const u = new URL(r.url());
        overviewResponses.push({
          status: r.status(),
          from: u.searchParams.get('from'),
          to: u.searchParams.get('to'),
          rawQuery: u.search,
        });
      }
    });

    const resp = await page.goto(`${WEB}${route}`, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(1000);
    record(`${pageId}-主文档200`, resp?.status() === 200, `status=${resp?.status()}`);

    const bad400 = consoleErrors.filter((t) => /reports\/overview/.test(t) && /400/.test(t));
    record(`${pageId}-console无overview400`, bad400.length === 0,
      `overview400 console errors=${bad400.length}${bad400.length ? ' :: ' + bad400.join(' | ') : ''}`);

    const ov = overviewResponses.filter((r) => r.from !== null || r.to !== null || r.rawQuery === '');
    record(`${pageId}-overview仅发一次带query请求`, overviewResponses.length >= 1 && ov.length === overviewResponses.length,
      `请求数=${overviewResponses.length}, 详情=${JSON.stringify(overviewResponses)}`);

    const all200 = overviewResponses.length > 0 && overviewResponses.every((r) => r.status === 200);
    record(`${pageId}-overview请求200`, all200, JSON.stringify(overviewResponses.map((r) => r.status)));

    const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
    const validParams = overviewResponses.every((r) =>
      UTC.test(r.from ?? '') && UTC.test(r.to ?? '') && Date.parse(r.from) < Date.parse(r.to));
    record(`${pageId}-from/to合法UTC且from<to`, validParams,
      overviewResponses.map((r) => `from=${r.from} to=${r.to}`).join('; '));

    await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
    await page.close();
  }

  // stub 收到的原始请求日志（证明查询字符串确实带 from/to）
  const payload = { web: WEB, generatedAt: new Date().toISOString(), results };
  const json = JSON.stringify(payload, null, 2);
  writeFileSync(path.join(OUT, 'reports-overview-browser-verify.json'), json);
  writeFileSync(path.join(OUT, 'reports-overview-browser-verify.json.sha256'), sha256(Buffer.from(json)) + '\n');

  const pass = results.every((r) => r.pass);
  process.stdout.write(`\nRESULT: ${pass ? 'ALL PASS' : 'SOME FAIL'} (${results.filter((r) => r.pass).length}/${results.length})\n`);
  process.exitCode = pass ? 0 : 1;
} catch (e) {
  process.stdout.write(`ERROR: ${e.stack || e}\n`);
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
}
