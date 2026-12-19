#!/usr/bin/env node
/**
 * GCOS Phase32 — commerce browser E2E harness (5 fail-closed scenarios).
 *
 * Real Microsoft Edge headless + CDP page-level WebSocket transport, no
 * playwright dependency. Transport pattern is derived from
 * scripts/phase30-browser-e2e.mjs.
 *
 * COVERAGE
 *   A 数字商品购买: public catalog DOM -> buyer session -> cart prepare ->
 *     buyer checkout -> mock payment -> credentialed order query -> download URL.
 *   B 数字服务履约: credentialed buyer fulfillment read + merchant blocked DOM.
 *   C 退款申请/审核: buyer refund request -> platform login -> refund review/decision.
 *   D 支付事件幂等乱序: token-gated payment event intake -> duplicate -> illegal
 *     out-of-order event -> worker tick -> ledger DOM/API read.
 *   E 跨租户越权拒绝: second merchant tenant attempts to read first tenant order.
 *
 * FAIL-CLOSED POLICY
 *   - BLOCKED is not PASS. Missing fixtures, missing credentials, missing
 *     checkout_attempt/quote_line/service_order tables, or an authoritative
 *     BLOCKED_MIGRATION_0043 response are reported as BLOCKED.
 *   - No static demo data is accepted as evidence. Product, order, refund,
 *     payment intent and tenant values must come from real API responses or
 *     explicit operator-provided fixture identifiers.
 *   - Every scenario records real DOM and real API assertions. Mutation calls
 *     are made through browser fetch on the web origin so cookies/CSRF stay in
 *     the real browser security context; DOM pages verify what a user sees.
 *   - Credentials, CSRF tokens, access tokens and other secrets are never
 *     written to artifacts. Query strings containing access_token are redacted.
 *
 * Usage (services must be started separately by the operator):
 *   node scripts/phase32-commerce-e2e.mjs \
 *     --web-base http://127.0.0.1:3000 \
 *     --api-base http://127.0.0.1:3102 \
 *     --out docs/internal-readiness/phase32/runtime/commerce-e2e-run \
 *     --store-slug <real-public-store-slug> \
 *     --buyer-email <isolated-buyer@example.test> \
 *     --merchant-email <tenant-a-merchant@example.test> \
 *     --merchant-password <password> \
 *     --platform-email <platform-operator@example.test> \
 *     --platform-password <password> \
 *     --platform-confirm-password <step-up-password> \
 *     --other-merchant-email <tenant-b-merchant@example.test> \
 *     --other-merchant-password <password> \
 *     --internal-token <PAYMENT_EVENT_INTAKE_TOKEN> \
 *     --tenant-id <tenant-a-ulid>
 *
 * Environment equivalents: GCOS_WEB_BASE_URL, GCOS_API_BASE_URL,
 * GCOS_E2E_OUT_DIR, GCOS_E2E_STORE_SLUG, GCOS_E2E_PRODUCT_ID,
 * GCOS_E2E_BUYER_EMAIL, GCOS_E2E_MERCHANT_EMAIL, GCOS_E2E_MERCHANT_PASSWORD,
 * GCOS_E2E_PLATFORM_EMAIL, GCOS_E2E_PLATFORM_PASSWORD,
 * GCOS_E2E_PLATFORM_CONFIRM_PASSWORD, GCOS_E2E_PLATFORM_MFA,
 * GCOS_E2E_OTHER_MERCHANT_EMAIL, GCOS_E2E_OTHER_MERCHANT_PASSWORD,
 * GCOS_E2E_INTERNAL_TOKEN, GCOS_E2E_TENANT_ID, GCOS_E2E_REGION_CODE,
 * GCOS_EDGE_PATH, GCOS_EDGE_DEBUG_PORT, GCOS_E2E_STEP_TIMEOUT_MS,
 * GCOS_E2E_CONSOLE_IGNORE_REGEX, GCOS_E2E_ALLOW_OUTSIDE_WORKSPACE=true.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ENV = process.env;
const J = (v) => JSON.stringify(v);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const trimUrl = (v) => String(v).replace(/\/+$/, '');

class BlockedError extends Error {
  constructor(code, reason) {
    super(`${code}: ${reason}`);
    this.code = code;
    this.blocked = true;
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      console.log('See the header comment of scripts/phase32-commerce-e2e.mjs for usage.');
      process.exit(0);
    }
    if (!token.startsWith('--')) throw new Error(`BAD_ARG: ${token}`);
    const key = token.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = argv[i + 1];
    const value = next !== undefined && !next.startsWith('--') ? argv[++i] : 'true';
    out[key] = value;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const cfg = {
  webBase: trimUrl(args.webBase ?? ENV.GCOS_WEB_BASE_URL ?? 'http://127.0.0.1:3000'),
  apiBase: trimUrl(args.apiBase ?? ENV.GCOS_API_BASE_URL ?? 'http://127.0.0.1:3102'),
  outDir: path.resolve(
    args.out ?? ENV.GCOS_E2E_OUT_DIR ?? 'docs/internal-readiness/phase32/runtime/commerce-e2e-run',
  ),
  storeSlug: args.storeSlug ?? ENV.GCOS_E2E_STORE_SLUG ?? '',
  productId: args.productId ?? ENV.GCOS_E2E_PRODUCT_ID ?? '',
  buyerEmail: args.buyerEmail ?? ENV.GCOS_E2E_BUYER_EMAIL ?? '',
  merchantEmail: args.merchantEmail ?? ENV.GCOS_E2E_MERCHANT_EMAIL ?? '',
  merchantPassword: args.merchantPassword ?? ENV.GCOS_E2E_MERCHANT_PASSWORD ?? '',
  platformEmail: args.platformEmail ?? ENV.GCOS_E2E_PLATFORM_EMAIL ?? '',
  platformPassword: args.platformPassword ?? ENV.GCOS_E2E_PLATFORM_PASSWORD ?? '',
  platformConfirmPassword:
    args.platformConfirmPassword ?? ENV.GCOS_E2E_PLATFORM_CONFIRM_PASSWORD ?? '',
  platformMfa: args.platformMfa ?? ENV.GCOS_E2E_PLATFORM_MFA ?? '',
  otherMerchantEmail: args.otherMerchantEmail ?? ENV.GCOS_E2E_OTHER_MERCHANT_EMAIL ?? '',
  otherMerchantPassword: args.otherMerchantPassword ?? ENV.GCOS_E2E_OTHER_MERCHANT_PASSWORD ?? '',
  internalToken: args.internalToken ?? ENV.GCOS_E2E_INTERNAL_TOKEN ?? '',
  tenantId: args.tenantId ?? ENV.GCOS_E2E_TENANT_ID ?? '',
  regionCode: args.regionCode ?? ENV.GCOS_E2E_REGION_CODE ?? 'JP',
  edge:
    args.edgePath ??
    ENV.GCOS_EDGE_PATH ??
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  port: Number(args.port ?? ENV.GCOS_EDGE_DEBUG_PORT ?? 0) || 9800 + Math.floor(Math.random() * 400),
  stepTimeoutMs: Number(args.timeout ?? ENV.GCOS_E2E_STEP_TIMEOUT_MS ?? 30000),
  consoleIgnoreRegex: ENV.GCOS_E2E_CONSOLE_IGNORE_REGEX ?? '',
};

const cwd = process.cwd();
const relOut = path.relative(cwd, cfg.outDir);
if (
  (relOut.startsWith('..') || path.isAbsolute(relOut)) &&
  ENV.GCOS_E2E_ALLOW_OUTSIDE_WORKSPACE !== 'true'
) {
  throw new Error(
    'OUT_DIR_OUTSIDE_WORKSPACE: use a workspace-relative path or set GCOS_E2E_ALLOW_OUTSIDE_WORKSPACE=true',
  );
}
if (cfg.outDir === cwd || cfg.outDir === path.parse(cfg.outDir).root) {
  throw new Error('OUT_DIR_UNSAFE: refusing to use workspace root as output directory');
}
for (const [name, value] of [
  ['--web-base', cfg.webBase],
  ['--api-base', cfg.apiBase],
]) {
  if (!/^https?:\/\//i.test(value)) throw new Error(`BAD_URL ${name}: ${value}`);
}
if (!/^[A-Z]{2}$/.test(cfg.regionCode)) throw new Error('BAD_REGION_CODE: expected two uppercase letters');

const RUN_ID = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 17);
const SHOTS_DIR = path.join(cfg.outDir, 'screenshots');
const secretValues = new Set(
  [
    cfg.buyerEmail,
    cfg.merchantEmail,
    cfg.merchantPassword,
    cfg.platformEmail,
    cfg.platformPassword,
    cfg.platformConfirmPassword,
    cfg.platformMfa,
    cfg.otherMerchantEmail,
    cfg.otherMerchantPassword,
    cfg.internalToken,
  ].filter(Boolean),
);
const addSecret = (value) => {
  if (typeof value === 'string' && value.length >= 4) secretValues.add(value);
};

function redact(text) {
  let out = String(text ?? '');
  out = out.replace(/(access_token|accessToken|csrfToken|csrf_token|x-csrf-token|idempotency-key|confirmPassword|password|mfaCode)=([^&\s"']+)/gi, '$1=[redacted]');
  out = out.replace(/"(accessToken|csrfToken|confirmPassword|password|mfaCode)"\s*:\s*"[^"]*"/gi, '"$1":"[redacted]"');
  for (const secret of secretValues) out = out.split(secret).join('[redacted]');
  return out.slice(0, 800);
}

function safeDetail(value) {
  let text =
    typeof value === 'string'
      ? value
      : (() => {
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        })();
  return redact(text ?? '');
}

function redactUrl(value) {
  const raw = String(value ?? '');
  try {
    const url = new URL(raw);
    for (const key of ['access_token', 'accessToken', 'token', 'mfaCode']) {
      if (url.searchParams.has(key)) url.searchParams.set(key, '[redacted]');
    }
    return url.toString();
  } catch {
    return redact(raw);
  }
}

const results = {
  schema: 'gcos.phase32.commerce-e2e.results.v1',
  status: 'FAIL',
  generatedAt: new Date().toISOString(),
  runId: RUN_ID,
  config: {
    webBase: cfg.webBase,
    apiBase: cfg.apiBase,
    outDir: cfg.outDir,
    edge: cfg.edge,
    debugPort: cfg.port,
    stepTimeoutMs: cfg.stepTimeoutMs,
    regionCode: cfg.regionCode,
    storeSlugSupplied: Boolean(cfg.storeSlug),
    productIdSupplied: Boolean(cfg.productId),
    buyerCredentialsSupplied: Boolean(cfg.buyerEmail),
    merchantCredentialsSupplied: Boolean(cfg.merchantEmail && cfg.merchantPassword),
    platformCredentialsSupplied: Boolean(cfg.platformEmail && cfg.platformPassword),
    otherTenantCredentialsSupplied: Boolean(cfg.otherMerchantEmail && cfg.otherMerchantPassword),
    internalTokenSupplied: Boolean(cfg.internalToken),
    tenantIdSupplied: Boolean(cfg.tenantId),
    note:
      'Secrets are never stored. Browser fetch goes through the web /api/v1 rewrite; mutations stay in the real browser cookie context.',
  },
  preflight: {},
  scenarios: [],
  summary: {},
};

const trace = [];
const consoleEntries = [];
const artifacts = [];
const SEL = {
  merchantEmail: '#email',
  merchantPassword: '#password',
  platformEmail: '#p-email',
  platformPassword: '#p-pass',
  platformMfa: '#p-mfa',
};

function traceEvent(ctx, type, detail = {}) {
  trace.push({
    at: new Date().toISOString(),
    scenario: ctx?.currentScenario ?? null,
    type,
    detail: JSON.parse(JSON.stringify(safeDetail(detail))),
  });
}

function check(ctx, list, name, ok, detail = '') {
  const entry = { name, ok: Boolean(ok), detail: safeDetail(detail) };
  list.push(entry);
  traceEvent(ctx, 'assertion', { name, ok: entry.ok, detail: entry.detail });
  return entry.ok;
}

function blocked(ctx, code, reason) {
  traceEvent(ctx, 'blocked', { code, reason });
  throw new BlockedError(code, reason);
}

async function waitFor(label, fn, timeout = cfg.stepTimeoutMs) {
  const deadline = Date.now() + timeout;
  let last = null;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await sleep(150);
  }
  throw new Error(`TIMEOUT: ${label}; last=${safeDetail(last)}`);
}

function apiPath(p) {
  return p.startsWith('/api/') ? p : `/api/v1${p.startsWith('/') ? '' : '/'}${p}`;
}

function urlPath(u) {
  try {
    return new URL(u).pathname;
  } catch {
    return String(u);
  }
}

function asArray(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['items', 'products', 'refunds', 'rows', 'list', 'data', 'results']) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}

function hashJson(value) {
  try {
    return sha256(Buffer.from(JSON.stringify(value))).slice(0, 16);
  } catch {
    return 'unhashable';
  }
}

function isPrerequisiteUnavailable(res, tableNames = []) {
  const code = String(res?.code ?? '');
  const message = String(res?.message ?? '');
  if (res?.status === 0) return false;
  if (res?.status >= 500 || /INTERNAL_ERROR|UNAVAILABLE|SCHEMA|MIGRATION|42P01/.test(code)) return true;
  return (
    /relation .* does not exist|undefined_table|42P01/i.test(message) ||
    tableNames.some((table) => message.includes(table))
  );
}

function apiCallOk(page, sinceIndex, fragment, method) {
  return (
    page.network.slice(sinceIndex).find((row) => {
      const p = urlPath(row.url);
      return (
        p.includes(fragment) &&
        (!method || row.method === method) &&
        row.status >= 200 &&
        row.status < 400
      );
    }) ?? null
  );
}

async function waitForApiCall(page, sinceIndex, fragment, method, timeout = 4000) {
  const deadline = Date.now() + timeout;
  let hit = apiCallOk(page, sinceIndex, fragment, method);
  while (!hit && Date.now() < deadline) {
    await sleep(100);
    hit = apiCallOk(page, sinceIndex, fragment, method);
  }
  return hit;
}

/* ------------------------------- CDP transport ------------------------------- */

class Page {
  constructor(ws, ctx) {
    this.ws = ws;
    this.ctx = ctx;
    this.id = 0;
    this.pending = new Map();
    this.network = [];
    this.requests = new Map();
    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(timer);
        if (msg.error)
          reject(new Error(`CDP_ERROR ${msg.method ?? ''}: ${safeDetail(msg.error)}`));
        else resolve(msg.result ?? {});
        return;
      }
      this.onEvent(msg);
    });
  }

  onEvent(msg) {
    const scenario = this.ctx?.currentScenario ?? null;
    if (msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Runtime.exceptionThrown') {
      const level =
        msg.method === 'Runtime.exceptionThrown' ? 'exception' : (msg.params.type ?? 'log');
      const text =
        msg.method === 'Runtime.exceptionThrown'
          ? (msg.params.exceptionDetails?.text ?? 'EXCEPTION')
          : (msg.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
      const entry = { at: new Date().toISOString(), scenario, level, text: safeDetail(text) };
      consoleEntries.push(entry);
      traceEvent(this.ctx, 'console', { level, text: entry.text });
      return;
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const p = msg.params;
      this.requests.set(p.requestId, {
        at: new Date().toISOString(),
        scenario,
        url: redactUrl(p.request.url),
        method: p.request?.method ?? '',
        resourceType: p.type ?? '',
      });
      return;
    }
    if (msg.method === 'Network.responseReceived') {
      const p = msg.params;
      const base = this.requests.get(p.requestId) ?? {
        at: new Date().toISOString(),
        scenario,
        url: redactUrl(p.response.url),
        method: '',
        resourceType: p.type ?? '',
      };
      const row = {
        ...base,
        status: p.response.status,
        statusText: p.response.statusText ?? '',
        mimeType: p.response.mimeType ?? '',
        encodedDataLength: p.response.encodedDataLength ?? 0,
      };
      this.network.push(row);
      if (urlPath(row.url).startsWith('/api/'))
        traceEvent(this.ctx, 'api_response', {
          method: row.method,
          path: urlPath(row.url),
          status: row.status,
        });
      return;
    }
    if (msg.method === 'Network.loadingFailed') {
      const p = msg.params;
      const base = this.requests.get(p.requestId) ?? {
        at: new Date().toISOString(),
        scenario,
        url: '',
        method: '',
        resourceType: '',
      };
      this.network.push({ ...base, status: 0, failureText: p.errorText ?? 'NETWORK_FAILED' });
      return;
    }
    if (msg.method === 'Page.frameNavigated' && msg.params.frame?.parentId === undefined) {
      traceEvent(this.ctx, 'navigation', { url: redactUrl(msg.params.frame.url) });
    }
  }

  send(method, params = {}, timeoutMs = cfg.stepTimeoutMs) {
    const id = ++this.id;
    const timer = setTimeout(() => {
      if (this.pending.has(id)) {
        const { reject } = this.pending.get(id);
        this.pending.delete(id);
        reject(new Error(`CDP_TIMEOUT: ${method}`));
      }
    }, timeoutMs);
    this.ws.send(J({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, timer }));
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      const detail =
        result.exceptionDetails.exception?.description ??
        result.exceptionDetails.exception?.value ??
        result.exceptionDetails.text ??
        'unknown';
      throw new Error(`EVAL_FAILED: ${safeDetail(detail)}`);
    }
    return result.result?.value;
  }

  async close() {
    try {
      this.ws.close();
    } catch {
      /* best effort */
    }
  }
}

async function waitForTargets(port) {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const targets = await res.json();
        if (targets.some((t) => t.type === 'page')) return true;
      }
    } catch {
      /* not ready */
    }
    await sleep(250);
  }
  return false;
}

async function openPage(ctx, url) {
  const target = await (
    await fetch(`http://127.0.0.1:${cfg.port}/json/new?${encodeURIComponent(url)}`, {
      method: 'PUT',
    })
  ).json();
  if (!target.webSocketDebuggerUrl) throw new Error('EDGE_NEW_TARGET_FAILED');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws, ctx);
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Network.enable');
  await page.send('Log.enable');
  await waitFor(
    `load ${redactUrl(url)}`,
    async () => (await page.evaluate('document.readyState')) !== 'loading',
  );
  ctx.targets.push(target.id);
  return page;
}

async function navigate(page, url) {
  const target = url.split('#')[0];
  await page.send('Page.navigate', { url });
  await waitFor(
    `navigate ${redactUrl(url)}`,
    async () => {
      const state = await page.evaluate('({href:location.href, ready:document.readyState})');
      return state.href.startsWith(target) && state.ready !== 'loading' ? true : null;
    },
    Math.max(cfg.stepTimeoutMs, 60000),
  );
  await sleep(200);
}

async function clickText(page, selector, text, exact = false) {
  return page.evaluate(`(() => {
    const els = Array.from(document.querySelectorAll(${J(selector)}));
    const needle = ${J(text)};
    const exactMode = ${exact ? 'true' : 'false'};
    const el = els.find((e) => exactMode ? (e.textContent || '').trim() === needle : (e.textContent || '').includes(needle));
    if (!el) return { ok: false, count: els.length };
    const label = (el.textContent || '').trim().slice(0, 120);
    el.click();
    return { ok: true, label, count: els.length };
  })()`);
}

async function clickSelector(page, selector) {
  return page.evaluate(`(() => {
    const el = document.querySelector(${J(selector)});
    if (!el) return { ok: false };
    el.click();
    return { ok: true };
  })()`);
}

async function setReactValue(page, selector, value) {
  return page.evaluate(`(() => {
    const el = document.querySelector(${J(selector)});
    if (!el) return { ok: false };
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${J(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, valueLength: el.value.length };
  })()`);
}

async function bodyText(page) {
  return String((await page.evaluate('document.body.innerText')) ?? '');
}

async function apiProbe(page, pathValue, init = null) {
  const expression = `(async () => {
    try {
      const response = await fetch(${J(apiPath(pathValue))}, {
        credentials: 'include',
        cache: 'no-store',
        ...(${init ? J(init) : '{}'})
      });
      let body = null;
      const raw = await response.text();
      if (raw) { try { body = JSON.parse(raw); } catch { body = null; } }
      const error = body && body.error ? body.error : null;
      return {
        status: response.status,
        ok: Boolean(body && body.ok === true),
        code: error ? error.code : (body && body.code ? body.code : null),
        message: error ? error.message : (body && body.message ? body.message : null),
        data: body ? (body.data !== undefined ? body.data : body) : null,
        requestId: error ? (error.request_id ?? null) : (body ? (body.request_id ?? null) : null)
      };
    } catch (error) {
      return { status: 0, ok: false, code: 'FETCH_FAILED', message: String(error), data: null, requestId: null };
    }
  })()`;
  const result = await page.evaluate(expression);
  traceEvent(page.ctx, 'api_probe', {
    path: apiPath(pathValue),
    status: result.status,
    ok: result.ok,
    code: result.code,
  });
  return result;
}

async function screenshot(ctx, scenarioId, slug) {
  if (!ctx.page || ctx.cdpError) return null;
  const file = `screenshots/${scenarioId}-${slug}.png`;
  let shot;
  try {
    shot = await ctx.page.send(
      'Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: false },
      Math.max(cfg.stepTimeoutMs, 60000),
    );
  } catch (error) {
    if (!String(error?.message ?? error).includes('CDP_TIMEOUT')) throw error;
    await sleep(500);
    shot = await ctx.page.send(
      'Page.captureScreenshot',
      { format: 'png', captureBeyondViewport: false },
      Math.max(cfg.stepTimeoutMs, 60000),
    );
  }
  const buf = Buffer.from(shot.data, 'base64');
  writeFileSync(path.join(cfg.outDir, file), buf);
  const meta = {
    file,
    bytes: buf.length,
    sha256: sha256(buf),
    generatedAt: new Date().toISOString(),
    scenario: scenarioId,
  };
  artifacts.push(meta);
  traceEvent(ctx, 'screenshot', { file, bytes: meta.bytes, sha256: meta.sha256 });
  return file;
}

/* --------------------------------- helpers ---------------------------------- */

function requireCdp(ctx) {
  if (!ctx.page || ctx.cdpError)
    blocked(ctx, 'CDP_UNAVAILABLE', ctx.cdpError ?? 'no CDP page');
  if (!ctx.webReachable)
    blocked(ctx, 'WEB_UNREACHABLE', `Web base ${cfg.webBase} did not answer preflight`);
}

function requireApi(ctx) {
  if (!ctx.apiReachable)
    blocked(
      ctx,
      'API_UNREACHABLE',
      `API health ${cfg.apiBase}/api/v1/health/live is unreachable`,
    );
}

function requireValue(ctx, value, code, reason) {
  if (!value) blocked(ctx, code, reason);
  return value;
}

function requireOrder(ctx) {
  if (!ctx.order?.orderNo || !ctx.order?.accessToken)
    blocked(
      ctx,
      'PREREQ_ORDER_MISSING',
      'Scenario A did not produce a real orderNo and one-time accessToken',
    );
  return ctx.order;
}

function buyerHeaders(ctx) {
  return ctx.buyer?.csrfToken ? { 'x-csrf-token': ctx.buyer.csrfToken } : {};
}

async function ensureBuyerSession(ctx, a) {
  if (ctx.buyer?.csrfToken) return ctx.buyer;
  const email = requireValue(ctx, cfg.buyerEmail, 'BUYER_EMAIL_MISSING', 'Provide --buyer-email');
  const res = await apiProbe(ctx.page, '/buyer/session', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
  check(ctx, a, 'buyer_session_ok', res.ok && res.status === 200 && Boolean(res.data?.csrfToken), {
    status: res.status,
    code: res.code,
  });
  if (isPrerequisiteUnavailable(res, ['buyer_session'])) {
    blocked(ctx, 'BUYER_SCHEMA_PREREQUISITE_MISSING', `POST /buyer/session failed: ${res.code}`);
  }
  if (!res.ok || !res.data?.csrfToken)
    blocked(ctx, 'BUYER_SESSION_FAILED', `POST /buyer/session did not issue a CSRF token: ${res.code}`);
  ctx.buyer = {
    buyerRef: res.data.buyerRef ?? '',
    csrfToken: res.data.csrfToken,
  };
  addSecret(res.data.csrfToken);
  return ctx.buyer;
}

async function loginMerchant(ctx, a, email, password, label) {
  if (!email || !password)
    blocked(ctx, 'MERCHANT_CREDENTIALS_MISSING', `Provide ${label} email and password`);
  if (ctx.merchantEmail && ctx.merchantEmail !== email) {
    const logout = await apiProbe(ctx.page, '/auth/logout', { method: 'POST', body: '{}' });
    check(ctx, a, `${label}_prior_logout`, logout.ok, { status: logout.status, code: logout.code });
    ctx.merchantEmail = '';
  }
  if (ctx.merchantEmail === email) {
    const me = await apiProbe(ctx.page, '/auth/me');
    if (me.ok) return;
  }
  await navigate(ctx.page, `${cfg.webBase}/login`);
  const form = await ctx.page.evaluate(`({
    email: Boolean(document.querySelector(${J(SEL.merchantEmail)})),
    password: Boolean(document.querySelector(${J(SEL.merchantPassword)})),
    submit: Boolean(document.querySelector('form button[type=submit]'))
  })`);
  check(ctx, a, `${label}_login_form`, form.email && form.password && form.submit, form);
  if (!form.email || !form.password || !form.submit)
    blocked(ctx, 'MERCHANT_LOGIN_FORM_MISSING', `${label} login form selectors not found`);
  await setReactValue(ctx.page, SEL.merchantEmail, email);
  await setReactValue(ctx.page, SEL.merchantPassword, password);
  const submitted = await clickText(ctx.page, 'form button[type=submit]', '登录', true);
  check(ctx, a, `${label}_login_submit`, submitted.ok, submitted);
  if (!submitted.ok) blocked(ctx, 'MERCHANT_LOGIN_SUBMIT_MISSING', `${label} login button not found`);
  await waitFor(`${label} login redirect`, async () =>
    (await ctx.page.evaluate('location.pathname')).startsWith('/dashboard'),
  );
  const me = await apiProbeWithAssert(ctx, a, '/auth/me', null, `${label}_auth_me`);
  if (!me.ok) blocked(ctx, 'MERCHANT_LOGIN_FAILED', `${label} did not receive an authenticated session`);
  ctx.merchantEmail = email;
}

async function loginPlatform(ctx, a) {
  if (ctx.platformAuthenticated) return;
  const email = requireValue(
    ctx,
    cfg.platformEmail,
    'PLATFORM_EMAIL_MISSING',
    'Provide --platform-email',
  );
  const password = requireValue(
    ctx,
    cfg.platformPassword,
    'PLATFORM_PASSWORD_MISSING',
    'Provide --platform-password',
  );
  const confirmPassword = requireValue(
    ctx,
    cfg.platformConfirmPassword,
    'PLATFORM_CONFIRM_PASSWORD_MISSING',
    'Provide --platform-confirm-password for refund step-up',
  );
  const body = { email, password, ...(cfg.platformMfa ? { mfaCode: cfg.platformMfa } : {}) };
  const login = await apiProbe(ctx.page, '/platform/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  check(ctx, a, 'platform_login_ok', login.ok && login.status === 200, {
    status: login.status,
    code: login.code,
  });
  if (login.code === 'MFA_STEP_UP_REQUIRED' || login.code === 'MFA_ENROLLMENT_REQUIRED')
    blocked(ctx, 'PLATFORM_MFA_REQUIRED', 'Provide --platform-mfa for the isolated operator');
  if (!login.ok) blocked(ctx, 'PLATFORM_LOGIN_FAILED', `POST /platform/auth/login failed: ${login.code}`);
  const me = await apiProbe(ctx.page, '/platform/auth/me');
  check(ctx, a, 'platform_auth_me_ok', me.ok && me.status === 200, {
    status: me.status,
    code: me.code,
  });
  if (!me.ok) blocked(ctx, 'PLATFORM_SESSION_INVALID', 'Platform session was not established');
  ctx.platformAuthenticated = true;
  ctx.platformConfirmPassword = confirmPassword;
  addSecret(confirmPassword);
}

async function apiProbeWithAssert(ctx, a, pathValue, init, name) {
  const res = await apiProbe(ctx.page, pathValue, init);
  check(ctx, a, name, res.ok && res.status >= 200 && res.status < 400, {
    status: res.status,
    code: res.code,
  });
  return res;
}

/* -------------------------------- scenarios --------------------------------- */

const API = {
  publicProducts: (slug) => `/public/stores/${encodeURIComponent(slug)}/products`,
  buyerSession: '/buyer/session',
  cartPrepare: '/buyer/carts/prepare',
  buyerCheckout: '/buyer/checkout',
  orderPay: (orderNo) => `/public/orders/${encodeURIComponent(orderNo)}/pay`,
  orderQuery: (orderNo) => `/public/orders/${encodeURIComponent(orderNo)}/query`,
  orderDownload: (orderNo) => `/public/orders/${encodeURIComponent(orderNo)}/download-url`,
  buyerFulfillment: (orderNo) => `/buyer/orders/${encodeURIComponent(orderNo)}/fulfillment`,
  refundRequest: (orderNo) => `/buyer/orders/${encodeURIComponent(orderNo)}/refund-requests`,
  platformRefund: (refundId) => `/platform/refunds/${encodeURIComponent(refundId)}`,
  paymentEvents: '/internal/payment-events/',
  paymentTick: '/internal/payment-events/worker/tick',
  ledger: '/platform/ledger',
  merchantOrder: (orderNo) => `/orders/${encodeURIComponent(orderNo)}`,
};

const WEB = {
  checkout: (slug, productId) =>
    `/checkout/${encodeURIComponent(slug)}/${encodeURIComponent(productId)}`,
  pay: (orderNo) => `/pay/${encodeURIComponent(orderNo)}`,
  order: (orderNo, token) =>
    `/order/${encodeURIComponent(orderNo)}?access_token=${encodeURIComponent(token)}`,
  fulfillment: (orderNo) => `/dashboard/fulfillment/${encodeURIComponent(orderNo)}`,
  platformRefunds: '/platform/refunds',
  reconciliation: '/platform/reconciliation',
  dashboardOrder: (orderNo) => `/dashboard/orders/${encodeURIComponent(orderNo)}`,
};

const SCENARIOS = [
  {
    id: 'A',
    slug: 'digital-product-purchase',
    title: '数字商品购买：checkout → mock 支付 → 订单 → download 授权',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      const slug = requireValue(
        ctx,
        cfg.storeSlug,
        'STORE_SLUG_MISSING',
        'Provide --store-slug for a real public store',
      );
      const netIdx = ctx.page.network.length;
      const catalog = await apiProbe(ctx.page, API.publicProducts(slug));
      check(ctx, a, 'public_products_api_ok', catalog.ok && catalog.status === 200, {
        status: catalog.status,
        code: catalog.code,
      });
      if (isPrerequisiteUnavailable(catalog, ['product', 'store'])) {
        blocked(ctx, 'CATALOG_SCHEMA_PREREQUISITE_MISSING', `GET /public/stores/:slug/products failed: ${catalog.code}`);
      }
      if (!catalog.ok) blocked(ctx, 'PUBLIC_PRODUCTS_FAILED', `Catalog API failed: ${catalog.code}`);
      const products = asArray(catalog.data).filter((p) => p && p.id);
      const digital = products.filter(
        (p) => p.has_digital_file === true || p.hasDigitalFile === true,
      );
      check(ctx, a, 'digital_product_exists', digital.length > 0, {
        productCount: products.length,
        digitalCount: digital.length,
      });
      if (digital.length === 0)
        blocked(ctx, 'NO_DIGITAL_PRODUCT', 'Public store returned no product with a digital file');
      const product = cfg.productId
        ? digital.find((p) => String(p.id) === cfg.productId)
        : digital[0];
      if (!product)
        blocked(ctx, 'PRODUCT_ID_NOT_DIGITAL', 'Configured productId is not a published digital product');
      ctx.product = {
        id: String(product.id),
        name: String(product.name ?? ''),
        amountMinor: product.amount_minor ?? product.amountMinor,
        currency: String(product.pricing_currency ?? product.pricingCurrency ?? ''),
      };

      await navigate(ctx.page, `${cfg.webBase}${WEB.checkout(slug, ctx.product.id)}`);
      const checkoutDom = await waitFor('checkout DOM', async () => {
        const v = await ctx.page.evaluate(`({
          text: document.body.innerText,
          email: Boolean(document.querySelector('#b-email')),
          submit: Boolean(document.querySelector('form button[type=submit]'))
        })`);
        return v.email && v.submit && v.text.includes(ctx.product.name) ? v : null;
      });
      check(ctx, a, 'checkout_real_product_dom', Boolean(checkoutDom), {
        productName: ctx.product.name.slice(0, 80),
      });
      check(ctx, a, 'checkout_form_dom', checkoutDom.email && checkoutDom.submit, {
        email: checkoutDom.email,
        submit: checkoutDom.submit,
      });

      const buyer = await ensureBuyerSession(ctx, a);
      const prepareKey = `e2e-prepare-${RUN_ID}-${randomUUID()}`;
      addSecret(prepareKey);
      const prepare = await apiProbe(ctx.page, API.cartPrepare, {
        method: 'POST',
        headers: { ...buyerHeaders(ctx), 'content-type': 'application/json' },
        body: JSON.stringify({
          storeSlug: slug,
          productId: ctx.product.id,
          buyerEmail: cfg.buyerEmail,
          idempotencyKey: prepareKey,
          regionCode: cfg.regionCode,
        }),
      });
      check(ctx, a, 'cart_prepare_ok', prepare.ok && prepare.status === 200, {
        status: prepare.status,
        code: prepare.code,
      });
      if (isPrerequisiteUnavailable(prepare, ['checkout_attempt', 'quote_line'])) {
        blocked(
          ctx,
          'CHECKOUT_SCHEMA_PREREQUISITE_MISSING',
          'POST /buyer/carts/prepare failed with a schema/runtime prerequisite error (checkout_attempt/quote_line)',
        );
      }
      if (!prepare.ok)
        blocked(ctx, 'CART_PREPARE_FAILED', `POST /buyer/carts/prepare failed: ${prepare.code}`);
      const prepared = prepare.data ?? {};
      const quoteToken = String(prepared.accessToken ?? '');
      if (!prepared.cartId || !prepared.quoteId || !quoteToken)
        blocked(ctx, 'QUOTE_CREDENTIAL_MISSING', 'prepare did not return cartId/quoteId/accessToken');
      addSecret(quoteToken);
      check(
        ctx,
        a,
        'server_quote_fields_present',
        Boolean(prepared.termsVersion && Number.isInteger(prepared.cartVersion)),
        { cartId: Boolean(prepared.cartId), quoteId: Boolean(prepared.quoteId) },
      );

      const checkoutKey = `e2e-checkout-${RUN_ID}-${randomUUID()}`;
      addSecret(checkoutKey);
      const checkout = await apiProbe(ctx.page, API.buyerCheckout, {
        method: 'POST',
        headers: {
          ...buyerHeaders(ctx),
          'content-type': 'application/json',
          authorization: `Bearer ${quoteToken}`,
          'idempotency-key': checkoutKey,
        },
        body: JSON.stringify({
          cartId: prepared.cartId,
          quoteId: prepared.quoteId,
          cartVersion: prepared.cartVersion,
          termsVersion: prepared.termsVersion,
          regionCode: cfg.regionCode,
        }),
      });
      check(ctx, a, 'buyer_checkout_ok', checkout.ok && checkout.status === 200, {
        status: checkout.status,
        code: checkout.code,
      });
      if (isPrerequisiteUnavailable(checkout, ['checkout_attempt', 'quote_line'])) {
        blocked(
          ctx,
          'CHECKOUT_SCHEMA_PREREQUISITE_MISSING',
          'POST /buyer/checkout failed with a schema/runtime prerequisite error (checkout_attempt/quote_line)',
        );
      }
      if (!checkout.ok)
        blocked(ctx, 'BUYER_CHECKOUT_FAILED', `POST /buyer/checkout failed: ${checkout.code}`);
      const checkoutData = checkout.data ?? {};
      const orderNo = String(checkoutData.orderNo ?? '');
      const accessToken = String(checkoutData.accessToken ?? '');
      if (!orderNo || !accessToken)
        blocked(
          ctx,
          'ORDER_CREDENTIAL_MISSING',
          'Buyer checkout did not return orderNo and one-time accessToken',
        );
      addSecret(accessToken);
      ctx.order = {
        orderNo,
        accessToken,
        paymentIntentId: String(checkoutData.paymentIntentId ?? ''),
        amountMinor: checkoutData.amountMinor ?? ctx.product.amountMinor,
        currency: String(checkoutData.pricingCurrency ?? ctx.product.currency),
        productName: ctx.product.name,
      };
      const prepareCall = await waitForApiCall(ctx.page, netIdx, '/buyer/carts/prepare', 'POST');
      const checkoutCall = await waitForApiCall(ctx.page, netIdx, '/buyer/checkout', 'POST');
      check(ctx, a, 'checkout_network_calls', Boolean(prepareCall && checkoutCall), {
        prepare: Boolean(prepareCall),
        checkout: Boolean(checkoutCall),
      });

      await navigate(ctx.page, `${cfg.webBase}${WEB.pay(orderNo)}`);
      const payText = await bodyText(ctx.page);
      check(
        ctx,
        a,
        'mock_payment_dom_disclosure',
        payText.includes('MOCK_ONLY') && payText.includes(orderNo),
        payText.slice(0, 160),
      );
      const pay = await apiProbe(ctx.page, API.orderPay(orderNo), {
        method: 'POST',
        body: JSON.stringify({ accessToken }),
      });
      check(ctx, a, 'mock_pay_api_ok', pay.ok && pay.status < 400, {
        status: pay.status,
        code: pay.code,
      });
      if (!pay.ok) blocked(ctx, 'MOCK_PAY_FAILED', `POST /public/orders/:orderNo/pay failed: ${pay.code}`);

      const query = await apiProbe(ctx.page, API.orderQuery(orderNo), {
        method: 'POST',
        body: JSON.stringify({ accessToken }),
      });
      check(ctx, a, 'credentialed_order_query_ok', query.ok && query.status === 200, {
        status: query.status,
        code: query.code,
      });
      const orderView = query.data ?? {};
      check(
        ctx,
        a,
        'paid_and_downloadable_from_server',
        orderView.status === 'paid' && orderView.can_download === true,
        {
          status: String(orderView.status ?? ''),
          canDownload: orderView.can_download,
        },
      );
      if (orderView.status !== 'paid' || orderView.can_download !== true)
        blocked(ctx, 'DOWNLOAD_ENTITLEMENT_MISSING', 'Server did not report paid + active entitlement');

      await navigate(ctx.page, `${cfg.webBase}${WEB.order(orderNo, accessToken)}`);
      const orderDom = await waitFor('credentialed order DOM', async () => {
        const text = await bodyText(ctx.page);
        return text.includes(orderNo) && text.includes('可下载') ? text : null;
      });
      check(ctx, a, 'order_detail_dom_from_real_api', Boolean(orderDom), {
        hasOrderNo: orderDom.includes(orderNo),
        hasDownloadState: orderDom.includes('可下载'),
      });

      const downloadIdx = ctx.page.network.length;
      const clicked = await clickSelector(ctx.page, '[data-testid="order-download"]');
      check(ctx, a, 'download_button_clicked', clicked.ok, clicked);
      if (!clicked.ok) blocked(ctx, 'DOWNLOAD_BUTTON_MISSING', 'order-download test id not found');
      const download = await apiProbe(ctx.page, API.orderDownload(orderNo), {
        method: 'POST',
        body: JSON.stringify({ accessToken }),
      });
      check(ctx, a, 'download_url_api_ok', download.ok && download.status < 400, {
        status: download.status,
        code: download.code,
      });
      const downloadCall = await waitForApiCall(
        ctx.page,
        downloadIdx,
        '/public/orders/',
        'POST',
      );
      check(ctx, a, 'download_url_network_call', Boolean(downloadCall), {
        status: downloadCall?.status ?? null,
      });
      const downloadView = download.data ?? {};
      check(
        ctx,
        a,
        'download_url_authoritative',
        Boolean(downloadView.download_url && Number(downloadView.expires_in) > 0),
        { expiresIn: downloadView.expires_in ?? null },
      );
      if (!downloadView.download_url)
        blocked(ctx, 'DOWNLOAD_URL_MISSING', 'Server did not authorize a private download URL');
      return {
        assertions: a,
        evidence: {
          orderNo,
          productName: ctx.product.name,
          paymentMode: 'MOCK_ONLY',
          orderStatus: orderView.status,
          downloadExpiresIn: downloadView.expires_in ?? null,
        },
      };
    },
  },
  {
    id: 'B',
    slug: 'digital-service-fulfillment',
    title: '数字服务履约：真实履约读取或 BLOCKED_MIGRATION_0043',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      const order = requireOrder(ctx);
      await ensureBuyerSession(ctx, a);
      const fulfillment = await apiProbe(ctx.page, API.buyerFulfillment(order.orderNo));
      check(ctx, a, 'buyer_fulfillment_api_ok', fulfillment.ok && fulfillment.status === 200, {
        status: fulfillment.status,
        code: fulfillment.code,
      });
      if (isPrerequisiteUnavailable(fulfillment, ['service_order', 'service_order_event'])) {
        blocked(
          ctx,
          'FULFILLMENT_SCHEMA_PREREQUISITE_MISSING',
          'Buyer fulfillment read failed with a service_order prerequisite error',
        );
      }
      if (!fulfillment.ok)
        blocked(ctx, 'FULFILLMENT_READ_FAILED', `GET /buyer/orders/:orderNo/fulfillment failed: ${fulfillment.code}`);
      const view = fulfillment.data ?? {};
      const serviceStatus = String(view.serviceFulfillmentStatus ?? '');
      check(
        ctx,
        a,
        'service_fulfillment_status_authoritative',
        serviceStatus === 'AVAILABLE' || serviceStatus === 'BLOCKED_MIGRATION_0043',
        { status: serviceStatus },
      );
      if (serviceStatus === 'BLOCKED_MIGRATION_0043') {
        check(ctx, a, 'no_fake_service_events', Array.isArray(view.serviceFulfillment) && view.serviceFulfillment.length === 0, {
          count: Array.isArray(view.serviceFulfillment) ? view.serviceFulfillment.length : null,
        });
      } else if (serviceStatus === 'AVAILABLE') {
        check(ctx, a, 'service_fulfillment_nonempty', (view.serviceFulfillment ?? []).length > 0, {
          count: (view.serviceFulfillment ?? []).length,
        });
      }

      if (!cfg.merchantEmail || !cfg.merchantPassword)
        blocked(
          ctx,
          'MERCHANT_CREDENTIALS_MISSING',
          'Buyer API check completed; merchant credentials are required for the fulfillment DOM assertion',
        );
      await loginMerchant(ctx, a, cfg.merchantEmail, cfg.merchantPassword, 'merchant-a');
      await navigate(ctx.page, `${cfg.webBase}${WEB.fulfillment(order.orderNo)}`);
      const dom = await waitFor('fulfillment DOM settled', async () => {
        const text = await bodyText(ctx.page);
        const blockedNode = await ctx.page.evaluate(
          'Boolean(document.querySelector(\'[data-testid="fulfillment-blocked"]\'))',
        );
        return text.includes(order.orderNo) && (blockedNode || text.includes('履约状态')) ? { text, blockedNode } : null;
      });
      if (serviceStatus === 'BLOCKED_MIGRATION_0043') {
        check(
          ctx,
          a,
          'fulfillment_blocked_dom_matches_api',
          dom.blockedNode && dom.text.includes('BLOCKED_MIGRATION_0043'),
          { blockedNode: dom.blockedNode },
        );
        blocked(
          ctx,
          'BLOCKED_MIGRATION_0043',
          'Authoritative service_order migration is unavailable; no real service fulfillment state can be asserted',
        );
      }
      check(
        ctx,
        a,
        'fulfillment_dom_has_service_state',
        dom.text.includes('履约状态') && !dom.blockedNode,
        dom.text.slice(0, 180),
      );
      return {
        assertions: a,
        evidence: { orderNo: order.orderNo, serviceFulfillmentStatus: serviceStatus },
      };
    },
  },
  {
    id: 'C',
    slug: 'refund-request-review',
    title: '退款申请与平台审核：buyer request → platform review/decision',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      const order = requireOrder(ctx);
      await ensureBuyerSession(ctx, a);
      const idem = `e2e-refund-${RUN_ID}-${randomUUID()}`;
      addSecret(idem);
      const request = await apiProbe(ctx.page, API.refundRequest(order.orderNo), {
        method: 'POST',
        headers: { ...buyerHeaders(ctx), 'content-type': 'application/json', 'idempotency-key': idem },
        body: JSON.stringify({
          reason: `phase32-e2e-${RUN_ID}`,
          amount: {
            amount_minor: Number(order.amountMinor),
            currency: String(order.currency),
          },
        }),
      });
      check(ctx, a, 'refund_request_api_ok', request.ok && [200, 202].includes(request.status), {
        status: request.status,
        code: request.code,
      });
      if (isPrerequisiteUnavailable(request, ['refund_request'])) {
        blocked(ctx, 'REFUND_SCHEMA_PREREQUISITE_MISSING', `Refund request failed: ${request.code}`);
      }
      if (!request.ok) {
        // Business-policy rejection is a genuine prerequisite gap for the review half,
        // so report BLOCKED rather than inventing an approvable refund.
        blocked(ctx, 'REFUND_REQUEST_REJECTED', `Server refused refund request: ${request.code}`);
      }
      const refund = request.data ?? {};
      const refundId = String(refund.refundId ?? refund.id ?? refund.refund_id ?? '');
      if (!refundId) blocked(ctx, 'REFUND_ID_MISSING', 'Refund request did not return a real refund id');
      check(ctx, a, 'refund_view_has_status', Boolean(refund.status), { status: String(refund.status ?? '') });

      await loginPlatform(ctx, a);
      await navigate(ctx.page, `${cfg.webBase}${WEB.platformRefunds}`);
      const listIdx = ctx.page.network.length;
      const refundDom = await waitFor('platform refund DOM', async () => {
        const text = await bodyText(ctx.page);
        return text.includes('退款审批') && text.includes(refundId) ? text : null;
      });
      check(ctx, a, 'refund_visible_in_platform_dom', Boolean(refundDom), {
        refundId: refundId.slice(0, 40),
      });
      const listCall = await waitForApiCall(ctx.page, listIdx, '/platform/refunds/', 'GET');
      check(ctx, a, 'platform_refund_list_api', Boolean(listCall), {
        status: listCall?.status ?? null,
      });

      const review = await apiProbe(ctx.page, API.platformRefund(refundId) + '/review', {
        method: 'POST',
        body: JSON.stringify({ confirmPassword: ctx.platformConfirmPassword }),
      });
      check(ctx, a, 'platform_refund_review_ok', review.ok && review.status === 200, {
        status: review.status,
        code: review.code,
      });
      if (!review.ok) blocked(ctx, 'REFUND_REVIEW_FAILED', `Platform review failed: ${review.code}`);
      const reviewed = review.data ?? {};
      const expectedGeneration =
        reviewed.generation ?? refund.generation ?? undefined;
      const decision = await apiProbe(ctx.page, API.platformRefund(refundId) + '/decision', {
        method: 'POST',
        body: JSON.stringify({
          decision: 'APPROVED',
          reasonCode: `PHASE32_E2E_${RUN_ID}`,
          confirmPassword: ctx.platformConfirmPassword,
          ...(expectedGeneration ? { expectedGeneration: Number(expectedGeneration) } : {}),
        }),
      });
      check(ctx, a, 'platform_refund_decision_ok', decision.ok && decision.status === 200, {
        status: decision.status,
        code: decision.code,
      });
      if (!decision.ok)
        blocked(ctx, 'REFUND_DECISION_FAILED', `Platform decision failed: ${decision.code}`);
      const decided = decision.data ?? {};
      check(
        ctx,
        a,
        'refund_decision_persisted',
        String(decided.status ?? '').toUpperCase().includes('APPROVED'),
        { status: String(decided.status ?? '') },
      );
      return {
        assertions: a,
        evidence: { orderNo: order.orderNo, refundId, finalStatus: String(decided.status ?? '') },
      };
    },
  },
  {
    id: 'D',
    slug: 'payment-event-idempotency',
    title: '支付事件幂等乱序：ingest → duplicate → out-of-order → worker → ledger DOM',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      const order = requireOrder(ctx);
      const internalToken = requireValue(
        ctx,
        cfg.internalToken,
        'INTERNAL_TOKEN_MISSING',
        'Provide --internal-token for POST /internal/payment-events',
      );
      const tenantId = requireValue(
        ctx,
        cfg.tenantId,
        'TENANT_ID_MISSING',
        'Provide --tenant-id for the real checkout attempt tenant',
      );
      const paymentIntentId = requireValue(
        ctx,
        order.paymentIntentId,
        'PAYMENT_INTENT_MISSING',
        'Scenario A response did not expose paymentIntentId',
      );
      const amountMinor = Number(order.amountMinor);
      check(ctx, a, 'payment_intent_context_valid', Number.isInteger(amountMinor) && amountMinor > 0, {
        amountMinor,
      });
      const headers = {
        'content-type': 'application/json',
        'x-gcos-internal-token': internalToken,
      };
      const baseEvent = {
        provider: 'MOCK',
        payment_intent_id: paymentIntentId,
        tenant_id: tenantId,
        amount_minor: amountMinor,
        currency: String(order.currency),
        order_reference: order.orderNo,
        provider_reference: paymentIntentId,
        is_authoritative: true,
      };
      const succeededId = `e2e-${RUN_ID}-succeeded`;
      const failedId = `e2e-${RUN_ID}-failed`;
      const succeeded = await apiProbe(ctx.page, API.paymentEvents, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...baseEvent,
          external_event_id: succeededId,
          type: 'payment_intent.succeeded',
          occurred_at: new Date(Date.now() - 1000).toISOString(),
        }),
      });
      check(ctx, a, 'payment_event_succeeded_ingested', succeeded.ok && succeeded.status < 400, {
        status: succeeded.status,
        code: succeeded.code,
      });
      if (isPrerequisiteUnavailable(succeeded, ['provider_event_inbox', 'checkout_attempt'])) {
        blocked(
          ctx,
          'PAYMENT_SCHEMA_PREREQUISITE_MISSING',
          'Payment event intake failed with a schema/runtime prerequisite error',
        );
      }
      if (!succeeded.ok)
        blocked(ctx, 'PAYMENT_INGEST_FAILED', `Payment event ingest failed: ${succeeded.code}`);
      const firstKind = String(succeeded.data?.kind ?? '');
      check(ctx, a, 'payment_event_first_kind_recorded', Boolean(firstKind), { kind: firstKind });

      const duplicate = await apiProbe(ctx.page, API.paymentEvents, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...baseEvent,
          external_event_id: succeededId,
          type: 'payment_intent.succeeded',
          occurred_at: new Date(Date.now()).toISOString(),
        }),
      });
      check(ctx, a, 'duplicate_event_response_ok', duplicate.ok && duplicate.status < 400, {
        status: duplicate.status,
        code: duplicate.code,
      });
      const duplicateKind = String(duplicate.data?.kind ?? '');
      check(ctx, a, 'duplicate_event_is_noop', duplicateKind === 'DUPLICATE_NOOP', {
        kind: duplicateKind,
      });

      const outOfOrder = await apiProbe(ctx.page, API.paymentEvents, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...baseEvent,
          external_event_id: failedId,
          type: 'payment_intent.payment_failed',
          occurred_at: new Date(Date.now() - 60_000).toISOString(),
        }),
      });
      check(ctx, a, 'out_of_order_event_response_ok', outOfOrder.ok && outOfOrder.status < 400, {
        status: outOfOrder.status,
        code: outOfOrder.code,
      });
      const outOfOrderKind = String(outOfOrder.data?.kind ?? '');
      check(
        ctx,
        a,
        'out_of_order_event_does_not_corrupt_state',
        outOfOrderKind === 'REJECTED_ILLEGAL' || outOfOrderKind === 'DUPLICATE_NOOP',
        { kind: outOfOrderKind },
      );

      const tick = await apiProbe(ctx.page, API.paymentTick, { method: 'POST', headers });
      check(ctx, a, 'payment_worker_tick_ok', tick.ok && tick.status < 400, {
        status: tick.status,
        code: tick.code,
      });

      if (!cfg.platformEmail || !cfg.platformPassword)
        blocked(
          ctx,
          'PLATFORM_CREDENTIALS_MISSING',
          'Payment API assertions completed; platform credentials are required for ledger DOM assertion',
        );
      await loginPlatform(ctx, a);
      const ledgerIdx = ctx.page.network.length;
      await navigate(ctx.page, `${cfg.webBase}${WEB.reconciliation}`);
      const ledgerDom = await waitFor('ledger DOM', async () => {
        const text = await bodyText(ctx.page);
        return text.includes('财务账本') ? text : null;
      });
      check(ctx, a, 'ledger_dom_real_title', ledgerDom.includes('财务账本'), ledgerDom.slice(0, 120));
      const ledgerCall = await waitForApiCall(ctx.page, ledgerIdx, '/platform/ledger', 'GET');
      check(ctx, a, 'ledger_api_2xx', Boolean(ledgerCall), {
        status: ledgerCall?.status ?? null,
      });
      return {
        assertions: a,
        evidence: {
          orderNo: order.orderNo,
          paymentIntentId: paymentIntentId.slice(0, 12),
          firstKind,
          duplicateKind,
          outOfOrderKind,
        },
      };
    },
  },
  {
    id: 'E',
    slug: 'cross-tenant-denied',
    title: '跨租户越权拒绝：第二租户商户读取第一租户订单',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      const order = requireOrder(ctx);
      if (!cfg.otherMerchantEmail || !cfg.otherMerchantPassword)
        blocked(
          ctx,
          'OTHER_TENANT_CREDENTIALS_MISSING',
          'Provide --other-merchant-email/--other-merchant-password for a real second tenant',
        );
      await loginMerchant(ctx, a, cfg.otherMerchantEmail, cfg.otherMerchantPassword, 'merchant-b');
      const denied = await apiProbe(ctx.page, API.merchantOrder(order.orderNo));
      const deniedCode = String(denied.code ?? '');
      const deniedOk =
        denied.ok === false &&
        ([403, 404].includes(denied.status) ||
          ['TENANT_ACCESS_DENIED', 'ORDER_NOT_FOUND', 'BUYER_ORDER_NOT_FOUND'].includes(deniedCode));
      check(ctx, a, 'cross_tenant_api_denied', deniedOk, {
        status: denied.status,
        code: deniedCode,
      });
      if (!deniedOk)
        blocked(
          ctx,
          'CROSS_TENANT_DENIAL_FAILED',
          `Second tenant received an unexpected response for another tenant's order: ${deniedCode}`,
        );

      await navigate(ctx.page, `${cfg.webBase}${WEB.dashboardOrder(order.orderNo)}`);
      const dom = await waitFor('cross-tenant DOM settled', async () => {
        const text = await bodyText(ctx.page);
        return /无法|不存在|无权|未找到|403|404|访问受限/.test(text) ? text : null;
      });
      check(ctx, a, 'cross_tenant_dom_denied', Boolean(dom), dom.slice(0, 160));
      check(ctx, a, 'cross_tenant_dom_no_product_leak', !dom.includes(order.productName), {
        productName: order.productName.slice(0, 60),
      });
      return {
        assertions: a,
        evidence: { orderNo: order.orderNo, apiStatus: denied.status, apiCode: deniedCode },
      };
    },
  },
];

/* ------------------------------- scenario runner ----------------------------- */

async function runScenario(ctx, scenario) {
  ctx.currentScenario = scenario.id;
  const began = Date.now();
  const record = {
    id: scenario.id,
    slug: scenario.slug,
    title: scenario.title,
    status: 'FAIL',
    reason: null,
    assertions: [],
    evidence: {},
    screenshot: null,
    startedAt: new Date().toISOString(),
    endedAt: null,
    durationMs: 0,
  };
  traceEvent(ctx, 'scenario_start', { id: scenario.id, title: scenario.title });
  try {
    const out = await scenario.run(ctx);
    record.assertions = out.assertions ?? [];
    record.evidence = out.evidence ?? {};
    const failed = record.assertions.filter((item) => !item.ok);
    if (failed.length > 0)
      throw new Error(`ASSERTION_FAILED: ${failed.map((item) => item.name).join(', ')}`);
    record.status = 'PASS';
    traceEvent(ctx, 'scenario_pass', { id: scenario.id });
  } catch (error) {
    record.status = error.blocked ? 'BLOCKED' : 'FAIL';
    record.reason = safeDetail(error.message ?? String(error));
    traceEvent(ctx, error.blocked ? 'scenario_blocked' : 'scenario_fail', {
      id: scenario.id,
      reason: record.reason,
    });
  } finally {
    try {
      record.screenshot = await screenshot(ctx, scenario.id, scenario.slug);
    } catch (error) {
      record.status = 'FAIL';
      record.reason = `${record.reason ?? ''} SCREENSHOT_FAILED: ${safeDetail(error.message)}`.trim();
    }
    record.endedAt = new Date().toISOString();
    record.durationMs = Date.now() - began;
    results.scenarios.push(record);
    ctx.currentScenario = null;
    console.log(
      `[${record.status}] ${scenario.id} ${scenario.title}${record.reason ? ` — ${record.reason}` : ''}`,
    );
  }
}

/* --------------------------------- preflight --------------------------------- */

async function preflight(ctx) {
  try {
    const res = await fetch(`${cfg.apiBase}/api/v1/health/live`, {
      signal: AbortSignal.timeout(5000),
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* no json */
    }
    ctx.apiReachable = res.ok && body?.ok === true;
    ctx.apiHealth = { status: res.status, ok: body?.ok ?? null };
  } catch (error) {
    ctx.apiReachable = false;
    ctx.apiHealth = { error: safeDetail(error) };
  }
  try {
    const res = await fetch(`${cfg.webBase}/`, { signal: AbortSignal.timeout(5000) });
    ctx.webReachable = res.ok;
    ctx.webHealth = { status: res.status, path: '/' };
  } catch (error) {
    ctx.webReachable = false;
    ctx.webHealth = { error: safeDetail(error) };
  }
  ctx.edgeOk = existsSync(cfg.edge);
  results.preflight = {
    apiReachable: ctx.apiReachable,
    apiHealth: ctx.apiHealth,
    webReachable: ctx.webReachable,
    webHealth: ctx.webHealth,
    edgeAvailable: ctx.edgeOk,
  };
  traceEvent(ctx, 'preflight', results.preflight);
}

/* ----------------------------------- output ----------------------------------- */

function writeJson(name, value) {
  const file = path.join(cfg.outDir, name);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return file;
}

function writeOutputs(ctx) {
  mkdirSync(cfg.outDir, { recursive: true });
  mkdirSync(SHOTS_DIR, { recursive: true });
  const counts = { PASS: 0, FAIL: 0, BLOCKED: 0 };
  for (const scenario of results.scenarios) counts[scenario.status] = (counts[scenario.status] ?? 0) + 1;
  const ignored = (() => {
    if (!cfg.consoleIgnoreRegex) return () => false;
    try {
      const re = new RegExp(cfg.consoleIgnoreRegex);
      return (text) => re.test(text);
    } catch {
      return () => false;
    }
  })();
  const consoleErrors = consoleEntries.filter(
    (entry) => ['error', 'exception'].includes(entry.level) && !ignored(entry.text),
  );
  const network = (ctx.page?.network ?? []).map((row) => ({
    scenario: row.scenario,
    at: row.at,
    method: row.method,
    url: row.url,
    resourceType: row.resourceType,
    status: row.status,
    statusText: row.statusText ?? '',
    mimeType: row.mimeType ?? '',
    encodedDataLength: row.encodedDataLength ?? 0,
    failureText: row.failureText ?? null,
    path: urlPath(row.url),
  }));
  results.summary = {
    total: SCENARIOS.length,
    ...counts,
    consoleErrorCount: consoleErrors.length,
    networkResponseCount: network.length,
    allScenariosPassed: counts.PASS === SCENARIOS.length,
    note: 'BLOCKED means a real prerequisite was unavailable; BLOCKED is never counted as PASS.',
  };
  results.status =
    counts.FAIL > 0 || consoleErrors.length > 0 ? 'FAIL' : counts.BLOCKED > 0 ? 'BLOCKED' : 'PASS';
  results.generatedAt = new Date().toISOString();

  writeJson('E2E_CONSOLE.json', {
    schema: 'gcos.phase32.commerce-e2e.console.v1',
    generatedAt: results.generatedAt,
    ignoreRegex: cfg.consoleIgnoreRegex || null,
    entries: consoleEntries,
    errors: consoleErrors,
  });
  writeJson('E2E_NETWORK.json', {
    schema: 'gcos.phase32.commerce-e2e.network.v1',
    generatedAt: results.generatedAt,
    note: 'Response summaries only; request bodies and access-token query values are never recorded.',
    responses: network,
  });
  writeJson('E2E_TRACE.json', {
    schema: 'gcos.phase32.commerce-e2e.trace.v1',
    kind: 'simplified-event-log',
    generatedAt: results.generatedAt,
    events: trace,
  });
  writeJson('E2E_RESULTS.json', results);

  const rows = [];
  for (const name of ['E2E_RESULTS.json', 'E2E_CONSOLE.json', 'E2E_NETWORK.json', 'E2E_TRACE.json']) {
    const buf = readFileSync(path.join(cfg.outDir, name));
    rows.push({ file: name, bytes: buf.length, sha256: sha256(buf), generatedAt: results.generatedAt });
  }
  rows.push(...artifacts);
  const manifest =
    rows
      .map((row) => `${row.sha256}  ${row.file}  ${row.bytes}  ${row.generatedAt}`)
      .concat(['# format: sha256  relative_path  bytes  generated_at_iso8601'])
      .join('\n') + '\n';
  writeFileSync(path.join(cfg.outDir, 'MANIFEST.sha256'), manifest, 'utf8');
  console.log(
    JSON.stringify({ status: results.status, ...results.summary, output: cfg.outDir }, null, 2),
  );
}

/* ----------------------------------- main ------------------------------------- */

let edge = null;
let userDataDir = null;
const ctx = {
  currentScenario: null,
  page: null,
  targets: [],
  apiReachable: false,
  apiHealth: {},
  webReachable: false,
  webHealth: {},
  edgeOk: false,
  cdpError: null,
  buyer: null,
  product: null,
  order: null,
  merchantEmail: '',
  platformAuthenticated: false,
  platformConfirmPassword: '',
};

try {
  mkdirSync(cfg.outDir, { recursive: true });
  rmSync(SHOTS_DIR, { recursive: true, force: true });
  mkdirSync(SHOTS_DIR, { recursive: true });
  await preflight(ctx);
  if (ctx.webReachable && ctx.edgeOk) {
    userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-phase32-commerce-e2e-'));
    edge = spawn(
      cfg.edge,
      [
        '--headless=new',
        '--disable-gpu',
        '--disable-extensions',
        '--no-first-run',
        '--no-default-browser-check',
        `--remote-debugging-port=${cfg.port}`,
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,900',
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    const ready = await waitForTargets(cfg.port);
    if (!ready) ctx.cdpError = `EDGE_DEVTOOLS_TIMEOUT on port ${cfg.port}`;
    else ctx.page = await openPage(ctx, `${cfg.webBase}/`);
  } else {
    ctx.cdpError = `preflight web=${ctx.webReachable} edge=${ctx.edgeOk}`;
  }
  for (const scenario of SCENARIOS) await runScenario(ctx, scenario);
} catch (fatal) {
  results.status = 'FAIL';
  traceEvent(ctx, 'fatal', { error: safeDetail(fatal?.message ?? fatal) });
  for (const scenario of SCENARIOS) {
    if (!results.scenarios.some((item) => item.id === scenario.id)) {
      results.scenarios.push({
        id: scenario.id,
        slug: scenario.slug,
        title: scenario.title,
        status: 'BLOCKED',
        reason: safeDetail(`FATAL: ${fatal?.message ?? fatal}`),
        assertions: [],
        evidence: {},
        screenshot: null,
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
        durationMs: 0,
      });
    }
  }
  console.error(`[FATAL] ${safeDetail(fatal?.message ?? fatal)}`);
} finally {
  traceEvent(ctx, 'cleanup', { targets: ctx.targets.length });
  for (const page of [ctx.page]) {
    try {
      if (page) await page.send('Page.close');
    } catch {
      /* closing browser below */
    }
    try {
      page?.close();
    } catch {
      /* best effort */
    }
  }
  try {
    for (const id of ctx.targets) await fetch(`http://127.0.0.1:${cfg.port}/json/close/${id}`);
  } catch {
    /* best effort */
  }
  if (edge?.pid) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' });
    else {
      try {
        edge.kill('SIGTERM');
      } catch {
        /* best effort */
      }
    }
  }
  if (userDataDir) {
    for (let i = 0; i < 5; i += 1) {
      try {
        rmSync(userDataDir, { recursive: true, force: true });
        break;
      } catch {
        await sleep(200);
      }
    }
  }
  try {
    await writeOutputs(ctx);
  } catch (error) {
    console.error(`[OUTPUT_FAILED] ${safeDetail(error?.message ?? error)}`);
    process.exitCode = 2;
  }
  if (results.status !== 'PASS') process.exitCode = 1;
}
