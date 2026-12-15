#!/usr/bin/env node
/**
 * GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE — browser verification (independent QA).
 *
 * Drives the locally installed Microsoft Edge (Chromium engine) in headless mode through
 * the repo's declared dependency `playwright-core` (root package.json). No downloads, no installs.
 *
 * Preconditions: API (3103) + Web (3104, production `next start`) are running; chain state JSON
 * from scripts/phaseE_chain_verify.mjs exists (store slug + product id).
 *
 * Env:
 *   GCOS_PHASE_E_WEB_BASE   default http://127.0.0.1:3104
 *   PHASE_E_CHAIN_STATE     default /e/tmp/remediation_qa/chain_state.json
 *   PHASE_E_EVIDENCE_DIR    default <WS>/docs/internal-readiness/phase-e-audit-remediation/evidence
 *   PHASE_E_EDGE_EXE        default C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WS = path.resolve(__dirname, '..');
const EVIDIR = process.env.PHASE_E_EVIDENCE_DIR
  ? path.resolve(process.env.PHASE_E_EVIDENCE_DIR)
  : path.join(WS, 'docs/internal-readiness/phase-e-audit-remediation/evidence');
const STATE = process.env.PHASE_E_CHAIN_STATE ?? '/e/tmp/remediation_qa/chain_state.json';
const WEB = (process.env.GCOS_PHASE_E_WEB_BASE ?? 'http://127.0.0.1:3104').replace(/\/+$/, '');
const EDGE = process.env.PHASE_E_EDGE_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const LOG_FILE = path.join(EVIDIR, 'ev_browser_verify.log');

fs.mkdirSync(EVIDIR, { recursive: true });
const lines = [];
const t0 = new Date();
const stamp = () => new Date().toISOString();
const log = (s) => lines.push(s);

let passed = 0;
let failed = 0;
function assert(id, title, cond, detail) {
  if (cond) passed += 1;
  else failed += 1;
  log(`[${cond ? 'PASS' : 'FAIL'}] ${id} ${title}${detail ? ' | ' + detail : ''}`);
}
const norm = (s) => String(s ?? '').replace(/\u00a0/g, ' ');
/**
 * 去掉"明确否定式边界声明"再扫描示例/信任词（与 scripts/phaseE_chain_verify.mjs 的 stripNegativeNotices 同口径）：
 * 例如「不展示任何示例商品」「不显示任何示例商品或示例价格」「前端不计算金额、不展示示例商品」是中性边界声明，
 * 不是示例内容本身。原文仍保留在 v.text 中用于金额/商品名/否定声明单独断言。
 */
const stripNegativeNotices = (t) => t.replace(/不(?:会)?(?:展示|显示|计算)[^。]{0,24}示例[^。]{0,16}/g, ' ');

let browser = null;
let exitCode = 1;
let fatal = null;
try {
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const slug = state.public_store?.slug ?? state.tenant_a?.slug;
  const productId = state.product?.id;
  const productName = state.product?.name;
  if (!slug || !productId || !productName) throw new Error(`CHAIN_STATE_INCOMPLETE slug=${slug} productId=${productId}`);

  const require = createRequire(path.join(WS, 'package.json'));
  const { chromium } = require('playwright-core');
  if (!fs.existsSync(EDGE)) throw new Error(`EDGE_EXE_MISSING:${EDGE}`);
  browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
  const version = browser.version();
  log(`# BROWSER=Edge(Chromium) ${version} executable=${EDGE} headless=true engine=playwright-core`);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage();

  async function visit(url) {
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(400);
    const text = norm(await page.locator('body').innerText());
    return { status: resp ? resp.status() : 0, text };
  }

  /* ---------- 1) store page /s/{slug} ---------- */
  const storeUrl = `${WEB}/s/${slug}`;
  let v = await visit(storeUrl);
  await page.screenshot({ path: path.join(EVIDIR, 'ev_browser_store.png'), fullPage: true });
  log(`# URL1=${storeUrl} HTTP=${v.status} text_len=${v.text.length} screenshot=ev_browser_store.png`);
  assert('B01', '店铺页 /s/{slug} HTTP 200', v.status === 200, `status=${v.status}`);
  assert('B02', '店铺页展示真实商品名（来自 chain 状态）', v.text.includes(productName), `name=${JSON.stringify(productName)} found=${v.text.includes(productName)}`);
  assert('B03', '店铺页金额为服务端 display_amount 格式 "KWD 1.234"（amountMinor=1234, exponent=3）', v.text.includes('KWD 1.234'), `found=${v.text.includes('KWD 1.234')}`);
  const storeBanned = ['Studio Koto', 'studio-koto', 'koto.gcos.shop', '示例商品', '演示商品', '持牌', '24 小时', '已认证', '审核通过', '安全收款', '即时交付', '售后支持', '保证'];
  const storeAssert = stripNegativeNotices(v.text);
  const storeHits = storeBanned.filter((w) => storeAssert.includes(w));
  const storeNegRaw = (v.text.match(/不(?:会)?(?:展示|显示|计算)[^。]{0,24}示例[^。]{0,16}/g) || []).length;
  assert('B04', '店铺页去除否定式边界声明后不含示例商户/示例商品/未验证信任词', storeHits.length === 0, `banned_hits=${JSON.stringify(storeHits)} negative_notice_clauses_stripped=${storeNegRaw}`);
  assert('B05', '店铺页不含 /100 错位金额（KWD 12.34 / KWD 1234.00 / $299.00 / ¥299 等）', !/(KWD\s*12\.34|KWD\s*1234\.00|\$299\.00|¥299\b|USD\s*299)/.test(v.text), `wrong_amount_hits=${JSON.stringify((v.text.match(/(KWD\s*12\.34|KWD\s*1234\.00|\$299\.00|¥299\b|USD\s*299)/g) || []))}`);

  /* ---------- 2) product detail /s/{slug}/products/{id} ---------- */
  const prodUrl = `${WEB}/s/${slug}/products/${productId}`;
  v = await visit(prodUrl);
  await page.screenshot({ path: path.join(EVIDIR, 'ev_browser_product.png'), fullPage: true });
  log(`# URL2=${prodUrl} HTTP=${v.status} text_len=${v.text.length} screenshot=ev_browser_product.png`);
  assert('B06', '商品详情页 HTTP 200', v.status === 200, `status=${v.status}`);
  assert('B07', '商品详情页展示同一真实商品名', v.text.includes(productName), `found=${v.text.includes(productName)}`);
  assert('B08', '商品详情页展示同一服务端金额格式 "KWD 1.234"', v.text.includes('KWD 1.234'), `found=${v.text.includes('KWD 1.234')}`);
  const detailWrong = v.text.match(/(KWD\s*12\.34|KWD\s*1234\.00|\$299\.00|¥299\b|KWD\s*1\.2\b|KWD\s*0\.001)/g) || [];
  assert('B09', '商品详情页无 /100 或 /1000 错位金额、无 USD 旧夹具残留', detailWrong.length === 0, `wrong_amount_hits=${JSON.stringify(detailWrong)}`);
  const detailAssert = stripNegativeNotices(v.text);
  const detailNegRaw = (v.text.match(/不(?:会)?(?:展示|显示|计算)[^。]{0,24}示例[^。]{0,16}/g) || []).length;
  assert('B10', '商品详情页去除否定式边界声明后无 "示例商品" 占位（原文命中仅为「不展示任何示例商品」边界声明）', !detailAssert.includes('示例商品'), `sample_placeholder_found=${detailAssert.includes('示例商品')} raw_negated_notice_clauses=${detailNegRaw}`);
  const detailBanned = ['Studio Koto', 'studio-koto', 'koto.gcos.shop', '演示商品', '持牌', '24 小时', '已认证', '审核通过'];
  const detailHits = detailBanned.filter((w) => detailAssert.includes(w));
  assert('B11', '商品详情页不含未验证信任词/示例商户', detailHits.length === 0, `banned_hits=${JSON.stringify(detailHits)}`);

  /* ---------- 3) support tickets /support/tickets ---------- */
  const ticketsUrl = `${WEB}/support/tickets`;
  v = await visit(ticketsUrl);
  await page.screenshot({ path: path.join(EVIDIR, 'ev_browser_tickets.png'), fullPage: true });
  log(`# URL3=${ticketsUrl} HTTP=${v.status} text_len=${v.text.length} screenshot=ev_browser_tickets.png`);
  assert('B12', '工单页 /support/tickets HTTP 200', v.status === 200, `status=${v.status}`);
  assert('B13', '工单页出现 NOT_IMPLEMENTED 文案', v.text.includes('NOT_IMPLEMENTED'), `found=${v.text.includes('NOT_IMPLEMENTED')}`);
  assert('B14', '工单页出现 "未接入真实数据源" 说明', v.text.includes('未接入真实数据源'), `found=${v.text.includes('未接入真实数据源')}`);
  const fakeTk = v.text.match(/TK-\d{3,}/g) || [];
  const fakeOrd = v.text.match(/ORD-88\d{3,}/g) || [];
  assert('B15', '工单页无 TK-55xx 假工单号', fakeTk.length === 0, `TK_hits=${JSON.stringify(fakeTk)}`);
  assert('B16', '工单页无 ORD-88xxx 假订单号', fakeOrd.length === 0, `ORD_hits=${JSON.stringify(fakeOrd)}`);

  /* ---------- 4) marketing home / ---------- */
  const homeUrl = `${WEB}/`;
  v = await visit(homeUrl);
  await page.screenshot({ path: path.join(EVIDIR, 'ev_browser_home.png'), fullPage: true });
  log(`# URL4=${homeUrl} HTTP=${v.status} text_len=${v.text.length} screenshot=ev_browser_home.png`);
  assert('B17', '首页 / HTTP 200', v.status === 200, `status=${v.status}`);
  const homeKoto = ['studio-koto.gcos.shop', 'Studio Koto', '/s/koto'];
  const homeHits = homeKoto.filter((w) => v.text.includes(w));
  assert('B18', '首面无 studio-koto.gcos.shop / Studio Koto / /s/koto 残留', homeHits.length === 0, `hits=${JSON.stringify(homeHits)}`);

  await ctx.close();
  exitCode = failed === 0 ? 0 : 1;
} catch (e) {
  fatal = e && e.message ? e.message.split('\n')[0] : String(e);
  log(`[FATAL] ${fatal}`);
  exitCode = 2;
} finally {
  if (browser) { try { await browser.close(); } catch { /* ignore */ } }
}

const header = [
  '# GCOS PHASE E BROWSER VERIFICATION LOG',
  `EXEC_UTC: ${t0.toISOString()}`,
  `END_UTC: ${stamp()}`,
  'GIT_HEAD: 44cbb566f8ed6ceab5faa504637c022e5deb584e (baseline; 工作区改动未提交; 无 .git)',
  `WORKDIR: ${WS}`,
  'COMMAND: node scripts/remediation_browser_verify.mjs (playwright-core from root package.json + local Edge msedge.exe headless; no install)',
  `EXIT_CODE: ${exitCode}`,
  `SUMMARY: pass=${passed} fail=${failed} browser=${browser ? 'Edge ' + browser.version() : 'NOT_LAUNCHED'} fatal=${fatal ?? 'none'} screenshots=ev_browser_store.png,ev_browser_product.png,ev_browser_tickets.png,ev_browser_home.png`,
  `ARTIFACT: ${EVIDIR} (this log + 4 PNG screenshots)`,
  '===== OUTPUT =====',
];
fs.writeFileSync(LOG_FILE, `${header.concat(lines).join('\n')}\n`);
console.log(`BROWSER_VERIFY pass=${passed} fail=${failed} exit=${exitCode} fatal=${fatal ?? 'none'}`);
console.log(lines.join('\n'));
process.exit(exitCode);
