#!/usr/bin/env node
/**
 * G4 favicon 404 修复浏览器验证。
 * 目标：确认 /favicon.ico 与 /icon.svg 均 200、HTML 带 <link rel="icon">、
 * 且 /w/studio-koto 加载期间浏览器不再产生 favicon 404。
 * 只读验证，不改动任何源码。
 *
 * Usage: node favicon-browser-verify.mjs --web http://127.0.0.1:3107 --out <dir>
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
const WEB = arg('--web', 'http://127.0.0.1:3107');
const OUT = path.resolve(arg('--out', 'docs/internal-readiness/phase36-37/D_FRONTEND/evidence/favicon-run'));
mkdirSync(OUT, { recursive: true });

const results = [];
function record(id, pass, detail) {
  results.push({ id, pass, detail });
  process.stdout.write(`[${pass ? 'PASS' : 'FAIL'}] ${id}: ${detail}\n`);
}

let browser;
try {
  browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  const failures = [];
  const iconResponses = [];
  page.on('console', (m) => {
    if (m.type() === 'error') failures.push({ kind: 'console', text: m.text() });
  });
  page.on('response', (r) => {
    const u = r.url();
    if (u.includes('favicon.ico') || u.includes('icon.svg')) {
      iconResponses.push({ url: u.replace(WEB, ''), status: r.status() });
    }
  });
  page.on('requestfailed', (r) => {
    const u = r.url();
    if (u.includes('favicon') || u.includes('icon.svg')) {
      failures.push({ kind: 'requestfailed', text: u.replace(WEB, '') });
    }
  });

  const resp = await page.goto(`${WEB}/w/studio-koto`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1200);
  record('W3页面-主文档200', resp?.status() === 200, `status=${resp?.status()}`);

  const html = await page.content();
  record('HTML含<link rel=icon>', /<link[^>]+rel="icon"/.test(html), '检测到 rel=icon link 标签');

  const fav = iconResponses.filter((r) => r.url.includes('favicon.ico'));
  const svg = iconResponses.filter((r) => r.url.includes('icon.svg'));
  const favOk = fav.every((r) => r.status === 200);
  const svgOk = svg.every((r) => r.status === 200);
  record('favicon.ico响应200', favOk, JSON.stringify(fav));
  record('icon.svg响应200', svgOk, JSON.stringify(svg));

  const favicon404 = failures.filter(
    (f) => /favicon\.ico/.test(f.text) && /404|Failed to load resource/i.test(f.text),
  );
  const allIconFail = failures.filter((f) => /favicon|icon\.svg/i.test(f.text));
  record('无favicon相关console/请求失败', favicon404.length === 0 && allIconFail.length === 0,
    `favicon404=${favicon404.length}, 全部icon失败=${allIconFail.length}; 详情=${JSON.stringify(allIconFail)}`);

  // 直接访问两个资源，确认显式 200
  for (const p of ['/favicon.ico', '/icon.svg']) {
    const r = await page.request.get(`${WEB}${p}`);
    record(`直取${p}-200`, r.status() === 200, `status=${r.status()} type=${r.headers()['content-type']}`);
  }

  const shot = path.join(OUT, 'w3-favicon-ok.png');
  await page.screenshot({ path: shot, fullPage: false });
  record('截图已保存', true, shot);

  const payload = {
    web: WEB,
    generatedAt: new Date().toISOString(),
    iconResponses,
    failures,
    results,
  };
  const json = JSON.stringify(payload, null, 2);
  writeFileSync(path.join(OUT, 'favicon-browser-verify.json'), json);
  writeFileSync(path.join(OUT, 'favicon-browser-verify.json.sha256'), sha256(Buffer.from(json)) + '\n');

  const pass = results.every((r) => r.pass);
  process.stdout.write(`\nRESULT: ${pass ? 'ALL PASS' : 'SOME FAIL'} (${results.filter((r) => r.pass).length}/${results.length})\n`);
  process.exitCode = pass ? 0 : 1;
} catch (e) {
  process.stdout.write(`ERROR: ${e.stack || e}\n`);
  process.exitCode = 2;
} finally {
  if (browser) await browser.close();
}
