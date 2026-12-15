#!/usr/bin/env node
/**
 * GCOS Phase E 真实业务链路验收脚本（A/B/C/D）
 *
 * 任务：GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001
 *
 * 运行模式（argv[2]）：
 *   api   —— 链路 A（商户真实操作：注册→建店→发布→夹具→建商品→改价 USD/JPY/KWD→上架→公开读取）
 *            与链路 B（负向与隔离：旧字段 400、未登录 401、未知资源 404、跨租户 404、非法状态迁移 400、
 *            下架后公开不可见、再上架；未知 slug / 未知商品 404）。
 *            写入 ev_chain_A.log / ev_chain_B.log，状态写入 PHASE_E_CHAIN_STATE（供 web 模式复用）。
 *   web   —— 链路 C：真实 `next start` 渲染（API 在线）：/s/{slug} 与 /s/{slug}/products/{id}
 *            展示服务端返回的商品名与 display_amount；不含示例数据 / 未验证信任词。
 *   down  —— 链路 D：API 已停止后访问同样两个 Web 页面：展示真实连接失败错误态，
 *            不回退示例商品、不显示伪造金额。
 *
 * 说明与边界：
 * - 只发真实 HTTP 请求到本机隔离服务（API 3103 / Web 3104），连接隔离 PG16 scratch 库；不连接生产。
 * - 为让真实发布闸门（assertPublishable）能够通过，链路由数据库管理员在 **隔离 scratch 库** 注入两类测试夹具：
 *     (1) file_object：status=available, scan_status=clean, purpose=digital_delivery，属本次注册租户；
 *     (2) product_category_policy：category_code=digital-goods, status=allowed。
 *   夹具 SQL 与理由写入 ev_chains_result.json 的 fixtures 字段；生产代码/闸门未做任何绕过。
 * - 管理员口令只从进程环境变量读取，绝不写入日志或结果文件。
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WS = path.resolve(__dirname, '..');
const EVDIR = process.env.PHASE_E_EVIDENCE_DIR
  ? path.resolve(process.env.PHASE_E_EVIDENCE_DIR)
  : path.join(WS, 'docs/internal-readiness/post-delivery-audit-remediation/evidence');
const RESULT_JSON = path.join(EVDIR, 'ev_chains_result.json');
const STATE_JSON = process.env.PHASE_E_CHAIN_STATE ?? path.join(WS, 'scripts', '.phaseE_chain_state.json');

const API = (process.env.GCOS_PHASE_E_API_BASE ?? 'http://127.0.0.1:3103').replace(/\/+$/, '');
const WEB = (process.env.GCOS_PHASE_E_WEB_BASE ?? 'http://127.0.0.1:3104').replace(/\/+$/, '');
const PREFIX = '/api/v1';

const MODE = process.argv[2] ?? '';
const STAMP = new Date().toISOString();
const RUN_ID = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

fs.mkdirSync(EVDIR, { recursive: true });

function loadResult() {
  if (fs.existsSync(RESULT_JSON)) {
    try {
      return JSON.parse(fs.readFileSync(RESULT_JSON, 'utf8'));
    } catch {
      /* fallthrough */
    }
  }
  return { task: 'GCOS-PHASE-E-INTEGRATION-REGRESSION-AND-DELIVERY-001', started_at: STAMP, chains: {}, steps: [] };
}
function saveResult(r) {
  r.updated_at = new Date().toISOString();
  fs.writeFileSync(RESULT_JSON, JSON.stringify(r, null, 2));
}

class Log {
  constructor(file, header) {
    this.file = path.join(EVDIR, file);
    this.lines = [
      '# GCOS PHASE E CHAIN EVIDENCE LOG',
      `# LOG_NAME=${file}`,
      `# START_UTC=${STAMP}`,
      `# MODE=${MODE}`,
      `# WORKDIR=${WS}`,
      `# API_BASE=${API} WEB_BASE=${WEB}`,
      `# COMMAND=node scripts/phaseE_chain_verify.mjs ${MODE}`,
      `# RUN_ID=${RUN_ID}`,
      '# ----------------------------------------------------------------',
      ...header,
    ];
    this.pass = 0;
    this.fail = 0;
    this.steps = [];
    // 允许以 `cond ? log.ok : log.bad` 形式传递方法引用而不丢失 this
    this.ok = this.ok.bind(this);
    this.bad = this.bad.bind(this);
  }
  ok(id, title, detail) {
    this.pass += 1;
    const d = detail === undefined ? '' : ` | ${detail}`;
    this.lines.push(`[PASS] ${id} ${title}${d}`);
    this.steps.push({ id, title, ok: true, detail: detail ?? null });
  }
  bad(id, title, detail) {
    this.fail += 1;
    const d = detail === undefined ? '' : ` | ${detail}`;
    this.lines.push(`[FAIL] ${id} ${title}${d}`);
    this.steps.push({ id, title, ok: false, detail: detail ?? null });
  }
  info(text) {
    this.lines.push(`[INFO] ${text}`);
  }
  finish(extraFilePrefix) {
    const end = new Date().toISOString();
    this.lines.push('# ----------------------------------------------------------------');
    this.lines.push(`# END_UTC=${end}`);
    this.lines.push(`# TOTAL_STEPS=${this.pass + this.fail} PASS=${this.pass} FAIL=${this.fail}`);
    this.lines.push(`CHAIN_EXIT=${this.fail === 0 ? 0 : 1}`);
    fs.writeFileSync(this.file, `${this.lines.join('\n')}\n`);
    if (extraFilePrefix) {
      const res = loadResult();
      res.chains[extraFilePrefix] = {
        log: path.basename(this.file),
        started_at: STAMP,
        ended_at: end,
        total: this.pass + this.fail,
        pass: this.pass,
        fail: this.fail,
        steps: this.steps,
      };
      saveResult(res);
    }
    return this.fail === 0 ? 0 : 1;
  }
}

/** ---- 极简 cookie jar（只用于同一 base 的服务端会话） ---- */
class Jar {
  constructor() {
    this.cookies = new Map();
  }
  absorb(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const first = raw.split(';')[0];
      const idx = first.indexOf('=');
      if (idx <= 0) continue;
      const name = first.slice(0, idx).trim();
      const value = first.slice(idx + 1).trim();
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function call(base, method, urlPath, { body, jar } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (jar && jar.header()) headers.cookie = jar.header();
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  if (jar) jar.absorb(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-json */
  }
  return { status: res.status, json, text, contentType: res.headers.get('content-type') ?? '' };
}
const errCode = (r) => r.json?.error?.code ?? null;
const summarize = (r) => `status=${r.status} code=${errCode(r) ?? r.json?.ok ?? 'n/a'} body=${r.text.slice(0, 300)}`;

function ulidLike() {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '01J';
  for (let i = 0; i < 23; i += 1) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

function dockerPsql(sql) {
  const user = process.env.FEE_SNAPSHOT_PG_ADMIN_USER;
  const pass = process.env.FEE_SNAPSHOT_PG_ADMIN_PASSWORD;
  const db = process.env.FEE_SNAPSHOT_PG_DATABASE;
  const container = process.env.PHASE_E_PG_CONTAINER ?? 'gcos-fee-rls-verify-pg16';
  if (!user || !pass || !db) throw new Error('FIXTURE_ADMIN_ENV_MISSING');
  return execFileSync(
    'docker',
    ['exec', '-e', `PGPASSWORD=${pass}`, container, 'psql', '-U', user, '-d', db, '-X', '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sql],
    { encoding: 'utf8' },
  ).trim();
}

/** 由页面 HTML 提取可见文本做断言（去掉标签、注释节点与实体），避免仅匹配到 <script> 内文案。 */
function visibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** 规范化原始 HTML：保留属性值（如 meta/link），去掉 React 注释节点与实体后用于金额断言。 */
function normalizedHtml(html) {
  return html
    .replace(/<!--\s*-->/g, '')
    .replace(/&nbsp;/g, '\u00a0')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'");
}

/** 去掉页面中明确否定"展示示例数据"的中性声明句，再扫描是否存在真正的示例/虚假内容（避免把否定句误判为违规）。 */
function stripNegativeNotices(text) {
  // 页面中所有"不展示…示例…"均为明确的否定式边界声明（不展示示例数据/示例商品/示例图片），不属于示例内容。
  return text.replace(/不(?:会)?(?:展示|显示|计算)[^。]{0,24}示例[^。]{0,16}/g, ' ');
}

/* =====================================================================
 * 链路 A + B：真实 API（真实 PG16 scratch 库 + gcos_app + RLS）
 * ===================================================================== */
async function runApi() {
  const logA = new Log('ev_chain_A.log', [
    '# CHAIN=A merchant real product lifecycle over real HTTP (register -> store -> publish -> fixtures -> product create -> edit USD/JPY/KWD -> active -> public read)',
  ]);
  const logB = new Log('ev_chain_B.log', [
    '# CHAIN=B negative & isolation checks (legacy DTO 400, unauth 401, unknown 404, cross-tenant 404, invalid transition, unlist visibility, unknown slug/product)',
  ]);
  const result = loadResult();
  result.chain_A = result.chain_A ?? { started_at: STAMP, run_id: RUN_ID };
  result.chain_B = result.chain_B ?? { started_at: STAMP, run_id: RUN_ID };

  const state = {
    run_id: RUN_ID,
    started_at: STAMP,
    tenant_a: {},
    tenant_b: {},
    fixture: {},
    product: {},
    public_store: {},
  };
  fs.writeFileSync(STATE_JSON, JSON.stringify(state, null, 2));

  const jarA = new Jar();
  const jarB = new Jar();
  const emailA = `phasee.a.${RUN_ID}@example.test`;
  const emailB = `phasee.b.${RUN_ID}@example.test`;
  const password = 'PhaseE!Str0ngPass2026';
  const slug = `phasee-store-${RUN_ID}`;
  const category = 'digital-goods';
  const productName = `PhaseE 真实链路数字商品 ${RUN_ID}`;

  /* ---------- A01 register merchant A ---------- */
  let r = await call(API, 'POST', `${PREFIX}/auth/register`, {
    body: { email: emailA, password, merchantName: `PhaseE 验收商户 ${RUN_ID}` },
    jar: jarA,
  });
  const regA = r.json?.data;
  const okA01 = r.status === 201 && r.json?.ok === true && typeof regA?.tenant_id === 'string' && jarA.header().length > 0;
  (okA01 ? logA.ok : logA.bad)(
    'A01',
    'POST /auth/register (merchant A) 201 + session cookie + tenant_id',
    `status=${r.status} tenant_id=${regA?.tenant_id} user_id=${regA?.user_id} role=${regA?.role} response_keys=${Object.keys(regA ?? {}).join(',')}`,
  );
  if (!okA01) {
    logA.finish('A');
    logB.finish('B');
    console.error(logA.lines.join('\n'));
    process.exit(1);
  }
  state.tenant_a = { tenant_id: regA.tenant_id, user_id: regA.user_id, email: emailA };
  fs.writeFileSync(STATE_JSON, JSON.stringify(state, null, 2));

  /* ---------- A02 GET /store before creation ---------- */
  r = await call(API, 'GET', `${PREFIX}/store`, { jar: jarA });
  (r.status === 200 && r.json?.ok === true && (r.json.data === null || typeof r.json.data === 'object')
    ? logA.ok
    : logA.bad)('A02', 'GET /store/ before creation returns 200 with null/empty data (no fabricated store)', `status=${r.status} data=${JSON.stringify(r.json?.data)?.slice(0, 200)}`);

  /* ---------- A03 create store ---------- */
  r = await call(API, 'POST', `${PREFIX}/store`, {
    body: { name: `PhaseE 验收店铺 ${RUN_ID}`, slug, description: 'Phase E isolated verification store (scratch DB only)' },
    jar: jarA,
  });
  const store = r.json?.data;
  const storeId = store?.id;
  const okA03 = r.status === 201 && r.json?.ok === true && typeof storeId === 'string' && store?.slug === slug;
  (okA03 ? logA.ok : logA.bad)('A03', 'POST /store (merchant A) 201 with owned store id', `${summarize(r)}`);
  if (!okA03) {
    logA.finish('A');
    logB.finish('B');
    process.exit(1);
  }
  state.tenant_a.store_id = storeId;
  state.tenant_a.slug = slug;

  /* ---------- A04 admin fixtures in isolated scratch DB ---------- */
  const fileId = ulidLike();
  const sha = randomBytes(32).toString('hex');
  const fixtureSqlFile = [
    `INSERT INTO public.file_object (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, sha256, status, scan_status) VALUES ('${fileId}', '${regA.tenant_id}', '${regA.user_id}', 'phasee-fixture/${RUN_ID}/digital.txt', 'digital_delivery', 'phasee-fixture.txt', 'text/plain', 16, '${sha}', 'available', 'clean');`,
    `INSERT INTO public.product_category_policy (category_code, status, policy_version, reason, updated_by) VALUES ('${category}', 'allowed', 'phasee-verify-v1', 'Phase E chain fixture: allowed category in isolated scratch DB ONLY (no production policy change)', '${regA.user_id}') ON CONFLICT (category_code) DO NOTHING;`,
  ];
  let fixtureOut = '';
  try {
    fixtureOut = fixtureSqlFile.map((sql) => dockerPsql(sql)).join(' | ');
    logA.ok('A04', 'admin fixtures injected into isolated scratch DB (file_object available/clean/digital_delivery + product_category_policy allowed)', `file_object_id=${fileId} category=${category} psql_out="${fixtureOut}"`);
  } catch (e) {
    logA.bad('A04', 'admin fixtures injected into isolated scratch DB', `error=${String(e.message).slice(0, 400)}`);
    logA.finish('A');
    logB.finish('B');
    process.exit(1);
  }
  state.fixture = {
    note: 'Injected by DB admin into the isolated PG16 scratch database ONLY (gcos_fee_snapshot_rls_verify_001). Production code and the publish gate were NOT bypassed or modified.',
    file_object_id: fileId,
    file_object: { status: 'available', scan_status: 'clean', purpose: 'digital_delivery', tenant_id: regA.tenant_id, owner_user_id: regA.user_id },
    product_category_policy: { category_code: category, status: 'allowed', policy_version: 'phasee-verify-v1' },
    sql: fixtureSqlFile,
  };
  result.fixtures = state.fixture;

  /* ---------- A05 create product draft USD 29900 ---------- */
  r = await call(API, 'POST', `${PREFIX}/products`, {
    body: {
      name: productName,
      description: 'Phase E 真实链路验收商品（隔离 scratch 库）',
      storeId,
      category,
      digitalFileId: fileId,
      amountMinor: 29900,
      pricingCurrency: 'USD',
      type: 'digital',
      status: 'draft',
    },
    jar: jarA,
  });
  const prod = r.json?.data;
  const productId = prod?.id;
  const okA05 =
    r.status === 201 &&
    r.json?.ok === true &&
    typeof productId === 'string' &&
    prod?.amount_minor === 29900 &&
    prod?.pricing_currency === 'USD' &&
    prod?.currency_exponent === 2 &&
    prod?.display_amount === '$299.00' &&
    prod?.amount_status === 'OK' &&
    prod?.status === 'draft';
  (okA05 ? logA.ok : logA.bad)(
    'A05',
    'POST /products (draft, USD 29900) 201 → currency_exponent=2 display_amount=$299.00 amount_status=OK',
    `${summarize(r)}`,
  );
  if (!productId) {
    logA.finish('A');
    logB.finish('B');
    process.exit(1);
  }
  state.product = { id: productId, name: productName, category };

  /* ---------- A06 GET product confirms persisted view ---------- */
  r = await call(API, 'GET', `${PREFIX}/products/${productId}`, { jar: jarA });
  const g = r.json?.data;
  (r.status === 200 && g?.display_amount === '$299.00' && g?.currency_exponent === 2 && g?.amount_status === 'OK'
    ? logA.ok
    : logA.bad)('A06', 'GET /products/:id → persisted USD view display_amount=$299.00', `status=${r.status} display_amount=${JSON.stringify(g?.display_amount)} exponent=${g?.currency_exponent} amount_status=${g?.amount_status}`);

  /* ---------- A07 PATCH → JPY 299 (0 decimals) ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}`, {
    body: { amountMinor: 299, pricingCurrency: 'JPY' },
    jar: jarA,
  });
  const jpy = r.json?.data;
  (r.status === 200 && jpy?.amount_minor === 299 && jpy?.pricing_currency === 'JPY' && jpy?.currency_exponent === 0 && jpy?.display_amount === '¥299' && jpy?.amount_status === 'OK'
    ? logA.ok
    : logA.bad)('A07', 'PATCH /products/:id {amountMinor:299, pricingCurrency:JPY} → display_amount=¥299 exponent=0', `status=${r.status} body=${r.text.slice(0, 240)}`);

  /* ---------- A08 PATCH → KWD 1234 (3 decimals) ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}`, {
    body: { amountMinor: 1234, pricingCurrency: 'KWD' },
    jar: jarA,
  });
  const kwd = r.json?.data;
  (r.status === 200 && kwd?.amount_minor === 1234 && kwd?.pricing_currency === 'KWD' && kwd?.currency_exponent === 3 && kwd?.display_amount === 'KWD\u00a01.234' && kwd?.amount_status === 'OK'
    ? logA.ok
    : logA.bad)('A08', 'PATCH /products/:id {amountMinor:1234, pricingCurrency:KWD} → display_amount="KWD\\u00a01.234" exponent=3', `status=${r.status} body=${r.text.slice(0, 260)}`);

  /* ---------- A09 re-read confirms KWD persisted ---------- */
  r = await call(API, 'GET', `${PREFIX}/products/${productId}`, { jar: jarA });
  const g2 = r.json?.data;
  (r.status === 200 && g2?.display_amount === 'KWD\u00a01.234' && g2?.currency_exponent === 3 && g2?.amount_minor === 1234
    ? logA.ok
    : logA.bad)('A09', 'GET /products/:id re-read → persisted KWD view (not USD/JPY residue)', `status=${r.status} display_amount=${JSON.stringify(g2?.display_amount)} amount_minor=${g2?.amount_minor} currency=${g2?.pricing_currency}`);

  /* ---------- A10 publish product (status active) through real gate ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}/status`, { body: { status: 'active' }, jar: jarA });
  const act = r.json?.data;
  (r.status === 200 && act?.status === 'active' && act?.display_amount === 'KWD\u00a01.234'
    ? logA.ok
    : logA.bad)('A10', 'PATCH /products/:id/status {status:active} 200 → real publish gate passed, status=active', `${summarize(r)}`);

  /* ---------- A11 publish store (requires an active digital product with scanned-clean file) ---------- */
  r = await call(API, 'POST', `${PREFIX}/store/${storeId}/publish`, { jar: jarA });
  const pub = r.json?.data;
  const okA11 = r.status === 201 && r.json?.ok === true && pub?.is_public === true && pub?.public_url === `/s/${slug}`;
  (okA11 ? logA.ok : logA.bad)('A11', 'POST /store/:id/publish 201 → is_public=true, public_url=/s/{slug}', `${summarize(r)}`);

  /* ---------- A12 public list by slug ---------- */
  r = await call(API, 'GET', `${PREFIX}/public/stores/${slug}/products`);
  const list = r.json?.data;
  const items = Array.isArray(list) ? list : Array.isArray(list?.items) ? list.items : [];
  const hit = items.find((it) => it?.id === productId);
  (r.status === 200 && hit && hit.display_amount === 'KWD\u00a01.234' && hit.amount_status === 'OK' && hit.currency_exponent === 3
    ? logA.ok
    : logA.bad)('A12', 'GET /public/stores/:slug/products (no session) → lists published product with display_amount KWD 1.234', `status=${r.status} count=${items.length} hit=${JSON.stringify(hit)}`);

  /* ---------- A13 public detail by slug+id ---------- */
  r = await call(API, 'GET', `${PREFIX}/public/stores/${slug}/products/${productId}`);
  const det = r.json?.data;
  (r.status === 200 && det?.id === productId && det?.display_amount === 'KWD\u00a01.234' && det?.amount_status === 'OK' && det?.currency_exponent === 3 && det?.amount_minor === 1234
    ? logA.ok
    : logA.bad)('A13', 'GET /public/stores/:slug/products/:id (no session) → same authoritative amount fields', `status=${r.status} body=${r.text.slice(0, 320)}`);

  state.public_store = { slug, listed_at_chain_A: true, display_amount: 'KWD\u00a01.234' };
  fs.writeFileSync(STATE_JSON, JSON.stringify(state, null, 2));
  const aExit = logA.finish('A');

  /* ======================= 链路 B ======================= */
  /* ---------- B01 legacy field priceAmount rejected by forbidNonWhitelisted ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}`, { body: { priceAmount: '1.00', currency: 'USD', summary: 'x' }, jar: jarA });
  (r.status === 400 && r.json?.ok !== true ? logB.ok : logB.bad)('B01', 'PATCH /products/:id with legacy fields {priceAmount,currency,summary} → 400 (forbidNonWhitelisted, DTO not loosened)', `${summarize(r)}`);

  /* ---------- B02 update with type/status rejected (not part of UpdateProductDto) ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}`, { body: { type: 'digital', status: 'draft' }, jar: jarA });
  (r.status === 400 ? logB.ok : logB.bad)('B02', 'PATCH /products/:id {type,status} → 400 (type/status not accepted by UpdateProductDto)', `${summarize(r)}`);

  /* ---------- B03 unauthenticated read → 401 ---------- */
  r = await call(API, 'GET', `${PREFIX}/products/${productId}`);
  (r.status === 401 ? logB.ok : logB.bad)('B03', 'GET /products/:id without session → 401', `${summarize(r)}`);

  /* ---------- B04 unknown product id (valid ULID shape, nonexistent) → 404 ---------- */
  const ghost = ulidLike();
  r = await call(API, 'GET', `${PREFIX}/products/${ghost}`, { jar: jarA });
  (r.status === 404 && errCode(r) === 'PRODUCT_NOT_FOUND' ? logB.ok : logB.bad)('B04', 'GET /products/:ghost → 404 PRODUCT_NOT_FOUND', `${summarize(r)}`);

  /* ---------- B05 register merchant B ---------- */
  r = await call(API, 'POST', `${PREFIX}/auth/register`, { body: { email: emailB, password, merchantName: `PhaseE 隔离校验商户 ${RUN_ID}` }, jar: jarB });
  const regB = r.json?.data;
  const okB05 = r.status === 201 && typeof regB?.tenant_id === 'string' && regB.tenant_id !== regA.tenant_id;
  (okB05 ? logB.ok : logB.bad)('B05', 'POST /auth/register (merchant B, distinct tenant) 201', `status=${r.status} tenant_b=${regB?.tenant_id} tenant_a=${regA.tenant_id}`);
  state.tenant_b = { tenant_id: regB?.tenant_id ?? null, user_id: regB?.user_id ?? null, email: emailB };

  /* ---------- B06 cross-tenant GET product → 404 (RLS + tenant predicate) ---------- */
  r = await call(API, 'GET', `${PREFIX}/products/${productId}`, { jar: jarB });
  (r.status === 404 && errCode(r) === 'PRODUCT_NOT_FOUND' ? logB.ok : logB.bad)('B06', 'cross-tenant: tenant B GET tenant A product → 404 PRODUCT_NOT_FOUND', `${summarize(r)}`);

  /* ---------- B07 cross-tenant PATCH product → 404 and value unchanged ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}`, { body: { name: 'HACKED-BY-TENANT-B' }, jar: jarB });
  const crossPatch = r.status;
  r = await call(API, 'GET', `${PREFIX}/products/${productId}`, { jar: jarA });
  (crossPatch === 404 && r.json?.data?.name === productName ? logB.ok : logB.bad)('B07', 'cross-tenant: tenant B PATCH tenant A product → 404 and tenant A value unchanged', `patch_status=${crossPatch} name_after=${JSON.stringify(r.json?.data?.name)}`);

  /* ---------- B08 cross-tenant PATCH status → 404 ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}/status`, { body: { status: 'draft' }, jar: jarB });
  (r.status === 404 ? logB.ok : logB.bad)('B08', 'cross-tenant: tenant B PATCH tenant A product status → 404', `${summarize(r)}`);

  /* ---------- B09 tenant B product list does not contain tenant A product ---------- */
  r = await call(API, 'GET', `${PREFIX}/products`, { jar: jarB });
  const bList = Array.isArray(r.json?.data) ? r.json.data : Array.isArray(r.json?.data?.items) ? r.json.data.items : [];
  (r.status === 200 && !bList.some((p) => p?.id === productId) ? logB.ok : logB.bad)('B09', 'tenant B GET /products → 200 and does NOT contain tenant A product', `status=${r.status} count=${bList.length}`);

  /* ---------- B10 invalid transition active → active → 400 PRODUCT_INVALID_STATE ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}/status`, { body: { status: 'active' }, jar: jarA });
  (r.status === 400 && errCode(r) === 'PRODUCT_INVALID_STATE' ? logB.ok : logB.bad)('B10', 'PATCH status active→active → 400 PRODUCT_INVALID_STATE', `${summarize(r)}`);

  /* ---------- B11 unlist (active → draft): public list & detail no longer expose it ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}/status`, { body: { status: 'draft' }, jar: jarA });
  const unlisted = r.status === 200 && r.json?.data?.status === 'draft';
  const rList = await call(API, 'GET', `${PREFIX}/public/stores/${slug}/products`);
  const itemsAfter = Array.isArray(rList.json?.data) ? rList.json.data : Array.isArray(rList.json?.data?.items) ? rList.json.data.items : [];
  const rDet = await call(API, 'GET', `${PREFIX}/public/stores/${slug}/products/${productId}`);
  (unlisted && !itemsAfter.some((it) => it?.id === productId) && rDet.status === 404
    ? logB.ok
    : logB.bad)('B11', 'unlist active→draft → public list excludes it and public detail → 404', `unlist_status=${r.status} public_list_count=${itemsAfter.length} public_detail_status=${rDet.status} code=${errCode(rDet)}`);

  /* ---------- B12 unknown slug → 404 ---------- */
  r = await call(API, 'GET', `${PREFIX}/public/stores/no-such-store-${RUN_ID}/products`);
  (r.status === 404 ? logB.ok : logB.bad)('B12', 'GET /public/stores/:unknownSlug/products → 404', `${summarize(r)}`);

  /* ---------- B13 unknown product id under valid slug → 404 ---------- */
  r = await call(API, 'GET', `${PREFIX}/public/stores/${slug}/products/${ghost}`);
  (r.status === 404 ? logB.ok : logB.bad)('B13', 'GET /public/stores/:slug/products/:ghost → 404', `${summarize(r)}`);

  /* ---------- B14 re-list draft → active for Web chains C/D ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}/status`, { body: { status: 'active' }, jar: jarA });
  (r.status === 200 && r.json?.data?.status === 'active' ? logB.ok : logB.bad)('B14', 're-list draft→active (gate re-checked) → 200 active, ready for Web chain C', `${summarize(r)}`);

  /* ---------- B15 amount validation still enforced (negative minor rejected) ---------- */
  r = await call(API, 'PATCH', `${PREFIX}/products/${productId}`, { body: { amountMinor: -1 } , jar: jarA });
  (r.status === 400 ? logB.ok : logB.bad)('B15', 'PATCH /products/:id {amountMinor:-1} → 400 (money validation intact)', `${summarize(r)}`);

  state.public_store.active_for_web = true;
  fs.writeFileSync(STATE_JSON, JSON.stringify(state, null, 2));
  const bExit = logB.finish('B');
  console.log(`CHAIN_A pass=${logA.pass} fail=${logA.fail} exit=${aExit}`);
  console.log(`CHAIN_B pass=${logB.pass} fail=${logB.fail} exit=${bExit}`);
  process.exit(aExit || bExit);
}

/* =====================================================================
 * 链路 C：真实 Web 渲染（next start，API 在线）
 * ===================================================================== */
async function fetchPage(url) {
  const res = await fetch(url, { headers: { accept: 'text/html' }, redirect: 'manual' });
  const html = await res.text();
  return { status: res.status, html, text: visibleText(html), norm: normalizedHtml(html) };
}

async function runWeb() {
  const state = JSON.parse(fs.readFileSync(STATE_JSON, 'utf8'));
  const { slug } = state.public_store;
  const { id, name } = state.product;
  const log = new Log('ev_chain_C.log', [
    '# CHAIN=C real Next.js production server rendering (next start) against live API: /s/{slug} and /s/{slug}/products/{id}',
  ]);

  const storeUrl = `${WEB}/s/${slug}`;
  const prodUrl = `${WEB}/s/${slug}/products/${id}`;

  let p = await fetchPage(storeUrl);
  const storeHasAmount = p.norm.includes('KWD\u00a01.234');
  const storeHasName = p.text.includes(name);
  log.info(`GET ${storeUrl} -> HTTP ${p.status} bytes=${p.html.length}`);
  (p.status === 200 && storeHasName && storeHasAmount ? log.ok : log.bad)(
    'C01',
    'GET /s/{slug} HTTP 200 · 展示服务端商品名与 display_amount "KWD 1.234"（真实渲染，非客户端占位）',
    `status=${p.status} name_found=${storeHasName} amount_found=${storeHasAmount}`,
  );
  const storeScan = stripNegativeNotices(p.text);
  const banned = ['Studio Koto', 'koto.gcos.shop', '持牌', '24 小时', '即时交付', '售后支持', '安全支付', '品牌视觉设计套件', '示例'];
  const htmlHardBanned = ['Studio Koto', 'gcos.shop', '持牌', '品牌视觉设计套件'].filter((w) => p.html.includes(w));
  const foundBanned = [...new Set([...banned.filter((w) => storeScan.includes(w)), ...htmlHardBanned])];
  (foundBanned.length === 0 ? log.ok : log.bad)('C02', 'GET /s/{slug} 去除否定式声明后不含示例商户/示例商品/未验证信任表述', `banned_found=${JSON.stringify(foundBanned)} negative_notices_present=${p.text.includes('不会展示任何示例商品替代真实数据')}`);
  (p.text.includes('不作任何时效或资质承诺') ? log.ok : log.bad)('C03', 'GET /s/{slug} 展示中性信任说明（不作时效/资质承诺）', `neutral_notice_found=${p.text.includes('不作任何时效或资质承诺')}`);
  (p.text.includes('本页只展示服务端返回的商品与金额') ? log.ok : log.bad)('C04', 'GET /s/{slug} 明示金额来源为服务端', `server_source_notice=${p.text.includes('本页只展示服务端返回的商品与金额')}`);

  p = await fetchPage(prodUrl);
  const prodHasAmount = p.norm.includes('KWD\u00a01.234');
  const prodHasName = p.text.includes(name);
  log.info(`GET ${prodUrl} -> HTTP ${p.status} bytes=${p.html.length}`);
  (p.status === 200 && prodHasName && prodHasAmount ? log.ok : log.bad)(
    'C05',
    'GET /s/{slug}/products/{id} HTTP 200 · 展示真实商品名与 display_amount "KWD 1.234"',
    `status=${p.status} name_found=${prodHasName} amount_found=${prodHasAmount}`,
  );
  const prodScan = stripNegativeNotices(p.text);
  const bannedProd = ['Studio Koto', 'ITEMS', '品牌视觉设计套件', '演示商品', '持牌', '24 小时', '即时交付', '示例'];
  const foundBannedProd = bannedProd.filter((w) => prodScan.includes(w));
  (foundBannedProd.length === 0 ? log.ok : log.bad)('C06', 'GET /s/{slug}/products/{id} 去除否定式声明后不含旧 mock 商品表/虚假商户/未验证承诺', `banned_found=${JSON.stringify(foundBannedProd)}`);
  (p.text.includes('本页不作任何时效、资质或退款承诺') ? log.ok : log.bad)('C07', 'GET /s/{slug}/products/{id} 中性边界说明存在', `neutral_notice_found=${p.text.includes('本页不作任何时效、资质或退款承诺')}`);
  (p.text.includes('当前未接入封面资源') ? log.ok : log.bad)('C08', 'GET /s/{slug}/products/{id} 不显示示例封面图片（如实说明）', `no_sample_image_notice=${p.text.includes('当前未接入封面资源')}`);

  /* 未知 slug 的 Web 错误态 */
  p = await fetchPage(`${WEB}/s/no-such-store-${state.run_id}`);
  log.info(`GET ${WEB}/s/no-such-store-${state.run_id} -> HTTP ${p.status} bytes=${p.html.length}`);
  (p.text.includes('店铺暂不可浏览') && p.text.includes('不会展示任何示例商品') && !p.text.includes('Studio Koto')
    ? log.ok
    : log.bad)('C09', 'Web /s/:unknownSlug → 明确错误态（含 request_id 提示），不回落示例商品', `status=${p.status} error_ui=${p.text.includes('店铺暂不可浏览')} no_sample_notice=${p.text.includes('不会展示任何示例商品')}`);

  /* 未知商品 id 的 Web 错误态（notFound 或错误 UI 都算，不得展示示例数据） */
  p = await fetchPage(`${WEB}/s/${slug}/products/${ulidLike()}`);
  log.info(`GET ${WEB}/s/${slug}/products/<ghost> -> HTTP ${p.status} bytes=${p.html.length}`);
  (p.status === 404 || p.text.includes('商品暂不可查看')
    ? log.ok
    : log.bad)('C10', 'Web 未知商品 id → 404 或真实错误态，不展示示例商品', `status=${p.status} error_ui=${p.text.includes('商品暂不可查看')} has_mock=${p.text.includes('Studio Koto') || p.text.includes('ITEMS')}`);

  const exit = log.finish('C');
  console.log(`CHAIN_C pass=${log.pass} fail=${log.fail} exit=${exit}`);
  process.exit(exit);
}

/* =====================================================================
 * 链路 D：API 停止后 Web 错误态（不回退示例数据）
 * ===================================================================== */
async function runDown() {
  const state = JSON.parse(fs.readFileSync(STATE_JSON, 'utf8'));
  const { slug } = state.public_store;
  const { id, name } = state.product;
  const log = new Log('ev_chain_D.log', [
    '# CHAIN=D Web rendered while API is DOWN: must surface real failure, never fall back to sample data or fabricated amounts',
  ]);

  let p = await fetchPage(`${WEB}/s/${slug}`);
  log.info(`GET ${WEB}/s/${slug} (API down) -> HTTP ${p.status} bytes=${p.html.length}`);
  (p.text.includes('店铺暂不可浏览') && p.text.includes('request_id') && !p.text.includes(name) && !p.text.includes('Studio Koto') && !p.norm.includes('KWD\u00a01.234') && !p.norm.includes('$299.00')
    ? log.ok
    : log.bad)('D01', 'API 停服后 /s/{slug} → 真实错误态（含 code/request_id），不显示真实商品，也不回退示例商品/示例金额', `status=${p.status} error_ui=${p.text.includes('店铺暂不可浏览')} real_product_shown=${p.text.includes(name)} sample_shown=${p.text.includes('Studio Koto')} amount_shown=${p.norm.includes('KWD\u00a01.234') || p.norm.includes('$299.00')}`);
  (p.text.includes('不会展示任何示例商品替代真实数据') ? log.ok : log.bad)('D02', 'API 停服后 /s/{slug} 明示不回落示例数据', `notice=${p.text.includes('不会展示任何示例商品替代真实数据')}`);

  p = await fetchPage(`${WEB}/s/${slug}/products/${id}`);
  log.info(`GET ${WEB}/s/${slug}/products/${id} (API down) -> HTTP ${p.status} bytes=${p.html.length}`);
  (p.text.includes('商品暂不可查看') && p.text.includes('request_id') && !p.text.includes(name) && !p.text.includes('Studio Koto') && !p.norm.includes('KWD\u00a01.234') && !p.norm.includes('$299.00')
    ? log.ok
    : log.bad)('D03', 'API 停服后 /s/{slug}/products/{id} → 真实错误态，不显示真实商品，也不回退示例商品/示例金额', `status=${p.status} error_ui=${p.text.includes('商品暂不可查看')} real_product_shown=${p.text.includes(name)} sample_shown=${p.text.includes('Studio Koto')} amount_shown=${p.norm.includes('KWD\u00a01.234') || p.norm.includes('$299.00')}`);
  (p.text.includes('不会展示任何示例商品') ? log.ok : log.bad)('D04', 'API 停服后 /s/{slug}/products/{id} 明示不回落示例数据', `notice=${p.text.includes('不会展示任何示例商品')}`);

  const exit = log.finish('D');
  console.log(`CHAIN_D pass=${log.pass} fail=${log.fail} exit=${exit}`);
  process.exit(exit);
}

if (MODE === 'api') await runApi();
else if (MODE === 'web') await runWeb();
else if (MODE === 'down') await runDown();
else {
  console.error('usage: node scripts/phaseE_chain_verify.mjs <api|web|down>');
  process.exit(2);
}
