#!/usr/bin/env node
/**
 * GCOS Phase 30 — browser end-to-end acceptance harness (31 core steps + 1 final interaction step).
 *
 * Real Microsoft Edge headless + CDP (page-level WebSocket), no playwright package.
 * Reuses the transport pattern of scripts/w3-visual-baseline.mjs.
 *
 * FAIL-CLOSED POLICY
 *  - Every step emits explicit DOM and/or API assertions. A missing API, missing
 *    login credentials, empty template gallery, demo-editor fallback, or absent
 *    rollback target becomes BLOCKED/FAIL — never PASS, never SKIP-as-PASS.
 *  - No local demo data is treated as backend success. No fake result file is
 *    committed; artifacts are generated only by an actual run.
 *  - Template import is a two-step UI flow: card detail action opens a modal,
 *    preflight must pass, then [data-template-action="confirm-import"] writes.
 *  - Credentials are never written to outputs. Request bodies are never logged.
 *
 * Usage (services must be started separately by the operator):
 *   node scripts/phase30-browser-e2e.mjs \
 *     --web-base http://127.0.0.1:3000 \
 *     --api-base http://127.0.0.1:3102 \
 *     --out docs/internal-readiness/phase30-final-closure/evidence/e2e-run \
 *     --email <isolated-merchant@example.test> --password <isolated-password>
 *
 * Template import is a TWO-STEP flow: open [data-template-dialog="template-detail"]
 * via [data-template-action="detail"], inspect [data-preflight][data-status] (and
 * the editor-side [data-w3-template-preflight]), then explicitly click
 * [data-template-action="confirm-import"]. POST /templates/:id/import is never
 * triggered by a template card click or by precheck alone.
 *
 * Environment equivalents: GCOS_WEB_BASE_URL, GCOS_API_BASE_URL,
 * GCOS_E2E_OUT_DIR, GCOS_E2E_EMAIL, GCOS_E2E_PASSWORD, GCOS_EDGE_DEBUG_PORT,
 * GCOS_E2E_STEP_TIMEOUT_MS, GCOS_E2E_TEMPLATE_ID,
 * GCOS_E2E_SEL_TEMPLATE_CARD, GCOS_E2E_SEL_TEMPLATE_DETAIL,
 * GCOS_E2E_SEL_IMPORT_PRECHECK, GCOS_E2E_SEL_EDITOR_TEMPLATE_PRECHECK,
 * GCOS_E2E_SEL_SAVE_TEMPLATE, GCOS_E2E_CONSOLE_IGNORE_REGEX,
 * GCOS_E2E_ALLOW_OUTSIDE_WORKSPACE=true.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ENV = process.env;
const J = (v) => JSON.stringify(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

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
      console.log('See the header comment of scripts/phase30-browser-e2e.mjs for usage.');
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
const trimUrl = (v) => String(v).replace(/\/+$/, '');
const cfg = {
  webBase: trimUrl(args.webBase ?? ENV.GCOS_WEB_BASE_URL ?? 'http://127.0.0.1:3000'),
  apiBase: trimUrl(args.apiBase ?? ENV.GCOS_API_BASE_URL ?? 'http://127.0.0.1:3102'),
  outDir: path.resolve(
    args.out ?? ENV.GCOS_E2E_OUT_DIR ?? 'docs/internal-readiness/phase30/runtime/e2e-run',
  ),
  email: args.email ?? ENV.GCOS_E2E_EMAIL ?? '',
  password: args.password ?? ENV.GCOS_E2E_PASSWORD ?? '',
  edge:
    args.edgePath ??
    ENV.GCOS_EDGE_PATH ??
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  port:
    Number(args.port ?? ENV.GCOS_EDGE_DEBUG_PORT ?? 0) || 9400 + Math.floor(Math.random() * 400),
  stepTimeoutMs: Number(args.timeout ?? ENV.GCOS_E2E_STEP_TIMEOUT_MS ?? 30000),
  templateId: args.templateId ?? ENV.GCOS_E2E_TEMPLATE_ID ?? '',
  selTemplateCard: ENV.GCOS_E2E_SEL_TEMPLATE_CARD ?? '[data-template-card], [data-template-id]',
  selTemplateDetail:
    ENV.GCOS_E2E_SEL_TEMPLATE_DETAIL ??
    '[data-template-dialog="template-detail"] [data-template-detail], [data-template-detail], [data-template-preview], [data-w3-preview]',
  selImportPrecheck:
    ENV.GCOS_E2E_SEL_IMPORT_PRECHECK ??
    '[data-template-detail][data-preflight-ok="1"], [data-import-precheck], [data-template-precheck]',
  selEditorTemplatePrecheck:
    ENV.GCOS_E2E_SEL_EDITOR_TEMPLATE_PRECHECK ??
    '[data-w3-template-preflight], [data-template-preflight]',
  selSaveTemplate: ENV.GCOS_E2E_SEL_SAVE_TEMPLATE ?? '[data-template-action="save-own"]',
  consoleIgnoreRegex: ENV.GCOS_E2E_CONSOLE_IGNORE_REGEX ?? '',
};

// Stable Phase30 selectors introduced by visual-editor (apps/web). Used literally
// so the harness exercises the real two-step detail/confirm-import flow.
const SEL = {
  scopeTab: (scope) => `[data-template-scope-tab="${scope}"]`,
  detailAction: '[data-template-action="detail"]',
  confirmImport: '[data-template-action="confirm-import"]',
  preflightCheck: '[data-preflight][data-status]',
  saveName: '[data-template-form="name"]',
  saveSlug: '[data-template-form="slug"]',
  targetSite: 'select[aria-label="选择目标网站"]',
  editorLeftTabTemplates: '[data-w3-left-tab="templates"]',
  editorTemplatePanel: '[data-w3-template-panel]',
  editorTemplateAction: '[data-w3-template-action]',
  editorTemplateCard: '[data-w3-template-card]',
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
for (const [k, v] of [
  ['--web-base', cfg.webBase],
  ['--api-base', cfg.apiBase],
]) {
  if (!/^https?:\/\//i.test(v)) throw new Error(`BAD_URL ${k}: ${v}`);
}

const RUN_ID = new Date()
  .toISOString()
  .replace(/[-:.TZ]/g, '')
  .slice(0, 17);
const MARKER = `GCOS-E2E-${RUN_ID.slice(-8)}`;
const SHOTS_DIR = path.join(cfg.outDir, 'screenshots');
const artifacts = [];
const trace = [];
const consoleEntries = [];
const results = {
  schema: 'gcos.phase30.browser-e2e.results.v1',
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
    credentialsSupplied: Boolean(cfg.email && cfg.password),
    editMarker: MARKER,
    note: 'Credentials are not stored in artifacts. API base is used only for health preflight; browser calls go through the web /api/v1 rewrite.',
  },
  preflight: {},
  steps: [],
  summary: {},
};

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
  text = text ?? '';
  if (cfg.email) text = text.split(cfg.email).join('[redacted-email]');
  if (cfg.password) text = text.split(cfg.password).join('[redacted-password]');
  return text.slice(0, 600);
}

function traceEvent(ctx, type, detail = {}) {
  trace.push({
    at: new Date().toISOString(),
    step: ctx?.currentStep ?? null,
    type,
    detail: JSON.parse(JSON.stringify(safeDetail(detail))),
  });
}

function check(ctx, list, name, ok, detail = '') {
  const entry = { name, ok: Boolean(ok), detail: safeDetail(detail) };
  list.push(entry);
  if (ctx.currentAssertions && ctx.currentAssertions !== list) ctx.currentAssertions.push(entry);
  traceEvent(ctx, 'assertion', { name, ok: entry.ok, detail: entry.detail });
  return entry.ok;
}

function blocked(ctx, code, reason) {
  traceEvent(ctx, 'blocked', { code, reason: safeDetail(reason) });
  throw new BlockedError(code, reason);
}

function requireCdp(ctx) {
  if (!ctx.page || ctx.cdpError) blocked(ctx, 'CDP_UNAVAILABLE', ctx.cdpError ?? 'no CDP page');
  if (!ctx.webReachable)
    blocked(ctx, 'WEB_UNREACHABLE', `Web base ${cfg.webBase} did not answer preflight`);
}

function requireApi(ctx) {
  if (!ctx.apiReachable)
    blocked(
      ctx,
      'API_UNREACHABLE',
      `API health ${cfg.apiBase}/api/v1/health/live is unreachable: ${safeDetail(ctx.apiHealth)}`,
    );
}

function requireCredentials(ctx) {
  if (!cfg.email || !cfg.password)
    blocked(
      ctx,
      'LOGIN_CREDENTIALS_MISSING',
      'Provide --email/--password or GCOS_E2E_EMAIL/GCOS_E2E_PASSWORD for an isolated merchant account',
    );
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

function pickSite(data) {
  if (Array.isArray(data)) return data.find((x) => x && x.id) ?? null;
  if (!data || typeof data !== 'object') return null;
  if (data.id) return data;
  for (const key of ['items', 'websites', 'list', 'data', 'results']) {
    if (Array.isArray(data[key])) return pickSite(data[key]);
  }
  return null;
}

function asArray(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  for (const key of ['items', 'templates', 'list', 'results', 'rows', 'data']) {
    if (Array.isArray(data[key])) return data[key];
  }
  return [];
}

function canonicalJson(value) {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonicalJson(value[key]);
    return out;
  }
  return value;
}

function hashJson(value) {
  try {
    return sha256(Buffer.from(JSON.stringify(value))).slice(0, 16);
  } catch {
    return 'unhashable';
  }
}

/** Semantic equality for snapshots: key order in JSON objects is irrelevant. */
function blocksEqual(a, b) {
  return JSON.stringify(canonicalJson(a)) === JSON.stringify(canonicalJson(b));
}

/**
 * Fixture props are a declared subset of the persisted block. The API may add
 * normalized/default fields; require every declared key to match semantically
 * instead of demanding byte-identical props objects.
 */
function propsSubset(expected, actual) {
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false;
  for (const [key, value] of Object.entries(expected ?? {})) {
    if (!(key in actual)) return false;
    if (JSON.stringify(canonicalJson(actual[key])) !== JSON.stringify(canonicalJson(value))) return false;
  }
  return true;
}

function urlPath(u) {
  try {
    return new URL(u).pathname;
  } catch {
    return String(u);
  }
}

function apiCallOk(page, sinceIndex, fragment, method) {
  return (
    page.network.slice(sinceIndex).find((r) => {
      const p = urlPath(r.url);
      return (
        p.includes(fragment) &&
        (!method || r.method === method) &&
        r.status >= 200 &&
        r.status < 400
      );
    }) ?? null
  );
}

/**
 * CDP Network.responseReceived events are delivered asynchronously; a redirect or
 * dialog-close can settle before the event lands in page.network. Poll briefly so
 * a real 2xx is not misreported as missing, without weakening the assertion: if the
 * call truly never happens this returns null and the caller still records FAIL.
 */
async function waitForApiCall(page, sinceIndex, fragment, method, timeout = 3000) {
  const deadline = Date.now() + timeout;
  let hit = apiCallOk(page, sinceIndex, fragment, method);
  while (!hit && Date.now() < deadline) {
    await sleep(100);
    hit = apiCallOk(page, sinceIndex, fragment, method);
  }
  return hit;
}

function importPostSince(page, sinceIndex) {
  return (
    page.network.slice(sinceIndex).find((r) => {
      const p = urlPath(r.url);
      return r.method === 'POST' && p.includes('/website/templates/') && p.endsWith('/import');
    }) ?? null
  );
}

const JS_VISIBLE =
  'const visible=(el)=>Boolean(el && (el.offsetWidth>0 || el.offsetHeight>0 || el.getClientRects().length>0));';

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
          reject(new Error(`CDP_ERROR ${msg.method ?? ''}: ${JSON.stringify(msg.error)}`));
        else resolve(msg.result ?? {});
        return;
      }
      this.onEvent(msg);
    });
  }

  onEvent(msg) {
    const step = this.ctx?.currentStep ?? null;
    const at = new Date().toISOString();
    if (msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Runtime.exceptionThrown') {
      const level =
        msg.method === 'Runtime.exceptionThrown' ? 'exception' : (msg.params.type ?? 'log');
      const text =
        msg.method === 'Runtime.exceptionThrown'
          ? (msg.params.exceptionDetails?.text ?? 'EXCEPTION')
          : (msg.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
      const entry = { at, step, level, text: safeDetail(text) };
      consoleEntries.push(entry);
      traceEvent(this.ctx, 'console', { level, text: entry.text });
      return;
    }
    if (msg.method === 'Fetch.requestPaused') {
      const p = msg.params ?? {};
      this.ctx.fetchPaused = this.ctx.fetchPaused ?? [];
      this.ctx.fetchPaused.push({
        at,
        step,
        requestId: p.requestId,
        url: p.request?.url ?? '',
        method: p.request?.method ?? '',
      });
      return;
    }
    if (msg.method === 'Network.requestWillBeSent') {
      const p = msg.params;
      this.requests.set(p.requestId, {
        at,
        step,
        url: p.request.url,
        // CDP exposes the HTTP verb on requestWillBeSent.params.request.method,
        // NOT on params.method. Reading the wrong field made every method-scoped
        // apiCallOk assertion (POST/PATCH) silently fail even for real 2xx calls.
        method: p.request?.method ?? '',
        resourceType: p.type ?? '',
      });
      return;
    }
    if (msg.method === 'Network.responseReceived') {
      const p = msg.params;
      const base = this.requests.get(p.requestId) ?? {
        at,
        step,
        url: p.response.url,
        method: '',
        resourceType: p.type ?? '',
      };
      const row = {
        ...base,
        status: p.response.status,
        statusText: p.response.statusText ?? '',
        mimeType: p.response.mimeType ?? '',
        encodedDataLength: p.response.encodedDataLength ?? 0,
        requestHeadersOnly: Boolean(p.response.fromDiskCache),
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
        at,
        step,
        url: '',
        method: '',
        resourceType: '',
      };
      this.network.push({ ...base, status: 0, failureText: p.errorText ?? 'NETWORK_FAILED' });
      return;
    }
    if (msg.method === 'Page.frameNavigated' && msg.params.frame?.parentId === undefined) {
      traceEvent(this.ctx, 'navigation', { url: safeDetail(msg.params.frame.url) });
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

async function openPageAt(port, ctx, url) {
  const target = await (
    await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, {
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
  // A CDP /json/new target can briefly remain on about:blank even after readyState
  // becomes "complete". Navigate explicitly, then require the intended URL before
  // any page.evaluate(fetch(...)) call; this keeps login/CAS evidence genuine.
  const targetHref = url.split('#')[0];
  await page.send('Page.navigate', { url });
  await waitFor(
    `load ${url}`,
    async () => {
      const state = await page.evaluate('({href:location.href, ready:document.readyState})');
      return state.href.startsWith(targetHref) && state.ready !== 'loading' ? true : null;
    },
    Math.max(cfg.stepTimeoutMs, 60000),
  );
  await sleep(250);
  if (port === cfg.port) ctx.targets.push(target.id);
  else ctx.targetsB.push(target.id);
  return page;
}

async function openPage(ctx, url) {
  return openPageAt(cfg.port, ctx, url);
}

async function navigate(page, url) {
  const target = url.split('#')[0];
  await page.send('Page.navigate', { url });
  // next dev compiles large routes on first hit. Accept DOMContentLoaded-level
  // readiness (interactive/complete) instead of blocking on 'complete', and allow
  // same-URL navigation (a no-op) — callers still wait for their key DOM elements.
  await waitFor(
    `navigate ${url}`,
    async () => {
      const state = await page.evaluate('({href:location.href, ready:document.readyState})');
      return state.href.startsWith(target) && state.ready !== 'loading' ? true : null;
    },
    Math.max(cfg.stepTimeoutMs, 60000),
  );
  await sleep(250);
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

async function readLoginValues(page, email, password) {
  return page.evaluate(`(() => {
    const e = document.querySelector('#email');
    const p = document.querySelector('#password');
    return {
      email: e?.value === ${J(email)},
      password: p?.value === ${J(password)},
      emailLength: e?.value?.length ?? 0,
      passwordLength: p?.value?.length ?? 0,
    };
  })()`);
}

async function setReactValue(page, selector, value) {
  let last = { ok: false, reason: 'missing' };
  for (let attempt = 0; attempt < 6; attempt += 1) {
    last = await page.evaluate(`(() => {
      const el = document.querySelector(${J(selector)});
      if (!el) return { ok: false, reason: 'missing' };
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${J(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: el.value === ${J(value)}, valueLength: el.value.length, attempt: ${attempt} };
    })()`);
    if (last.ok) return last;
    await sleep(200);
  }
  return last;
}

const KEY_INFO = {
  s: { code: 'KeyS', vk: 83 },
  z: { code: 'KeyZ', vk: 90 },
  y: { code: 'KeyY', vk: 89 },
  d: { code: 'KeyD', vk: 68 },
  Enter: { code: 'Enter', vk: 13 },
  ' ': { code: 'Space', vk: 32 },
  Escape: { code: 'Escape', vk: 27 },
};

async function pressKey(page, key, modifiers = 0) {
  const info = KEY_INFO[key] ?? { code: key, vk: 0 };
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code: info.code,
    windowsVirtualKeyCode: info.vk,
    nativeVirtualKeyCode: info.vk,
    modifiers,
  });
  if (key === 'Enter' || key === ' ') {
    await page.send('Input.dispatchKeyEvent', {
      type: 'char',
      key,
      code: info.code,
      text: key === 'Enter' ? '\r' : ' ',
      unmodifiedText: key === 'Enter' ? '\r' : ' ',
      windowsVirtualKeyCode: info.vk,
      nativeVirtualKeyCode: info.vk,
      modifiers,
    });
  }
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code: info.code,
    windowsVirtualKeyCode: info.vk,
    nativeVirtualKeyCode: info.vk,
    modifiers,
  });
}

async function apiProbe(page, apiPathValue, init = null) {
  const expression = `(async () => {
    const r = await fetch(${J(apiPath(apiPathValue))}, {
      credentials: 'include', cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      ...(${init ? J(init) : '{}'})
    });
    let body = null;
    try { body = await r.json(); } catch {}
    return {
      status: r.status,
      ok: body && body.ok === true,
      code: body && body.error ? body.error.code : null,
      message: body && body.error ? body.error.message ?? null : null,
      data: body ? body.data : null,
      requestId: body ? (body.request_id || (body.error && body.error.request_id) || null) : null
    };
  })()`;
  const result = await page.evaluate(expression);
  traceEvent(page.ctx, 'api_probe', {
    path: apiPath(apiPathValue),
    status: result.status,
    ok: result.ok,
    code: result.code,
  });
  return result;
}

/** Phase30 template centre opens a detail modal before any import mutation. */
async function ensureTemplateDetail(ctx) {
  if (!ctx.templateId) blocked(ctx, 'TEMPLATE_ID_MISSING', 'No real template id selected');
  const present = await ctx.page.evaluate(`(() => {
    const dialog = document.querySelector('[data-template-dialog="template-detail"]');
    const detail = document.querySelector('[data-template-detail=${J(ctx.templateId)}]');
    return Boolean(dialog && detail);
  })()`);
  if (present) return { ok: true, via: 'already-open' };
  if (!(await ctx.page.evaluate("location.pathname.endsWith('/templates')"))) {
    await navigate(ctx.page, `${cfg.webBase}/dashboard/website/templates`);
  }
  await waitFor('template card for detail', async () =>
    (await ctx.page.evaluate(
      `Boolean(document.querySelector('[data-template-card=${J(ctx.templateId)}] [data-template-action="detail"]'))`,
    ))
      ? true
      : null,
  );
  const opened = await ctx.page.evaluate(`(() => {
    const card = document.querySelector('[data-template-card=${J(ctx.templateId)}]');
    if (!card) return { ok: false, reason: 'card missing' };
    const btn = card.querySelector('[data-template-action="detail"]');
    if (!btn) return { ok: false, reason: 'detail action missing' };
    btn.click();
    return { ok: true, via: 'detail-action' };
  })()`);
  if (!opened.ok) blocked(ctx, 'TEMPLATE_DETAIL_ACTION_MISSING', opened.reason);
  await waitFor('template detail modal', async () =>
    (await ctx.page.evaluate(`(() => {
      const dialog = document.querySelector('[data-template-dialog="template-detail"]');
      return Boolean(dialog && document.querySelector('[data-template-detail=${J(ctx.templateId)}]'));
    })()`))
      ? true
      : null,
  );
  return opened;
}

async function screenshot(ctx, stepId, slug) {
  const file = `screenshots/${stepId}-${slug}.png`;
  // Screenshots on the busy editor / modal pages can exceed the normal step
  // timeout under headless Edge, especially right after an Emulation viewport
  // override. Give the capture its own longer budget and one bounded retry so a
  // transient CDP stall does not drop a required evidence artifact. A retry only
  // re-captures the same live view; it never fabricates or alters product state.
  // 最多三次。CDP 截图在无头 Edge + 模拟器视口切换后偶发 CDP_TIMEOUT，
  // 重试只重拍同一个实时视图，不改写任何业务状态或截图内容。
  let shot;
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      shot = await ctx.page.send(
        'Page.captureScreenshot',
        { format: 'png', captureBeyondViewport: false },
        Math.max(cfg.stepTimeoutMs, 90_000),
      );
      lastError = null;
      break;
    } catch (error) {
      lastError = error;
      if (!String(error?.message ?? error).includes('CDP_TIMEOUT')) throw error;
      await sleep(800 * (attempt + 1));
    }
  }
  if (!shot) throw lastError;
  const buf = Buffer.from(shot.data, 'base64');
  writeFileSync(path.join(cfg.outDir, file), buf);
  const meta = {
    file,
    bytes: buf.length,
    sha256: sha256(buf),
    generatedAt: new Date().toISOString(),
    step: stepId,
  };
  artifacts.push(meta);
  traceEvent(ctx, 'screenshot', { file, bytes: meta.bytes, sha256: meta.sha256 });
  return file;
}

/* --------------------------------- preflight -------------------------------- */

async function preflight(ctx) {
  try {
    const r = await fetch(`${cfg.apiBase}/api/v1/health/live`, {
      signal: AbortSignal.timeout(5000),
    });
    let body = null;
    try {
      body = await r.json();
    } catch {
      /* no json */
    }
    ctx.apiReachable = r.ok && body?.ok === true;
    ctx.apiHealth = { status: r.status, ok: body?.ok ?? null, code: body?.error?.code ?? null };
  } catch (error) {
    ctx.apiReachable = false;
    ctx.apiHealth = { error: String(error) };
  }
  try {
    // New frontend contract: "/" is the public home (200); legacy "/zh" is 404.
    const r = await fetch(`${cfg.webBase}/`, { signal: AbortSignal.timeout(5000) });
    ctx.webReachable = r.ok;
    ctx.webHealth = { status: r.status, path: '/' };
  } catch (error) {
    ctx.webReachable = false;
    ctx.webHealth = { error: String(error) };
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

/* ------------------------------- 24 steps ------------------------------------ */

const BREAKPOINTS = [
  { name: 'desktop', width: 1440, height: 900, label: '桌面' },
  { name: 'tablet', width: 768, height: 1024, label: '平板' },
  { name: 'mobile', width: 390, height: 844, label: '手机' },
];

function pageVersion(data) {
  const page = data?.page ?? data ?? {};
  const raw = page.updated_at ?? page.updatedAt ?? page.version ?? '';
  return typeof raw === 'string' ? raw : '';
}

function pageBlocks(data) {
  const page = data?.page ?? data ?? {};
  return Array.isArray(page.blocks)
    ? page.blocks
    : Array.isArray(page.draftBlocks)
      ? page.draftBlocks
      : Array.isArray(page.draft_blocks)
        ? page.draft_blocks
        : [];
}

async function pointerDrag(page, selector, dx, dy) {
  return page.evaluate(`(() => {
    const el = document.querySelector(${J(selector)});
    if (!el) return { ok: false, reason: 'selector missing' };
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width / 2;
    const y0 = r.top + r.height / 2;
    const make = (type, x, y) => new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 17, pointerType: 'mouse',
      clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, view: window,
    });
    el.dispatchEvent(make('pointerdown', x0, y0));
    el.dispatchEvent(make('pointermove', x0 + ${Number(dx)}, y0 + ${Number(dy)}));
    el.dispatchEvent(make('pointerup', x0 + ${Number(dx)}, y0 + ${Number(dy)}));
    return { ok: true, selector: ${J(selector)}, dx: ${Number(dx)}, dy: ${Number(dy)} };
  })()`);
}

/**
 * 自由定位智能参考线探针：真实派发 pointerdown/pointermove，
 * 在 pointerup 之前读取参考线状态与吸附目标，然后 pointercancel 取消提交。
 */
async function pointerAlignProbe(page, moveId, anchorId, axis, cancel = true) {
  const cancelFlag = cancel ? "true" : "false";
  return page.evaluate(`(async () => {
    const root = window.__p30fcVisibleCanvas ?? Array.from(document.querySelectorAll('[data-w3-canvas="1"]'))
      .find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? null;
    if (!root) return { ok: false, reason: 'visible canvas missing' };
    window.__p30fcVisibleCanvas = root;
    const handle = document.querySelector('[data-w3-position-handle="${moveId}"]');
    const moving = Array.from(root.querySelectorAll('[data-block-id="${moveId}"]'))
      .find((el) => el.getBoundingClientRect().width > 0) ?? null;
    const anchor = Array.from(root.querySelectorAll('[data-block-id="${anchorId}"]'))
      .find((el) => el.getBoundingClientRect().width > 0) ?? null;
    if (!handle || !moving || !anchor) return { ok: false, reason: 'probe nodes missing' };
    const m = moving.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const dx = ${J(axis)} === 'x' ? a.left - m.left : 0;
    const dy = ${J(axis)} === 'y' ? a.top - m.top : 0;
    const hr = handle.getBoundingClientRect();
    const x0 = hr.left + hr.width / 2;
    const y0 = hr.top + hr.height / 2;
    const make = (type, x, y) => new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 31, pointerType: 'mouse',
      clientX: x, clientY: y, button: 0, buttons: type === 'pointercancel' ? 0 : 1, view: window,
    });
    const before = {
      x: Number(moving.getAttribute('data-w3-position-x') || 0),
      y: Number(moving.getAttribute('data-w3-position-y') || 0),
    };
    handle.dispatchEvent(make('pointerdown', x0, y0));
    handle.dispatchEvent(make('pointermove', x0 + dx, y0 + dy));
    await new Promise((resolve) => setTimeout(resolve, 80));
    const outer = root.parentElement?.parentElement ?? null;
    const overlay = outer?.querySelector('[data-align-guide="positioning"]') ?? null;
    const lines = Array.from(overlay?.querySelectorAll('[data-position-guide="1"]') ?? []).map((el) => ({
      axis: el.getAttribute('data-guide-axis'),
      position: Number(el.getAttribute('data-guide-position') || 0),
      target: el.getAttribute('data-guide-target'),
      rule: el.getAttribute('data-guide-rule'),
      visible: el.getBoundingClientRect().width > 0 || el.getBoundingClientRect().height > 0,
    }));
    const wrapper = root.querySelector('[data-w3-block="${moveId}"]');
    const diag = {
      ok: true,
      axis: ${J(axis)},
      dx, dy, before,
      during: {
        x: Number(wrapper?.getAttribute('data-w3-position-x') || 0),
        y: Number(wrapper?.getAttribute('data-w3-position-y') || 0),
        snapX: wrapper?.getAttribute('data-w3-position-snap-x') || '',
        snapY: wrapper?.getAttribute('data-w3-position-snap-y') || '',
        targetX: wrapper?.getAttribute('data-w3-position-snap-target-x') || '',
        targetY: wrapper?.getAttribute('data-w3-position-snap-target-y') || '',
      },
      state: root.getAttribute('data-w3-position-guide-state'),
      count: Number(root.getAttribute('data-w3-position-guide-count') || 0),
      insertionState: root.getAttribute('data-w3-guide-state'),
      insertionOverlay: Boolean(outer?.querySelector('[data-align-guide="1"]')),
      overlayCount: overlay ? Number(overlay.getAttribute('data-guide-count') || 0) : 0,
      description: overlay?.getAttribute('data-guide-description') || '',
      lines,
    };
    window.__p30fcAlignCancel = { handle, x: x0 + dx, y: y0 + dy };
    if (${cancelFlag}) {
      handle.dispatchEvent(make('pointercancel', x0 + dx, y0 + dy));
      window.__p30fcAlignCancel = null;
    }
    return diag;
  })()`);
}

async function cancelPointerAlign(page) {
  return page.evaluate(`(() => {
    const state = window.__p30fcAlignCancel;
    if (!state) return { ok: false, reason: 'no held alignment probe' };
    state.handle.dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true, cancelable: true, pointerId: 31, pointerType: 'mouse',
      clientX: state.x, clientY: state.y, button: 0, buttons: 0, view: window,
    }));
    window.__p30fcAlignCancel = null;
    return { ok: true };
  })()`);
}

/* ------------------- final-closure helpers (P2B) ------------------------ */

/** 页面导航会清空 window；重新定位当前唯一可见的 W3 编辑画布。 */
async function ensureVisibleCanvas(page) {
  return page.evaluate(`(() => {
    const root = Array.from(document.querySelectorAll('[data-w3-canvas="1"]'))
      .find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? null;
    window.__p30fcVisibleCanvas = root;
    return Boolean(root);
  })()`);
}

async function ensureSecondBrowser(ctx) {
  if (ctx.edgeB) return ctx.edgeBPort;
  ctx.edgeBPort = cfg.port + 1;
  ctx.userDataDirB = mkdtempSync(path.join(tmpdir(), 'gcos-p30-e2e-b-'));
  ctx.edgeB = spawn(
    cfg.edge,
    [
      '--headless=new',
      '--disable-gpu',
      '--remote-debugging-port=' + String(ctx.edgeBPort),
      `--user-data-dir=${ctx.userDataDirB}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const ready = await waitForTargets(ctx.edgeBPort);
  if (!ready) blocked(ctx, 'SECOND_BROWSER_TIMEOUT', `Edge B devtools timeout on ${ctx.edgeBPort}`);
  return ctx.edgeBPort;
}

async function loginFreshPage(page, email, password) {
  await sleep(300);
  const login = await apiProbe(page, '/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) return { ok: false, status: login.status, code: login.code };
  await navigate(page, `${cfg.webBase}/dashboard`);
  const me = await apiProbe(page, '/auth/me');
  return {
    ok: me.ok,
    status: me.status,
    code: me.code,
    tenantId: me.data?.tenantId ?? me.data?.tenant_id ?? null,
  };
}

async function dragLayer(page, sourceId, targetId, targetZone = 'before') {
  // Drive the real React HTML5 DnD handlers in the live browser with a shared
  // DataTransfer. This exercises onDragStart/onDragOver/onDrop exactly as a
  // user drag does; no session or state is bypassed.
  const result = await page.evaluate(`(() => {
    const source = document.querySelector('[data-layer-id=' + JSON.stringify(${J(sourceId)}) + ']');
    const target = document.querySelector('[data-layer-id=' + JSON.stringify(${J(targetId)}) + ']');
    if (!source || !target) return { ok: false, reason: 'LAYER_NODE_MISSING' };
    const dt = new DataTransfer();
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const r = target.getBoundingClientRect();
    const y = r.top + r.height * ${targetZone === 'after' ? 0.75 : 0.25};
    const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: y };
    target.dispatchEvent(new DragEvent('dragover', opts));
    target.dispatchEvent(new DragEvent('drop', opts));
    source.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return { ok: true, types: Array.from(dt.types), y };
  })()`);
  return result;
}

async function layerOrder(page) {
  return page.evaluate(
    "Array.from(document.querySelectorAll('[data-layer-id]')).map((n)=>n.getAttribute('data-layer-id')).filter(Boolean)",
  );
}

async function openPreview(page) {
  const clicked = await clickText(page, 'button', '预览', true);
  if (!clicked.ok) return { ok: false, reason: clicked.reason };
  await waitFor('preview overlay', async () =>
    (await page.evaluate("Boolean(document.querySelector('[data-w3-preview=\"1\"]'))")) ? true : null,
  );
  return { ok: true };
}

async function closePreview(page) {
  await page.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('button')).find((x) => x.getAttribute('aria-label') === '关闭预览');
    if (b) b.click();
  })()`);
  await waitFor('preview closed', async () =>
    (await page.evaluate("Boolean(document.querySelector('[data-w3-preview=\"1\"]'))")) ? null : true,
  );
}

async function setDraft(page, pageId, blocks, extra = {}) {
  const current = await apiProbe(page, `/website/pages/${pageId}`);
  const version = pageVersion(current.data);
  if (!current.ok || !version) return { ok: false, reason: 'DRAFT_VERSION_MISSING' };
  const written = await apiProbe(page, `/website/pages/${pageId}/draft`, {
    method: 'PATCH',
    body: JSON.stringify({ blocks, themeTokens: {}, baseUpdatedAt: version, ...extra }),
  });
  return {
    ok: written.ok,
    status: written.status,
    code: written.code,
    message: written.message,
    version,
    data: written.data,
  };
}

async function publishViaUi(ctx, note) {
  const opened = await clickText(ctx.page, 'button', '发布', true);
  if (!opened.ok) return { ok: false, reason: opened.reason };
  await waitFor('publish dialog for final closure', async () =>
    (await ctx.page.evaluate('document.body.innerText')).includes('发布网站') ? true : null,
  );
  const noteSet = await setReactValue(
    ctx.page,
    'input[placeholder="例如：首页改版，新增商品网格"]',
    note,
  );
  if (!noteSet.ok) return { ok: false, reason: noteSet.reason };
  const confirmed = await clickText(ctx.page, 'button', '确认发布', true);
  if (!confirmed.ok) return { ok: false, reason: confirmed.reason };
  await waitFor('publish dialog closed for final closure', async () =>
    !(await ctx.page.evaluate('document.body.innerText')).includes('确认发布') ? true : null,
  );
  const state = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
  const id = String(state.data?.currentReleaseId ?? state.data?.current_release_id ?? '');
  if (state.ok && id) {
    ctx.currentReleaseId = id;
    const slug = String(state.data?.slug ?? state.data?.public_slug ?? ctx.site?.slug ?? '');
    if (slug) ctx.publicSlug = slug;
  }
  return { ok: state.ok && Boolean(id), status: state.status, code: state.code, releaseId: id, state };
}

const COLLAPSIBLE_TYPES = new Set(['accordion', 'faq']);
const BUTTON_TYPES = new Set(['button', 'purchase_button', 'checkout_entry']);
const LINK_TYPES = new Set([
  'header', 'navbar', 'footer', 'hero', 'video', 'menu', 'breadcrumb',
  'social_links', 'contact', 'announcement', 'announcement_banner',
  'product_card', 'service_card', 'product_grid',
  'product_list', 'service_list', 'service_package', 'product_category',
  'product_detail', 'call_to_action',
]);

function interactionClass(type) {
  if (COLLAPSIBLE_TYPES.has(type)) return '折叠切换';
  if (BUTTON_TYPES.has(type)) return '按钮/结算入口（只读验证，不触发资金动作）';
  if (LINK_TYPES.has(type)) return '链接/导航（只读验证，不执行导航）';
  return '静态渲染（无交互元素）';
}

async function collectInteractions(page, selector) {
  return page.evaluate(`(() => Array.from(document.querySelectorAll(${J(selector)})).map((n) => {
    const links = Array.from(n.querySelectorAll('a[href]'));
    return {
      id: n.getAttribute('data-w3-block') || n.getAttribute('data-block-id') || '',
      type: n.getAttribute('data-block-type') || '',
      links: links.length,
      mailto: links.filter((a) => String(a.getAttribute('href') || '').startsWith('mailto:')).length,
      summaries: n.querySelectorAll('details > summary').length,
      buttons: n.querySelectorAll('button').length,
      inputs: n.querySelectorAll('input, textarea, select').length,
      media: n.querySelectorAll('video, audio, iframe').length,
    };
  }))()`);
}

async function toggleFirstDetails(page, environment) {
  return page.evaluate(`(() => {
    const summary = document.querySelector('details > summary');
    if (!summary) return { ok: false, environment: ${J(environment)}, reason: 'no details summary in rendered page' };
    const details = summary.closest('details');
    const before = details.open;
    summary.click();
    const after = details.open;
    summary.click();
    const restored = details.open === before;
    return { ok: before !== after && restored, environment: ${J(environment)}, before, after, restored };
  })()`);
}

const FINAL_LINK_TYPES = [
  'header', 'footer', 'hero', 'video', 'navbar', 'breadcrumb', 'menu', 'social_links',
  'contact', 'announcement', 'announcement_banner', 'product_card', 'service_card',
  'product_grid', 'product_list', 'service_list', 'service_package', 'product_category',
  'product_detail', 'call_to_action',
];
const FINAL_BUTTON_TYPES = new Set(['button', 'purchase_button', 'checkout_entry']);
const FINAL_COLLAPSIBLE_TYPES = new Set(['accordion', 'faq']);
const FINAL_PRODUCT_ONLY_LINK_TYPES = new Set([
  'product_card', 'product_grid', 'product_list', 'service_card', 'service_list',
  'service_package', 'product_category', 'product_detail',
]);
const FINAL_LINK_ARRAY_TYPES = new Set([
  'header', 'navbar', 'footer', 'menu', 'breadcrumb', 'social_links', 'contact',
]);

function finalVariantProps(type, base, variant, productId) {
  const p = { ...(base ?? {}) };
  if (FINAL_PRODUCT_ONLY_LINK_TYPES.has(type)) {
    // 公开站与预览渲染器当前没有注入 productHref；商品 Block 的
    // href/links 属性不参与渲染，只能验证真实商品绑定与缺失降级。
    const missing = variant === 'missing';
    if (Object.prototype.hasOwnProperty.call(p, 'productId')) {
      p.productId = missing ? '__missing_product__' : productId;
    }
    if (Object.prototype.hasOwnProperty.call(p, 'productIds')) {
      p.productIds = missing ? ['__missing_product__'] : [productId];
    }
    return p;
  }
  if (type === 'contact') {
    // 避免 mailto 锚点抢占链接顺序；交互验证聚焦 links[] 的真实导航。
    p.email = '';
    p.phone = '';
  }
  const urls = {
    internal: '/',
    external: 'https://example.invalid/final-link',
    anchor: '/#interaction-section',
    invalid: 'javascript:alert(1)',
  };
  if (FINAL_LINK_ARRAY_TYPES.has(type)) {
    p.links = [{ label: `interaction-${variant}`, url: urls[variant] }];
    if (type === 'header' || type === 'navbar') p.href = urls[variant];
    return p;
  }
  if (FINAL_BUTTON_TYPES.has(type)) {
    const boundProduct = variant === 'missing' ? '__missing_product__' : productId;
    if (Object.prototype.hasOwnProperty.call(p, 'productId')) p.productId = boundProduct;
    if (Object.prototype.hasOwnProperty.call(p, 'productIds')) p.productIds = [boundProduct];
    p.href =
      variant === 'invalid'
        ? 'javascript:alert(1)'
        : `/mock-checkout?scenario=${variant}`;
    return p;
  }
  p.href = urls[variant];
  return p;
}

function finalBlockSelector(id) {
  const safe = String(id).replace(/"/g, '\\"');
  return `:is([data-w3-preview="1"] [data-w3-block="${safe}"], [data-w3-preview="1"] [data-block-id="${safe}"])`;
}

function finalAnchorSelector(id) {
  return `${finalBlockSelector(id)} a[href]`;
}

function finalAnchorInfo(page, id) {
  return page.evaluate(`(() => {
    const root = document.querySelector(${J(finalBlockSelector(id))});
    const a = root?.querySelector('a[href]') ?? null;
    const r = a?.getBoundingClientRect();
    return {
      found: Boolean(a),
      href: a?.getAttribute('href') ?? '',
      target: a?.getAttribute('target') ?? '',
      rel: a?.getAttribute('rel') ?? '',
      text: (a?.innerText ?? a?.textContent ?? '').trim().slice(0, 80),
      visible: Boolean(r && r.width > 0 && r.height > 0),
    };
  })()`);
}

async function finalClickAnchor(page, id) {
  // 真实 CDP 鼠标点击，而非 DOM 的 a.click()；确保覆盖 React 事件与浏览器默认导航。
  const point = await page.evaluate(`(() => {
    const a = document.querySelector(${J(finalAnchorSelector(id))});
    if (!a) return null;
    a.scrollIntoView({ block: 'center', inline: 'center' });
    const r = a.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height };
  })()`);
  if (!point || point.width <= 0 || point.height <= 0) return false;
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    clickCount: 1,
  });
  return true;
}

async function finalClickInternal(ctx, id, publicUrl, withHash = false) {
  const before = await finalAnchorInfo(ctx.page, id);
  const clicked = await finalClickAnchor(ctx.page, id);
  let nav = null;
  let last = null;
  const deadline = Date.now() + cfg.stepTimeoutMs;
  while (Date.now() < deadline && !nav) {
    last = await ctx.page.evaluate('({path:location.pathname,hash:location.hash,href:location.href})');
    const matched = withHash
      ? last.path === '/' && last.hash === '#interaction-section'
      : last.path === '/';
    if (matched) nav = last;
    else await sleep(150);
  }
  await navigate(ctx.page, publicUrl);
  return {
    ok: before.found && before.visible && clicked && Boolean(nav),
    before,
    clicked,
    nav,
    finalState: last,
  };
}

async function finalExternalBlocked(ctx, id, publicUrl) {
  const before = await finalAnchorInfo(ctx.page, id);
  const externalAttrOk =
    before.found &&
    before.href.startsWith('https://example.invalid/') &&
    before.target === '_blank' &&
    before.rel.includes('noopener') &&
    before.rel.includes('noreferrer');
  await ctx.page.send('Network.setBlockedURLs', { urls: ['*example.invalid*'] });
  try {
    const netBefore = ctx.page.network.length;
    await ctx.page.evaluate(`(() => {
      const a = document.querySelector(${J(finalAnchorSelector(id))});
      if (a) a.removeAttribute('target');
    })()`);
    const clicked = await finalClickAnchor(ctx.page, id);
    let blocked = null;
    const deadline = Date.now() + cfg.stepTimeoutMs;
    while (Date.now() < deadline && !blocked) {
      blocked =
        ctx.page.network
          .slice(netBefore)
          .find((r) => r.url.includes('example.invalid') && r.failureText) ?? null;
      if (!blocked) await sleep(150);
    }
    const current = await ctx.page.evaluate('location.href');
    await navigate(ctx.page, publicUrl);
    const externalContentLoaded = Boolean(
      ctx.page.network
        .slice(netBefore)
        .find((r) => r.url.includes('example.invalid') && r.status >= 200 && r.status < 400),
    );
    return {
      ok: externalAttrOk && clicked && Boolean(blocked) && !externalContentLoaded,
      before,
      clicked,
      blockedRequest: blocked
        ? { url: blocked.url, failureText: blocked.failureText }
        : { url: null, failureText: null },
      externalContentLoaded,
      finalBrowserUrl: current,
      note: '外链请求被隔离 DNS/网络阻断；浏览器地址栏可能停留在失败 URL，但未加载外部内容',
    };
  } finally {
    await ctx.page.send('Network.setBlockedURLs', { urls: [] });
  }
}

async function finalInvalidDegrade(page, id) {
  return page.evaluate(`(() => {
    const root = document.querySelector(${J(finalBlockSelector(id))});
    const anchors = Array.from(root?.querySelectorAll('a[href]') ?? []);
    return {
      ok: Boolean(root) && anchors.length === 0,
      anchorCount: anchors.length,
      text: ((root?.innerText ?? root?.textContent ?? '') + '').slice(0, 120),
    };
  })()`);
}

async function finalMissingDegrade(page, id, expectedText) {
  return page.evaluate(`(() => {
    const root = document.querySelector(${J(finalBlockSelector(id))});
    const text = ((root?.innerText ?? root?.textContent ?? '') + '').slice(0, 180);
    const anchors = Array.from(root?.querySelectorAll('a[href]') ?? []);
    return {
      ok: Boolean(root) && anchors.length === 0 && text.includes(${J(expectedText)}),
      anchorCount: anchors.length,
      text,
      expectedText: ${J(expectedText)},
    };
  })()`);
}

/**
 * 点击按钮类 Block 的原始链接并验证真实请求链路。
 *
 * GCOS-PHASE30-CLOSE-AND-PHASE31-... 补正：
 *   - 不再对 DOM 执行 removeAttribute / setAttribute；href、target、rel、query
 *     全部来自草稿里作者配置的原值，harness 只读不改。
 *   - scenario 通过作者配置的 query string 区分（variant props 里已写入），
 *     不再在浏览器里临时改写链接。
 *   - 响应码仍由 CDP Fetch.fulfillRequest 注入。因此这里证明的是
 *     「真实点击 → 真实请求 → 前端响应处理」，不构成权限判定通过；
 *     403 的权限依据由同一步的 real_403_permission_basis 断言独立提供。
 */
async function finalMockClick(ctx, id, scenario, responseCode, publicUrl) {
  const page = ctx.page;
  const marker = `P30FC_MOCK_${scenario}_${RUN_ID}`;
  const original = await finalAnchorInfo(page, id);
  const expectedHref = `/mock-checkout?scenario=${scenario}`;
  const originalConfigIntact =
    original.found &&
    original.href === expectedHref &&
    original.target === '' &&
    original.rel === '';
  if (!originalConfigIntact) {
    return {
      ok: false,
      scenario,
      responseCode,
      reason: 'ORIGINAL_DOM_CONFIG_MISMATCH',
      expectedHref,
      originalDom: original,
      request: { method: null, url: null },
      markerVisible: false,
      successMarkerVisible: false,
      permissionBasis: 'NONE',
    };
  }
  ctx.fetchPaused = [];
  await page.send('Fetch.enable', {
    patterns: [{ urlPattern: '*mock-checkout*', requestStage: 'Request' }],
  });
  try {
    const clicked = await finalClickAnchor(page, id);
    const paused = await waitFor(`mock request ${scenario} ${id}`, () =>
      (ctx.fetchPaused ?? []).find(
        (x) => x.url.includes('mock-checkout') && x.url.includes(`scenario=${scenario}`),
      ) ?? null,
    );
    await page.send('Fetch.fulfillRequest', {
      requestId: paused.requestId,
      responseCode,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }],
      body: Buffer.from(
        JSON.stringify({ ok: responseCode >= 200 && responseCode < 300, scenario, marker }),
        'utf8',
      ).toString('base64'),
    });
    await waitFor(`mock response body ${scenario} ${id}`, async () =>
      (await page.evaluate('document.body.innerText')).includes(marker) ? true : null,
    );
    const body = await page.evaluate('document.body.innerText');
    return {
      ok:
        clicked &&
        paused.method === 'GET' &&
        paused.url.includes(`scenario=${scenario}`) &&
        body.includes(marker),
      scenario,
      responseCode,
      originalDom: original,
      expectedHref,
      domMutationApplied: false,
      request: { method: paused.method, url: paused.url },
      markerVisible: body.includes(marker),
      successMarkerVisible: body.includes('"ok":true'),
      permissionBasis: 'RESPONSE_INJECTION_ONLY_NOT_A_PERMISSION_ASSERTION',
    };
  } finally {
    try {
      await page.send('Fetch.disable');
    } catch {
      /* best effort */
    }
    await navigate(page, publicUrl);
  }
}

async function finalKeyboardDetails(ctx, id, publicUrl) {
  const focusInfo = await ctx.page.evaluate(`(() => {
    const s = document.querySelector(${J(finalBlockSelector(id) + ' details > summary')});
    if (!s) return { found: false, active: false };
    s.focus();
    return { found: true, active: document.activeElement === s };
  })()`);
  const focused = focusInfo.found && focusInfo.active;
  const before = await ctx.page.evaluate(
    `document.querySelector(${J(finalBlockSelector(id) + ' details')})?.open === true`,
  );
  await pressKey(ctx.page, ' ');
  await sleep(120);
  const after = await ctx.page.evaluate(
    `document.querySelector(${J(finalBlockSelector(id) + ' details')})?.open === true`,
  );
  await pressKey(ctx.page, ' ');
  await sleep(120);
  const restored = await ctx.page.evaluate(
    `document.querySelector(${J(finalBlockSelector(id) + ' details')})?.open === true`,
  );
  await navigate(ctx.page, publicUrl);
  await waitFor(
    'keyboard refresh editor ready',
    async () =>
      (await ctx.page.evaluate('document.querySelectorAll("[data-w3-block]").length')) > 0
        ? true
        : null,
  );
  const opened = await openPreview(ctx.page);
  await waitFor(
    'keyboard refresh preview ready',
    async () =>
      (await ctx.page.evaluate(
        `Boolean(document.querySelector(${J(finalBlockSelector(id))}))`,
      ))
        ? true
        : null,
  );
  const refreshed = await ctx.page.evaluate(
    `document.querySelector(${J(finalBlockSelector(id) + ' details')})?.open === true`,
  );
  return {
    ok: opened.ok && focused && before !== after && restored === before && refreshed === before,
    focused,
    focusInfo,
    previewReopened: opened.ok,
    before,
    after,
    restored,
    refreshed,
    note: 'Space 键聚焦切换；刷新并重新打开预览后恢复到服务端默认展开状态',
  };
}

const STEPS = [
  {
    id: '01',
    title: '公开首页',
    slug: 'public-home',
    async run(ctx) {
      requireCdp(ctx);
      const a = [];
      await navigate(ctx.page, `${cfg.webBase}/`);
      await waitFor('public home h1', async () =>
        (await ctx.page.evaluate(
          "((document.querySelector('h1')?.textContent ?? '').trim().length > 0)",
        ))
          ? true
          : null,
      );
      const dom = await ctx.page.evaluate(
        `({title:document.title,h1:(document.querySelector('h1')?.textContent??'').trim(),lang:document.documentElement.lang,switcher:Boolean(document.querySelector('.locale-switcher select')),url:location.href,pathname:location.pathname})`,
      );
      check(ctx, a, 'public_home_h1', dom.h1.length > 0, dom.h1);
      check(ctx, a, 'public_home_title_gcos', /GCOS/i.test(dom.title), dom.title);
      check(ctx, a, 'public_home_lang', dom.lang === 'zh-CN', dom.lang);
      check(ctx, a, 'public_home_url', dom.pathname === '/', dom.url);
      // No locale switcher exists in the new frontend; record it only as optional evidence.
      return {
        assertions: a,
        evidence: {
          title: dom.title,
          h1: dom.h1,
          lang: dom.lang,
          localeSwitcher: dom.switcher,
          pathname: dom.pathname,
        },
      };
    },
  },
  {
    id: '02',
    title: '登录商户后台',
    slug: 'login',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      requireCredentials(ctx);
      const a = [];
      const netIdx = ctx.page.network.length;
      await navigate(ctx.page, `${cfg.webBase}/login`);
      const form = await ctx.page.evaluate(
        "({email:Boolean(document.querySelector('#email')),password:Boolean(document.querySelector('#password')),submit:Boolean(document.querySelector('form button[type=submit]'))})",
      );
      check(ctx, a, 'login_form_present', form.email && form.password && form.submit, form);
      if (!form.email || !form.password || !form.submit)
        throw new Error('LOGIN_FORM_SELECTORS_MISSING');
      // The login form is a controlled React component. During hydration an early
      // DOM assignment can be replaced by component state, leaving #email empty.
      // Fill both fields until their committed DOM values are stable before submit.
      let loginValues = { email: false, password: false, emailLength: 0, passwordLength: 0, attempt: 0 };
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await setReactValue(ctx.page, '#email', cfg.email);
        await setReactValue(ctx.page, '#password', cfg.password);
        loginValues = await readLoginValues(ctx.page, cfg.email, cfg.password);
        if (loginValues.email && loginValues.password) break;
        await sleep(250);
      }
      check(ctx, a, 'login_form_values_committed', loginValues.email && loginValues.password, loginValues);
      if (!loginValues.email || !loginValues.password)
        throw new Error('LOGIN_FORM_VALUES_NOT_COMMITTED');
      const submitted = await clickText(ctx.page, 'form button[type=submit]', '登录', true);
      check(ctx, a, 'login_submit_clicked', submitted.ok, submitted);
      if (!submitted.ok) throw new Error('LOGIN_SUBMIT_NOT_FOUND');
      await waitFor('login redirect to /dashboard', async () =>
        (await ctx.page.evaluate('location.pathname')).startsWith('/dashboard'),
      );
      const loginCall = await waitForApiCall(ctx.page, netIdx, '/api/v1/auth/login', 'POST');
      check(
        ctx,
        a,
        'login_api_2xx',
        Boolean(loginCall),
        loginCall
          ? { status: loginCall.status, path: urlPath(loginCall.url) }
          : 'no 2xx POST /auth/login',
      );
      const me = await apiProbe(ctx.page, '/auth/me');
      check(ctx, a, 'auth_me_ok', me.ok && me.status === 200, { status: me.status, code: me.code });
      if (!me.ok)
        blocked(
          ctx,
          'LOGIN_NOT_AUTHENTICATED',
          `POST /auth/login did not yield an authenticated session: ${me.code}`,
        );
      ctx.authenticated = true;
      return {
        assertions: a,
        evidence: {
          redirect: await ctx.page.evaluate('location.pathname'),
          authMeKeys: me.data ? Object.keys(me.data).slice(0, 10) : [],
        },
      };
    },
  },
  {
    id: '03',
    title: '建站中心 / 网站列表',
    slug: 'site-list',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.authenticated)
        blocked(ctx, 'LOGIN_REQUIRED', 'Step 02 did not establish an authenticated session');
      const a = [];
      await navigate(ctx.page, `${cfg.webBase}/dashboard/website`);
      await waitFor('site hub header', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('建站中心'),
      );
      const dom = await ctx.page.evaluate(
        `({text:document.body.innerText.slice(0,1200),links:Array.from(document.querySelectorAll('a[href^="/dashboard/website/"]')).map(a=>a.getAttribute('href'))})`,
      );
      check(ctx, a, 'site_hub_header', dom.text.includes('建站中心'), dom.text.slice(0, 80));
      check(
        ctx,
        a,
        'site_hub_w1_w2_w3',
        ['quick', 'template', 'editor'].every((k) => dom.links.some((h) => h && h.includes(k))),
        dom.links.slice(0, 8),
      );
      const res = await apiProbe(ctx.page, '/website/');
      check(ctx, a, 'website_list_api_ok', res.ok && res.status === 200, {
        status: res.status,
        code: res.code,
      });
      if (!res.ok) blocked(ctx, 'WEBSITE_API_FAILED', `GET /website/ failed: ${res.code}`);
      const site = pickSite(res.data);
      if (!site || !site.id)
        blocked(
          ctx,
          'NO_WEBSITE',
          'GET /website/ returned no site; harness will not create fake seed data',
        );
      ctx.site = { id: String(site.id), slug: String(site.slug ?? '') };
      check(ctx, a, 'website_id_present', Boolean(ctx.site.id), ctx.site.id);
      return { assertions: a, evidence: { siteId: ctx.site.id, siteSlug: ctx.site.slug } };
    },
  },
  {
    id: '04',
    title: '进入编辑器（真实 live 会话）',
    slug: 'editor-live',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.site?.id) blocked(ctx, 'SITE_ID_MISSING', 'Step 03 did not provide a real site id');
      const a = [];
      const netIdx = ctx.page.network.length;
      const pagesRes = await apiProbe(ctx.page, `/website/${ctx.site.id}/pages`);
      check(ctx, a, 'pages_api_ok', pagesRes.ok, { status: pagesRes.status, code: pagesRes.code });
      const pages = asArray(pagesRes.data).filter((p) => p && p.id);
      if (pages.length === 0)
        blocked(ctx, 'NO_WEBSITE_PAGE', 'GET /website/:id/pages returned no page');
      const pageId = (pages.find((p) => p.isHome) ?? pages[0]).id;
      ctx.pageId = String(pageId);
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      const state = await waitFor('editor ready or error', async () => {
        const v = await ctx.page.evaluate(
          `({canvas:Boolean(document.querySelector('[data-w3-canvas="1"]')),error:document.body.innerText.includes('无法加载建站数据'),empty:document.body.innerText.includes('你还没有网站'),text:document.body.innerText.slice(0,500)})`,
        );
        return v.canvas || v.error || v.empty ? v : null;
      });
      if (state.error || state.empty) blocked(ctx, 'EDITOR_LOAD_FAILED', state.text);
      check(ctx, a, 'editor_canvas_present', state.canvas === true, state.text.slice(0, 120));
      const body = await ctx.page.evaluate('document.body.innerText');
      check(
        ctx,
        a,
        'editor_live_not_demo',
        body.includes('后端已连接') &&
          !body.includes('本地演示') &&
          !body.includes('演示会话') &&
          !body.includes('未保存到后端'),
        body.slice(-260),
      );
      if (!body.includes('后端已连接') || body.includes('本地演示'))
        blocked(
          ctx,
          'EDITOR_DEMO_FALLBACK',
          'Editor is a local demo session; refusing to treat it as backend success',
        );
      const pageLoadCall = await waitForApiCall(ctx.page, netIdx, '/api/v1/website/pages/', 'GET');
      check(
        ctx,
        a,
        'editor_load_api_calls',
        Boolean(pageLoadCall),
        pageLoadCall
          ? { status: pageLoadCall.status, path: urlPath(pageLoadCall.url) }
          : 'GET /website/pages/:pageId',
      );
      return {
        assertions: a,
        evidence: { pageId: ctx.pageId, blockCount: (body.match(/(\d+) 个区块/) ?? [])[1] ?? null },
      };
    },
  },
  {
    id: '05',
    title: '插入区块',
    slug: 'insert-block',
    async run(ctx) {
      requireCdp(ctx);
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      const a = [];
      const autoOff = await clickText(ctx.page, 'button[aria-pressed="true"]', '自动开', true);
      check(ctx, a, 'autosave_disabled_for_determinism', autoOff.ok, autoOff);
      const before = await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length");
      const inserted = await ctx.page.evaluate(`(() => {
        const candidates = Array.from(document.querySelectorAll('[data-preset-id], [data-fav-type]'));
        if (candidates.length > 0) {
          const el = candidates[0];
          const label = (el.getAttribute('data-preset-id') || el.getAttribute('data-fav-type') || '').slice(0, 80);
          el.click();
          return { ok: true, kind: 'visible-insert', label };
        }
        const cat = document.querySelector('[data-category]');
        if (cat && cat.getAttribute('aria-expanded') === 'false') cat.click();
        const row = document.querySelector('[data-insert-type]');
        if (row) {
          const label = (row.getAttribute('data-insert-type') || '').slice(0, 80);
          row.click();
          return { ok: true, kind: 'category-insert', label };
        }
        return { ok: false, kind: 'none' };
      })()`);
      check(ctx, a, 'insert_control_clicked', inserted.ok, inserted);
      if (!inserted.ok) throw new Error('INSERT_CONTROL_NOT_FOUND');
      const after = await waitFor('block count increases', async () => {
        const n = await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length");
        return n > before ? n : null;
      });
      check(ctx, a, 'block_count_increased', after > before, { before, after });
      return { assertions: a, evidence: { before, after, inserted } };
    },
  },
  {
    id: '06',
    title: '就地编辑文本',
    slug: 'inline-edit',
    async run(ctx) {
      requireCdp(ctx);
      const a = [];
      // Only blocks whose schema has an inline text field react to dblclick
      // (inlineTextField in apps/web/src/lib/w3/inline.ts). React state updates are
      // async, so check for the textarea across CDP round-trips and try every
      // candidate before declaring failure.
      const candidates = await ctx.page.evaluate(`(() =>
        Array.from(document.querySelectorAll('[data-w3-block]'))
          .map((b) => ({
            id: b.getAttribute('data-w3-block'),
            type: b.getAttribute('data-block-type'),
            hasButton: Boolean(b.querySelector(':scope > [role="button"]') || b.querySelector('[role="button"]')),
          }))
          .filter((c) => c.hasButton)
      )()`);
      check(ctx, a, 'inline_candidates_present', candidates.length > 0, candidates.length);
      let target = null;
      const attempted = [];
      for (const candidate of candidates) {
        const clicked = await ctx.page.evaluate(`(() => {
          const block = Array.from(document.querySelectorAll('[data-w3-block]'))
            .find((b) => b.getAttribute('data-w3-block') === ${J(candidate.id)});
          if (!block) return { ok: false };
          const btn = block.querySelector(':scope > [role="button"]') || block.querySelector('[role="button"]');
          if (!btn) return { ok: false };
          btn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
          return { ok: true };
        })()`);
        if (!clicked.ok) {
          attempted.push(`${candidate.id}:no-button`);
          continue;
        }
        let opened = null;
        try {
          opened = await waitFor(
            'inline editor for candidate',
            async () =>
              (await ctx.page.evaluate(`(() => {
              const editor = document.querySelector('textarea[data-inline-editor]');
              return editor ? { field: editor.getAttribute('data-inline-editor') } : null;
            })()`)) ?? null,
            3000,
          );
        } catch {
          opened = null;
        }
        if (opened) {
          target = { ok: true, id: candidate.id, type: candidate.type, field: opened.field };
          break;
        }
        attempted.push(`${candidate.id}:no-inline-field`);
      }
      check(ctx, a, 'inline_editor_opened', Boolean(target), {
        target,
        attempted,
        candidateCount: candidates.length,
      });
      if (!target) throw new Error('INLINE_EDITOR_NOT_AVAILABLE');
      const set = await setReactValue(ctx.page, 'textarea[data-inline-editor]', MARKER);
      check(ctx, a, 'inline_value_set', set.ok && set.valueLength === MARKER.length, set);
      await ctx.page.evaluate("document.querySelector('textarea[data-inline-editor]')?.focus()");
      await pressKey(ctx.page, 'Enter');
      await waitFor('inline editor closed', async () =>
        (await ctx.page.evaluate("!document.querySelector('textarea[data-inline-editor]')"))
          ? true
          : null,
      );
      const rendered = await ctx.page.evaluate(
        `({hit:document.body.innerText.includes(${J(MARKER)}),dirty:document.body.innerText.includes('有未保存修改')})`,
      );
      check(ctx, a, 'marker_rendered_in_canvas', rendered.hit, MARKER);
      check(ctx, a, 'dirty_state_after_edit', rendered.dirty, rendered.dirty);
      return {
        assertions: a,
        evidence: {
          blockId: target.id,
          blockType: target.type,
          field: target.field,
          attempted,
          marker: MARKER,
        },
      };
    },
  },
  {
    id: '07',
    title: '保存草稿（服务端 2xx + 回读）',
    slug: 'save-draft',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      const a = [];
      const netIdx = ctx.page.network.length;
      const clicked = await clickText(ctx.page, 'button', '保存', true);
      check(ctx, a, 'save_button_clicked', clicked.ok, clicked);
      if (!clicked.ok) throw new Error('SAVE_BUTTON_NOT_FOUND_OR_DISABLED');
      await waitFor('save state settled', async () => {
        const text = await ctx.page.evaluate('document.body.innerText');
        return text.includes('已保存') && !text.includes('有未保存修改') ? true : null;
      });
      const body = await ctx.page.evaluate('document.body.innerText');
      check(
        ctx,
        a,
        'save_status_saved',
        body.includes('已保存') && !body.includes('保存失败') && !body.includes('存在冲突'),
        body.slice(-260),
      );
      const patch = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/website/pages/${ctx.pageId}/draft`,
        'PATCH',
      );
      check(
        ctx,
        a,
        'draft_patch_2xx',
        Boolean(patch),
        patch ? { status: patch.status, path: urlPath(patch.url) } : 'no 2xx PATCH /draft',
      );
      const readBack = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const persisted = readBack.ok && JSON.stringify(readBack.data ?? {}).includes(MARKER);
      check(ctx, a, 'draft_readback_contains_marker', persisted, {
        status: readBack.status,
        hash: hashJson(readBack.data),
      });
      if (!persisted) throw new Error('DRAFT_READBACK_MISMATCH');
      return {
        assertions: a,
        evidence: { draftHash: hashJson(readBack.data), patchStatus: patch?.status ?? null },
      };
    },
  },
  {
    id: '08',
    title: '发布（生成不可变 Release）',
    slug: 'publish',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.site?.id) blocked(ctx, 'SITE_ID_MISSING', 'Step 03 did not provide a real site id');
      const a = [];
      const netIdx = ctx.page.network.length;
      const opened = await clickText(ctx.page, 'button', '发布', true);
      check(ctx, a, 'publish_dialog_opened_trigger', opened.ok, opened);
      await waitFor('publish dialog', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('发布网站') ? true : null,
      );
      // Read the full document text: the publish dialog is a centered overlay and
      // its checks are not necessarily in the last 1500 chars of body.innerText
      // (the long left preset panel can dominate the tail).
      const dialog = await ctx.page.evaluate('document.body.innerText');
      check(
        ctx,
        a,
        'publish_precheck_live',
        dialog.includes('已连接建站后端') && !dialog.includes('当前是本地演示会话'),
        dialog.slice(0, 220),
      );
      check(
        ctx,
        a,
        'publish_precheck_saved',
        dialog.includes('草稿已保存'),
        dialog.includes('草稿已保存'),
      );
      const noteSet = await setReactValue(
        ctx.page,
        'input[placeholder="例如：首页改版，新增商品网格"]',
        `phase30-e2e-${RUN_ID}`,
      );
      check(ctx, a, 'publish_note_set', noteSet.ok, noteSet);
      const confirmed = await clickText(ctx.page, 'button', '确认发布', true);
      check(ctx, a, 'publish_confirm_clicked', confirmed.ok, confirmed);
      await waitFor('publish dialog closed', async () =>
        !(await ctx.page.evaluate('document.body.innerText')).includes('确认发布') ? true : null,
      );
      const post = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/website/${ctx.site.id}/publish`,
        'POST',
      );
      check(
        ctx,
        a,
        'publish_api_2xx',
        Boolean(post),
        post ? { status: post.status, path: urlPath(post.url) } : 'no 2xx POST /publish',
      );
      const state = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const releaseId =
        state.ok && state.data
          ? (state.data.currentReleaseId ?? state.data.current_release_id ?? '')
          : '';
      check(ctx, a, 'publish_state_current_release', state.ok && Boolean(releaseId), {
        status: state.status,
        releaseId: String(releaseId).slice(0, 80),
      });
      if (!releaseId) throw new Error('PUBLISH_RELEASE_ID_MISSING');
      ctx.currentReleaseId = String(releaseId);
      ctx.publicSlug = state.data?.slug ? String(state.data.slug) : ctx.site.slug;
      return {
        assertions: a,
        evidence: { currentReleaseId: ctx.currentReleaseId, publicSlug: ctx.publicSlug },
      };
    },
  },
  {
    id: '09',
    title: '版本历史中心',
    slug: 'versions',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId || !ctx.site?.id)
        blocked(ctx, 'EDITOR_CONTEXT_MISSING', 'Steps 03/04 did not provide site/page ids');
      const a = [];
      const netIdx = ctx.page.network.length;
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}/versions`,
      );
      await waitFor('versions page loaded', async () => {
        const text = await ctx.page.evaluate('document.body.innerText');
        return text.includes('历史版本中心') && !text.includes('正在读取版本历史…') ? true : null;
      });
      const dom = await ctx.page.evaluate('document.body.innerText.slice(0,2500)');
      check(ctx, a, 'versions_header', dom.includes('历史版本中心'), dom.slice(0, 90));
      const releasesRes = await apiProbe(ctx.page, `/website/${ctx.site.id}/releases`);
      check(ctx, a, 'releases_api_ok', releasesRes.ok, {
        status: releasesRes.status,
        code: releasesRes.code,
      });
      const releases = asArray(releasesRes.data).filter((r) => r && (r.id || r.releaseId));
      check(ctx, a, 'release_list_nonempty', releases.length > 0, releases.length);
      // The versions page fetches this on mount; wait for the CDP response event.
      const listCall = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/website/${ctx.site.id}/releases`,
        'GET',
      );
      check(
        ctx,
        a,
        'release_list_dom_and_api',
        Boolean(listCall) && releases.some((r) => dom.includes(String(r.id).slice(0, 12))),
        { api: Boolean(listCall), releases: releases.length },
      );
      if (releases.length === 0)
        blocked(ctx, 'RELEASE_LIST_EMPTY', 'GET /website/:id/releases returned no release');
      ctx.releases = releases.map((r) => ({ ...r, id: String(r.id ?? r.releaseId) }));
      // Steps 10/11/12 locate releases by DOM text and call APIs with this id;
      // never truncate it (ULID is 26 chars).
      check(
        ctx,
        a,
        'release_ids_are_full_ulids',
        ctx.releases.every((r) => r.id.length === 26),
        ctx.releases.map((r) => ({ id: r.id, length: r.id.length })),
      );
      ctx.publishState = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const previousId =
        ctx.publishState.data?.previousReleaseId ??
        ctx.publishState.data?.previous_release_id ??
        '';
      const currentId = ctx.currentReleaseId ?? ctx.publishState.data?.currentReleaseId ?? '';
      ctx.rollbackTarget =
        ctx.releases.find((r) => r.id === previousId && r.id !== currentId) ??
        ctx.releases.find((r) => r.id !== currentId && !r.isCurrent) ??
        null;
      return {
        assertions: a,
        evidence: {
          releases: ctx.releases.map((r) => ({
            id: r.id,
            version: r.version ?? null,
          })),
          targetFound: Boolean(ctx.rollbackTarget),
          targetReleaseId: ctx.rollbackTarget?.id ?? null,
        },
      };
    },
  },
  {
    id: '10',
    title: '指定 Release 预览（不可变快照）',
    slug: 'release-preview',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.rollbackTarget)
        blocked(
          ctx,
          'ROLLBACK_TARGET_MISSING',
          'No non-current release available for immutable preview',
        );
      const a = [];
      const netIdx = ctx.page.network.length;
      const targetId = ctx.rollbackTarget.id;
      const clicked = await ctx.page.evaluate(`(() => {
        const id = ${J(targetId)};
        const li = Array.from(document.querySelectorAll('li')).find((n) => (n.innerText || '').includes(id));
        if (!li) return { ok: false };
        const btn = Array.from(li.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '预览');
        if (!btn) return { ok: false, liText: li.innerText.slice(0, 120) };
        btn.click();
        return { ok: true, liText: li.innerText.slice(0, 120) };
      })()`);
      check(ctx, a, 'release_preview_button_clicked', clicked.ok, clicked);
      if (!clicked.ok) throw new Error('PREVIEW_BUTTON_NOT_FOUND');
      await waitFor('release preview rendered', async () => {
        // The preview panel shows the release id in its own metadata line and the
        // immutable badge; the exact id is asserted against the API response below.
        // Waiting for the full 26-char id inside the panel text is brittle because
        // the panel renders a shortened website id near the title.
        const previewText = await ctx.page.evaluate(`(() => {
          const text = document.body.innerText;
          const pos = text.indexOf('历史快照预览');
          return pos < 0 ? '' : text.slice(pos);
        })()`);
        return previewText.includes('不可变') && previewText.includes('快照来自') ? true : null;
      });
      const previewCall = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/website/releases/${targetId}/preview`,
        'GET',
      );
      check(
        ctx,
        a,
        'release_preview_api_2xx',
        Boolean(previewCall),
        previewCall
          ? { status: previewCall.status, path: urlPath(previewCall.url) }
          : 'no 2xx GET /preview',
      );
      const preview = await apiProbe(ctx.page, `/website/releases/${targetId}/preview`);
      check(ctx, a, 'release_preview_ok', preview.ok && preview.status === 200, {
        status: preview.status,
        code: preview.code,
      });
      check(
        ctx,
        a,
        'release_preview_immutable',
        preview.ok && preview.data?.immutable === true,
        preview.data?.immutable,
      );
      const pages = asArray(preview.data?.pages);
      check(ctx, a, 'release_preview_has_pages', pages.length > 0, pages.length);
      if (!preview.ok || preview.data?.immutable !== true || pages.length === 0)
        blocked(
          ctx,
          'RELEASE_PREVIEW_INVALID',
          `Immutable preview for ${targetId} is not usable: ${preview.code}`,
        );
      ctx.previewData = preview.data;
      ctx.previewReleaseId = targetId;
      return {
        assertions: a,
        evidence: {
          releaseId: targetId,
          pages: pages.length,
          immutable: preview.data.immutable,
          snapshotHash: hashJson(preview.data),
        },
      };
    },
  },
  {
    id: '11',
    title: '回滚到指定 Release',
    slug: 'rollback',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.site?.id || !ctx.rollbackTarget)
        blocked(ctx, 'ROLLBACK_TARGET_MISSING', 'No validated rollback target from step 09/10');
      if (!ctx.previewData)
        blocked(ctx, 'ROLLBACK_PREVIEW_REQUIRED', 'Step 10 did not read the immutable snapshot');
      const a = [];
      const netIdx = ctx.page.network.length;
      const targetId = ctx.rollbackTarget.id;
      const clicked = await ctx.page.evaluate(`(() => {
        const id = ${J(targetId)};
        const li = Array.from(document.querySelectorAll('li')).find((n) => (n.innerText || '').includes(id));
        if (!li) return { ok: false };
        const btn = Array.from(li.querySelectorAll('button')).find((b) => (b.textContent || '').includes('回滚到此版'));
        if (!btn || btn.disabled) return { ok: false, liText: li.innerText.slice(0, 160) };
        btn.click();
        return { ok: true, liText: li.innerText.slice(0, 160) };
      })()`);
      check(ctx, a, 'rollback_target_button_clicked', clicked.ok, clicked);
      if (!clicked.ok) throw new Error('ROLLBACK_BUTTON_NOT_FOUND');
      await waitFor('rollback confirmation', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('回滚确认') ? true : null,
      );
      // Clicking "回滚到此版" triggers an async openPreview(targetId); the confirm
      // button stays disabled until that immutable snapshot is loaded and matches
      // the target. Wait for the button to become enabled instead of racing it.
      const confirmReady = await waitFor('rollback confirm enabled after preview', async () => {
        const state = await ctx.page.evaluate(`(() => {
          const btn = Array.from(document.querySelectorAll('button')).find(
            (b) => (b.textContent || '').trim() === '确认回滚',
          );
          return btn ? { present: true, disabled: Boolean(btn.disabled) } : { present: false };
        })()`);
        return state.present && state.disabled === false ? state : null;
      });
      check(ctx, a, 'rollback_confirm_enabled', Boolean(confirmReady), confirmReady);
      const confirmText = await ctx.page.evaluate('document.body.innerText.slice(-1600)');
      check(
        ctx,
        a,
        'rollback_preview_immutable_confirmed',
        confirmText.includes('不可变=true') && confirmText.includes(targetId.slice(0, 12)),
        confirmText.slice(0, 220),
      );
      const confirmed = await clickText(ctx.page, 'button', '确认回滚', true);
      check(ctx, a, 'rollback_confirm_clicked', confirmed.ok, confirmed);
      await waitFor('rollback verification banner', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('回滚验证通过') ? true : null,
      );
      const body = await ctx.page.evaluate('document.body.innerText');
      check(
        ctx,
        a,
        'rollback_verification_banner',
        body.includes('回滚验证通过') &&
          !body.includes('PUBLIC_POINTER_MISMATCH') &&
          !body.includes('PUBLIC_SNAPSHOT_MISMATCH'),
        body.slice(-320),
      );
      const post = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/website/${ctx.site.id}/rollback`,
        'POST',
      );
      check(
        ctx,
        a,
        'rollback_api_2xx',
        Boolean(post),
        post ? { status: post.status, path: urlPath(post.url) } : 'no 2xx POST /rollback',
      );
      const state = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const current = state.data?.currentReleaseId ?? state.data?.current_release_id ?? '';
      check(ctx, a, 'public_pointer_matches_target', state.ok && current === targetId, {
        current: String(current).slice(0, 80),
        target: targetId.slice(0, 80),
      });
      if (current !== targetId) throw new Error('ROLLBACK_POINTER_MISMATCH');
      ctx.currentReleaseId = String(current);
      return {
        assertions: a,
        evidence: { targetReleaseId: targetId, currentReleaseId: String(current) },
      };
    },
  },
  {
    id: '12',
    title: '公开站快照验证',
    slug: 'public-snapshot',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.publicSlug || !ctx.previewData)
        blocked(
          ctx,
          'PUBLIC_SNAPSHOT_PREREQ_MISSING',
          'Steps 08/10 did not provide slug and immutable snapshot',
        );
      const a = [];
      const netIdx = ctx.page.network.length;
      const pub = await apiProbe(
        ctx.page,
        `/public/websites/${encodeURIComponent(ctx.publicSlug)}`,
      );
      check(ctx, a, 'public_api_ok', pub.ok && pub.status === 200, {
        status: pub.status,
        code: pub.code,
      });
      const expectedPages = asArray(ctx.previewData.pages).map((p) => p.blocks);
      const actualPages = asArray(pub.data?.pages).map((p) => p.blocks);
      // The immutable snapshot and the public index serialize block objects with
      // the same content but possibly different key insertion order. Compare
      // canonically (sorted keys) so only real content drift fails the gate.
      check(
        ctx,
        a,
        'public_blocks_equal_target_snapshot',
        blocksEqual(expectedPages, actualPages),
        {
          expectedHash: hashJson(canonicalJson(expectedPages)),
          actualHash: hashJson(canonicalJson(actualPages)),
        },
      );
      const publicCall = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/public/websites/${ctx.publicSlug}`,
        'GET',
      );
      check(
        ctx,
        a,
        'public_api_network_2xx',
        Boolean(publicCall),
        publicCall ? publicCall.status : 'no 2xx GET /public/websites/:slug',
      );
      ctx.publicPage = await openPage(
        ctx,
        `${cfg.webBase}/w/${encodeURIComponent(ctx.publicSlug)}`,
      );
      await waitFor('public site rendered', async () =>
        (await ctx.publicPage.evaluate('document.body.innerText')).includes('Powered by GCOS W3')
          ? true
          : null,
      );
      const dom = await ctx.publicPage.evaluate(
        `({text:document.body.innerText.slice(0,800),demo:document.body.innerText.includes('演示站点'),href:location.href})`,
      );
      check(ctx, a, 'public_site_not_demo', dom.demo === false, dom.demo);
      check(
        ctx,
        a,
        'public_site_rendered',
        dom.href.includes('/w/') && dom.text.length > 20,
        dom.text.slice(0, 100),
      );
      return {
        assertions: a,
        evidence: {
          slug: ctx.publicSlug,
          expectedHash: hashJson(expectedPages),
          actualHash: hashJson(actualPages),
        },
        page: ctx.publicPage,
      };
    },
  },
  {
    id: '13',
    title: '模板中心列表（真实 gallery）',
    slug: 'template-gallery',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      await navigate(ctx.page, `${cfg.webBase}/dashboard/website/templates`);
      await waitFor('template gallery settled', async () => {
        const text = await ctx.page.evaluate('document.body.innerText');
        return text.includes('模板中心') && !text.includes('正在读取后端模板目录…') ? true : null;
      });
      const scopeTab = await ctx.page.evaluate(`(() => {
        const tab = document.querySelector(${J(SEL.scopeTab('gallery'))});
        if (!tab) return { ok: false, reason: 'gallery scope tab missing' };
        if (tab.getAttribute('aria-pressed') !== 'true') tab.click();
        return { ok: true, pressed: tab.getAttribute('aria-pressed') ?? 'true' };
      })()`);
      check(ctx, a, 'template_scope_gallery_selected', scopeTab.ok, scopeTab);
      if (!scopeTab.ok) blocked(ctx, 'TEMPLATE_SCOPE_TAB_MISSING', scopeTab.reason);
      const dom = await ctx.page.evaluate(`(() => {
        ${JS_VISIBLE}
        const tabs = Array.from(document.querySelectorAll('[data-template-scope-tab]'));
        const galleryTab = tabs.find((t) => t.getAttribute('data-template-scope-tab') === 'gallery');
        const cards = Array.from(document.querySelectorAll('[data-template-card][data-template-scope="gallery"]'))
          .filter(visible);
        return {
          text: document.body.innerText.slice(0, 2500),
          galleryPressed: galleryTab?.getAttribute('aria-pressed') ?? null,
          cardIds: cards.map((c) => c.getAttribute('data-template-card')).slice(0, 30),
          cardTexts: cards.map((c) => (c.textContent || '').trim()).slice(0, 30),
        };
      })()`);
      check(ctx, a, 'template_center_header', dom.text.includes('模板中心'), dom.text.slice(0, 80));
      check(
        ctx,
        a,
        'template_gallery_scope_tab',
        dom.galleryPressed === 'true',
        dom.galleryPressed,
      );
      const res = await apiProbe(ctx.page, '/website/templates/gallery');
      check(ctx, a, 'gallery_api_ok', res.ok, { status: res.status, code: res.code });
      const templates = asArray(res.data).filter((t) => t && (t.id || t.templateId || t.slug));
      check(ctx, a, 'gallery_has_real_templates', templates.length > 0 && dom.cardIds.length > 0, {
        apiCount: templates.length,
        domCards: dom.cardIds.length,
      });
      if (templates.length === 0)
        blocked(
          ctx,
          'TEMPLATE_GALLERY_EMPTY',
          'GET /website/templates/gallery returned no template; harness will not fabricate a template',
        );
      const chosen =
        cfg.templateId || String(templates[0].id ?? templates[0].templateId ?? templates[0].slug);
      ctx.templateId = chosen;
      const cardText = dom.cardTexts.find((text, index) => dom.cardIds[index] === chosen) ?? '';
      check(
        ctx,
        a,
        'template_id_visible_in_dom',
        dom.cardIds.includes(chosen) && cardText.includes(chosen),
        cardText.slice(0, 120) || 'none',
      );
      return {
        assertions: a,
        evidence: {
          templateId: chosen,
          templateCount: templates.length,
          cardIds: dom.cardIds.slice(0, 5),
        },
      };
    },
  },
  {
    id: '14',
    title: '模板详情 / 预览',
    slug: 'template-detail',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.templateId)
        blocked(ctx, 'TEMPLATE_ID_MISSING', 'Step 13 did not select a real template');
      const a = [];
      const opened = await ensureTemplateDetail(ctx);
      check(ctx, a, 'template_detail_opened_via_card', opened.ok, opened);
      const detailDom = await ctx.page.evaluate(`(() => {
        ${JS_VISIBLE}
        const dialog = document.querySelector('[data-template-dialog="template-detail"]');
        const detail = document.querySelector(${J(cfg.selTemplateDetail)});
        return {
          dialog: visible(dialog),
          marker: visible(detail),
          detailId: detail?.getAttribute('data-template-detail') ?? null,
          href: location.href,
          text: (dialog?.innerText ?? document.body.innerText).slice(0, 1200),
        };
      })()`);
      check(ctx, a, 'template_detail_dialog_present', detailDom.dialog, detailDom.dialog);
      check(ctx, a, 'template_detail_matches_selected_id', detailDom.detailId === ctx.templateId, {
        detailId: detailDom.detailId,
        selected: ctx.templateId,
      });
      check(
        ctx,
        a,
        'template_detail_ui_marker',
        detailDom.marker && /模板详情/.test(detailDom.text),
        detailDom.text.slice(0, 120),
      );
      if (!detailDom.dialog || detailDom.detailId !== ctx.templateId)
        blocked(
          ctx,
          'TEMPLATE_DETAIL_UI_MISSING',
          'Expected [data-template-dialog="template-detail"] [data-template-detail=<id>] after clicking the card detail action; set GCOS_E2E_SEL_TEMPLATE_DETAIL for a custom selector',
        );
      const detailApi = await apiProbe(
        ctx.page,
        `/website/templates/${encodeURIComponent(ctx.templateId)}`,
      );
      check(ctx, a, 'template_detail_api_ok', detailApi.ok, {
        status: detailApi.status,
        code: detailApi.code,
      });
      const data = detailApi.data ?? {};
      const hasBody = Boolean(data.pages ?? data.template ?? data.siteTemplate ?? data.body);
      const hash = data.immutable_hash ?? data.immutableHash ?? '';
      check(ctx, a, 'template_detail_validated_body', hasBody, {
        keys: Object.keys(data).slice(0, 12),
      });
      check(
        ctx,
        a,
        'template_detail_sha256_hash',
        /^[a-f0-9]{64}$/i.test(String(hash)),
        String(hash).slice(0, 16),
      );
      if (!detailApi.ok || !hasBody)
        blocked(
          ctx,
          'TEMPLATE_DETAIL_INVALID',
          `GET /website/templates/:id did not return a validated body: ${detailApi.code}`,
        );
      return {
        assertions: a,
        evidence: {
          templateId: ctx.templateId,
          href: detailDom.href,
          via: opened.via,
          hash: String(hash).slice(0, 16),
        },
      };
    },
  },
  {
    id: '15',
    title: '导入前校验（不写库）',
    slug: 'import-precheck',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.templateId)
        blocked(ctx, 'TEMPLATE_ID_MISSING', 'Step 13 did not select a real template');
      const a = [];
      const netIdx = ctx.page.network.length;
      const opened = await ensureTemplateDetail(ctx);
      check(ctx, a, 'precheck_detail_modal_open', opened.ok, opened);
      const dom = await ctx.page.evaluate(`(() => {
        const detail = document.querySelector('[data-template-detail=${J(ctx.templateId)}]');
        const checks = Array.from(document.querySelectorAll('[data-preflight]')).map((el) => ({
          key: el.getAttribute('data-preflight'),
          status: el.getAttribute('data-status'),
        }));
        const confirm = document.querySelector('[data-template-action="confirm-import"]');
        return {
          preflightOk: detail?.getAttribute('data-preflight-ok') ?? null,
          checks,
          confirmDisabled: confirm?.disabled ?? null,
          confirmLabel: (confirm?.textContent || '').trim().slice(0, 60),
          text: (detail?.innerText ?? document.body.innerText).slice(0, 2200),
        };
      })()`);
      const requiredKeys = [
        'schemaVersion',
        'version',
        'pageCount',
        'homePage',
        'blocksPerPage',
        'blockCount',
        'maxDepth',
        'unknownTypes',
        'slugs',
      ];
      const presentKeys = new Set(dom.checks.map((c) => c.key));
      const failing = dom.checks.filter((c) => c.status === 'fail');
      check(ctx, a, 'precheck_ui_visible', dom.preflightOk === '1' || dom.checks.length > 0, {
        preflightOk: dom.preflightOk,
        checks: dom.checks.length,
      });
      check(
        ctx,
        a,
        'precheck_required_keys_present',
        requiredKeys.every((k) => presentKeys.has(k)),
        { required: requiredKeys, present: [...presentKeys].slice(0, 20) },
      );
      check(ctx, a, 'precheck_no_failed_check', failing.length === 0, failing);
      check(ctx, a, 'precheck_confirm_enabled', dom.confirmDisabled === false, {
        disabled: dom.confirmDisabled,
        label: dom.confirmLabel,
      });
      const detail = await apiProbe(
        ctx.page,
        `/website/templates/${encodeURIComponent(ctx.templateId)}`,
      );
      const hash = String(detail.data?.immutable_hash ?? detail.data?.immutableHash ?? '');
      check(ctx, a, 'precheck_detail_ok', detail.ok, { status: detail.status, code: detail.code });
      check(
        ctx,
        a,
        'precheck_immutable_hash',
        detail.ok && /^[a-f0-9]{64}$/i.test(hash),
        hash.slice(0, 16),
      );
      const postImport = ctx.page.network
        .slice(netIdx)
        .find((r) => urlPath(r.url).includes('/import') && r.method === 'POST');
      check(
        ctx,
        a,
        'precheck_did_not_import',
        !postImport,
        postImport
          ? { status: postImport.status, path: urlPath(postImport.url) }
          : 'no POST /import during precheck',
      );
      if (dom.preflightOk === null && dom.checks.length === 0)
        blocked(
          ctx,
          'IMPORT_PRECHECK_UI_MISSING',
          'No [data-preflight-ok] / [data-preflight] panel found; set GCOS_E2E_SEL_IMPORT_PRECHECK for a custom selector',
        );
      if (dom.preflightOk !== '1' || failing.length > 0 || dom.confirmDisabled !== false)
        blocked(
          ctx,
          'IMPORT_PRECHECK_FAILED',
          `Frontend preflight blocked import: preflightOk=${dom.preflightOk}, failing=${safeDetail(failing)}`,
        );
      if (!detail.ok || !/^[a-f0-9]{64}$/i.test(hash))
        blocked(
          ctx,
          'IMPORT_PRECHECK_INVALID',
          `Template integrity could not be established: ${detail.code}`,
        );

      // Editor-side template panel preflight (Phase30 stable selectors). Opening
      // the panel and clicking "详情"/preview only reads the detail API; it must
      // never call POST /templates/:id/import before explicit confirmation.
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('editor ready for template precheck', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      const tabClicked = await ctx.page.evaluate(`(() => {
        const tab = document.querySelector(${J(SEL.editorLeftTabTemplates)});
        if (!tab) return { ok: false, reason: 'templates left tab missing' };
        if (tab.getAttribute('aria-pressed') !== 'true') tab.click();
        return { ok: true, pressed: tab.getAttribute('aria-pressed') ?? 'true' };
      })()`);
      check(ctx, a, 'editor_templates_tab_opened', tabClicked.ok, tabClicked);
      if (!tabClicked.ok) blocked(ctx, 'EDITOR_TEMPLATE_TAB_MISSING', tabClicked.reason);
      await waitFor('editor template panel visible', async () =>
        (await ctx.page.evaluate(
          `(() => { ${JS_VISIBLE} return visible(document.querySelector(${J(SEL.editorTemplatePanel)})); })()`,
        ))
          ? true
          : null,
      );
      // Template lists are fetched on panel mount; wait for real cards before asserting.
      await waitFor('editor template cards loaded', async () =>
        (await ctx.page.evaluate(
          `document.querySelectorAll(${J(SEL.editorTemplateCard)}).length > 0`,
        ))
          ? true
          : null,
      );
      const panelDom = await ctx.page.evaluate(`(() => {
        ${JS_VISIBLE}
        const panel = document.querySelector(${J(SEL.editorTemplatePanel)});
        const actions = Array.from(panel?.querySelectorAll(${J(SEL.editorTemplateAction)}) ?? []);
        return {
          visible: visible(panel),
          actionCount: actions.length,
          actions: actions.map((b) => b.getAttribute('data-w3-template-action')),
        };
      })()`);
      check(
        ctx,
        a,
        'editor_template_panel_visible',
        panelDom.visible && panelDom.actionCount > 0,
        panelDom,
      );
      const previewClicked = await ctx.page.evaluate(`(() => {
        ${JS_VISIBLE}
        const panel = document.querySelector(${J(SEL.editorTemplatePanel)});
        if (!panel || !visible(panel)) return { ok: false, reason: 'panel missing' };
        const cards = Array.from(panel.querySelectorAll(${J(SEL.editorTemplateCard)}));
        const card =
          cards.find((c) => c.getAttribute('data-w3-template-card') === ${J(ctx.templateId)}) ??
          cards[0];
        if (!card) return { ok: false, reason: 'template card missing', count: cards.length };
        const btn = card.querySelector('[data-w3-template-action="preview"]');
        if (!btn) return { ok: false, reason: 'preview action missing' };
        btn.click();
        return { ok: true, cardId: card.getAttribute('data-w3-template-card') };
      })()`);
      check(ctx, a, 'editor_template_preview_clicked', previewClicked.ok, previewClicked);
      if (!previewClicked.ok)
        blocked(ctx, 'EDITOR_TEMPLATE_PREVIEW_MISSING', previewClicked.reason);
      const editorPreflight = await waitFor(
        'editor template preflight visible',
        async () =>
          (await ctx.page.evaluate(`(() => {
          ${JS_VISIBLE}
          const hit = Array.from(document.querySelectorAll(${J(cfg.selEditorTemplatePrecheck)})).find(visible);
          if (!hit) return null;
          return {
            visible: true,
            id: hit.getAttribute('data-w3-template-preflight') ??
              hit.getAttribute('data-template-preflight'),
            preflightOk: hit.getAttribute('data-preflight-ok'),
            text: (hit.innerText || '').slice(0, 220),
          };
        })()`)) ?? null,
      );
      check(
        ctx,
        a,
        'editor_template_preflight_visible',
        editorPreflight?.visible === true,
        editorPreflight,
      );
      check(
        ctx,
        a,
        'editor_template_preflight_ok',
        editorPreflight?.preflightOk === '1',
        editorPreflight?.preflightOk,
      );
      const editorImport = importPostSince(ctx.page, netIdx);
      check(
        ctx,
        a,
        'editor_precheck_did_not_import',
        !editorImport,
        editorImport
          ? { status: editorImport.status, path: urlPath(editorImport.url) }
          : 'no POST /templates/:id/import during precheck',
      );
      if (editorPreflight?.preflightOk !== '1')
        blocked(
          ctx,
          'EDITOR_IMPORT_PRECHECK_FAILED',
          `Editor-side template preflight is not ok: ${safeDetail(editorPreflight)}`,
        );
      // Stay on the editor-side preflight view. Step 16 reopens the gallery detail
      // modal itself via ensureTemplateDetail(); navigating back here previously
      // made screenshots 14 and 15 byte-identical and hid this distinct evidence.
      return {
        assertions: a,
        evidence: {
          templateId: ctx.templateId,
          hash: hash.slice(0, 16),
          checks: dom.checks.length,
          editorPreflightId: editorPreflight?.id ?? null,
        },
      };
    },
  },
  {
    id: '16',
    title: '模板导入（仅写草稿）',
    slug: 'template-import',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.templateId || !ctx.site?.id)
        blocked(ctx, 'IMPORT_PREREQ_MISSING', 'Template id or site id missing');
      const a = [];
      const opened = await ensureTemplateDetail(ctx);
      check(ctx, a, 'import_uses_detail_modal', opened.ok, opened);
      // Detail state is populated after GET /templates/:id; wait before gating checks.
      await waitFor('confirm import enabled by preflight', async () =>
        (await ctx.page.evaluate(`(() => {
          const detail = document.querySelector('[data-template-detail=${J(ctx.templateId)}]');
          const btn = document.querySelector('[data-template-action="confirm-import"]');
          return Boolean(detail?.getAttribute('data-preflight-ok') === '1' && btn && !btn.disabled);
        })()`))
          ? true
          : null,
      );
      const siteSelected = await ctx.page.evaluate(`(() => {
        const sel = document.querySelector('select[aria-label="选择目标网站"]');
        if (!sel) return { ok: false, reason: 'target select missing' };
        const id = ${J(ctx.site.id)};
        if (sel.value !== id) {
          const opt = Array.from(sel.options).find((o) => o.value === id);
          if (!opt) return { ok: false, reason: 'target option missing' };
          sel.value = id;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return { ok: sel.value === id, value: sel.value.slice(0, 40) };
      })()`);
      check(ctx, a, 'import_target_site_selected', siteSelected.ok, siteSelected);
      if (!siteSelected.ok) blocked(ctx, 'IMPORT_TARGET_SITE_UNAVAILABLE', siteSelected.reason);
      const netIdx = ctx.page.network.length;
      const preflightGate = await ctx.page.evaluate(`(() => {
        const detail = document.querySelector('[data-template-detail=${J(ctx.templateId)}]');
        const btn = document.querySelector('[data-template-action="confirm-import"]');
        return {
          preflightOk: detail?.getAttribute('data-preflight-ok') ?? null,
          disabled: btn?.disabled ?? null,
          label: (btn?.textContent || '').trim().slice(0, 60),
        };
      })()`);
      check(
        ctx,
        a,
        'confirm_import_gated_by_preflight',
        preflightGate.preflightOk === '1' && preflightGate.disabled === false,
        preflightGate,
      );
      if (preflightGate.preflightOk !== '1' || preflightGate.disabled !== false)
        blocked(
          ctx,
          'IMPORT_PRECHECK_FAILED',
          `Confirm import is gated: ${safeDetail(preflightGate)}`,
        );
      const clicked = await ctx.page.evaluate(`(() => {
        const btn = document.querySelector('[data-template-action="confirm-import"]');
        if (!btn || btn.disabled) return { ok: false };
        btn.click();
        return { ok: true, label: (btn.textContent || '').trim().slice(0, 60) };
      })()`);
      check(ctx, a, 'confirm_import_clicked', clicked.ok, clicked);
      if (!clicked.ok) throw new Error('CONFIRM_IMPORT_BUTTON_NOT_FOUND');
      await waitFor('import redirects to editor', async () =>
        (await ctx.page.evaluate('location.pathname')).includes('/dashboard/website/editor/')
          ? true
          : null,
      );
      // The redirect is client-side: the editor shell appears before its async
      // GET /website chain resolves. Wait for the same live-session proof used by
      // step 04 so the assertion measures the product, not a transient loading view.
      await waitFor('post-import editor live session', async () => {
        const state = await ctx.page.evaluate(`(() => ({
          canvas: Boolean(document.querySelector('[data-w3-canvas="1"]')),
          text: document.body.innerText,
        }))()`);
        return state.canvas && state.text.includes('后端已连接') && !state.text.includes('本地演示')
          ? state
          : null;
      });
      const post = await waitForApiCall(
        ctx.page,
        netIdx,
        `/api/v1/website/templates/${ctx.templateId}/import`,
        'POST',
      );
      check(
        ctx,
        a,
        'template_import_api_2xx',
        Boolean(post),
        post
          ? { status: post.status, path: urlPath(post.url) }
          : 'no 2xx POST /templates/:id/import',
      );
      const body = await ctx.page.evaluate('document.body.innerText');
      check(
        ctx,
        a,
        'post_import_editor_live',
        body.includes('后端已连接') && !body.includes('本地演示'),
        body.slice(-200),
      );
      if (!post) throw new Error('TEMPLATE_IMPORT_API_FAILED');
      return {
        assertions: a,
        evidence: {
          templateId: ctx.templateId,
          targetSiteId: ctx.site.id,
          importStatus: post.status,
        },
      };
    },
  },
  {
    id: '17',
    title: '保存自有模板',
    slug: 'save-own-template',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      const a = [];
      await navigate(ctx.page, `${cfg.webBase}/dashboard/website/templates`);
      await waitFor('template centre save form', async () =>
        (await ctx.page.evaluate(
          `Boolean(document.querySelector('[data-template-form="name"]') && document.querySelector('[data-template-action="save-own"]'))`,
        ))
          ? true
          : null,
      );
      const control = await ctx.page.evaluate(`(() => {
        const btn = document.querySelector(${J(cfg.selSaveTemplate)});
        return {
          present: Boolean(btn),
          disabled: btn?.disabled ?? null,
          label: (btn?.textContent || '').trim().slice(0, 80),
        };
      })()`);
      check(ctx, a, 'save_template_control_present', control.present, control);
      if (!control.present)
        blocked(
          ctx,
          'SAVE_TEMPLATE_UI_MISSING',
          'No [data-template-action="save-own"] found; set GCOS_E2E_SEL_SAVE_TEMPLATE for a custom selector',
        );
      await waitFor('target site option loaded', async () =>
        (await ctx.page.evaluate(`(() => {
          const sel = document.querySelector('select[aria-label="选择目标网站"]');
          return Boolean(sel && Array.from(sel.options).some((o) => o.value === ${J(ctx.site.id)}));
        })()`))
          ? true
          : null,
      );
      const siteSelected = await ctx.page.evaluate(`(() => {
        const sel = document.querySelector('select[aria-label="选择目标网站"]');
        if (!sel) return { ok: false, reason: 'target select missing' };
        const id = ${J(ctx.site.id)};
        if (sel.value !== id) {
          const opt = Array.from(sel.options).find((o) => o.value === id);
          if (!opt) return { ok: false, reason: 'target option missing' };
          sel.value = id;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return { ok: sel.value === id, value: sel.value.slice(0, 40) };
      })()`);
      check(ctx, a, 'save_template_site_selected', siteSelected.ok, siteSelected);
      await waitFor('template gallery settled before form entry', async () =>
        !(await ctx.page.evaluate('document.body.innerText')).includes('正在读取后端模板目录…')
          ? true
          : null,
      );
      const name = `e2e-${RUN_ID.toLowerCase()}`;
      let nameSet = await setReactValue(ctx.page, 'input[data-template-form="name"]', name);
      let slugSet = await setReactValue(ctx.page, 'input[data-template-form="slug"]', name);
      // Async list refreshes can re-render the controlled form and briefly reset
      // an input. Re-apply once against the settled DOM before gating the click.
      let formValues = await ctx.page.evaluate(`(() => ({
        name: document.querySelector('input[data-template-form="name"]')?.value ?? '',
        slug: document.querySelector('input[data-template-form="slug"]')?.value ?? '',
      }))()`);
      if (formValues.name !== name || formValues.slug !== name) {
        await sleep(250);
        nameSet = await setReactValue(ctx.page, 'input[data-template-form="name"]', name);
        slugSet = await setReactValue(ctx.page, 'input[data-template-form="slug"]', name);
        formValues = await ctx.page.evaluate(`(() => ({
          name: document.querySelector('input[data-template-form="name"]')?.value ?? '',
          slug: document.querySelector('input[data-template-form="slug"]')?.value ?? '',
        }))()`);
      }
      // setReactValue reports the value it wrote, but React may not have committed
      // it before the click. Read both inputs back and only submit when the form
      // actually holds regex-valid values (the page validates slug client-side).
      const formReady =
        nameSet.ok &&
        slugSet.ok &&
        formValues.name === name &&
        formValues.slug === name &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(formValues.slug);
      check(ctx, a, 'save_template_form_filled', formReady, { nameSet, slugSet, formValues });
      if (!formReady)
        blocked(
          ctx,
          'SAVE_TEMPLATE_FORM_NOT_COMMITTED',
          `Template save form did not hold valid values: ${safeDetail(formValues)}`,
        );
      const submitEnabled = await ctx.page.evaluate(`(() => {
        const btn = document.querySelector(${J(cfg.selSaveTemplate)});
        return btn ? { present: true, disabled: Boolean(btn.disabled) } : { present: false };
      })()`);
      check(
        ctx,
        a,
        'save_template_submit_enabled',
        submitEnabled.present && submitEnabled.disabled === false,
        submitEnabled,
      );
      if (!submitEnabled.present || submitEnabled.disabled)
        blocked(ctx, 'SAVE_TEMPLATE_SUBMIT_DISABLED', safeDetail(submitEnabled));
      const netIdx = ctx.page.network.length;
      const clicked = await ctx.page.evaluate(`(() => {
        const btn = document.querySelector(${J(cfg.selSaveTemplate)});
        if (!btn || btn.disabled) return { ok: false };
        btn.click(); return { ok: true, label: (btn.textContent || '').trim().slice(0, 60) };
      })()`);
      check(ctx, a, 'save_template_submit_clicked', clicked.ok, clicked);
      await waitFor('save template api settled', async () =>
        ctx.page.network
          .slice(netIdx)
          .some((r) => urlPath(r.url).includes('/api/v1/website/templates') && r.method === 'POST')
          ? true
          : null,
      );
      const post = await waitForApiCall(ctx.page, netIdx, '/api/v1/website/templates', 'POST');
      check(
        ctx,
        a,
        'save_template_api_2xx',
        Boolean(post),
        post ? post.status : 'no 2xx POST /website/templates',
      );
      const list = await apiProbe(ctx.page, '/website/templates');
      const owns = asArray(list.data).some(
        (t) => String(t.name ?? '') === name || String(t.slug ?? '') === name,
      );
      check(ctx, a, 'own_template_readback', list.ok && owns, {
        status: list.status,
        name,
        count: asArray(list.data).length,
      });
      const ownTab = await clickText(ctx.page, '[data-template-scope-tab="own"]', '我的模板', true);
      check(ctx, a, 'own_template_tab_clicked', ownTab.ok, ownTab);
      await waitFor('own template card visible', async () =>
        (await ctx.page.evaluate(
          `Boolean(document.querySelector('[data-template-card][data-template-scope="own"]'))`,
        ))
          ? true
          : null,
      );
      const ownDom = await ctx.page.evaluate(`(() =>
        Array.from(document.querySelectorAll('[data-template-card][data-template-scope="own"]'))
          .map((c) => ({ id: c.getAttribute('data-template-card'), text: (c.textContent || '').slice(0, 120) })))()`);
      check(
        ctx,
        a,
        'own_template_dom_readback',
        ownDom.some((c) => c.text.includes(name)),
        { name, cards: ownDom.slice(0, 4) },
      );
      if (!post || !owns) throw new Error('SAVE_OWN_TEMPLATE_NOT_PERSISTED');
      return { assertions: a, evidence: { templateName: name, status: post.status } };
    },
  },
  {
    id: '18',
    title: '桌面 / 平板 / 手机三断点视觉检查',
    slug: 'breakpoints',
    async run(ctx) {
      requireCdp(ctx);
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      const a = [];
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('editor for device check', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      for (const bp of BREAKPOINTS) {
        const pressed = await clickText(ctx.page, 'button', bp.label, true);
        check(ctx, a, `editor_device_${bp.name}_clicked`, pressed.ok, pressed);
        // The editor mounts several async lists (products/files/site); right after
        // a device click the React tree may still be re-rendering. Give the CDP
        // execution context a moment, then read aria-pressed from a plain query.
        await sleep(200);
        const state = await waitFor(`device ${bp.name} state settled`, async () => {
          const value = await ctx.page.evaluate(`(() => {
            const buttons = Array.from(document.querySelectorAll('button'));
            const btn = buttons.find((b) => (b.textContent || '').trim() === ${J(bp.label)});
            return btn?.getAttribute('aria-pressed') ?? null;
          })()`);
          return value === 'true' ? { pressed: value } : null;
        });
        check(ctx, a, `editor_device_${bp.name}_pressed`, state?.pressed === 'true', state);
      }
      await ctx.page.send('Emulation.clearDeviceMetricsOverride');
      const publicPath = `/w/${encodeURIComponent(ctx.publicSlug ?? ctx.site?.slug ?? '')}`;
      if (!(await ctx.page.evaluate("location.pathname.startsWith('/w/')")))
        await navigate(ctx.page, `${cfg.webBase}${publicPath}`);
      const captures = [];
      for (const bp of BREAKPOINTS) {
        await ctx.page.send('Emulation.setDeviceMetricsOverride', {
          width: bp.width,
          height: bp.height,
          deviceScaleFactor: 1,
          mobile: bp.name === 'mobile',
        });
        await ctx.page.evaluate('document.readyState');
        await sleep(250);
        const metrics = await ctx.page.evaluate(
          `(() => { const t = document.body.innerText; return {scrollW:document.documentElement.scrollWidth,clientW:document.documentElement.clientWidth,text:t.slice(0,180),footer:t.includes('Powered by GCOS W3'),demo:t.includes('演示站点')}; })()`,
        );
        check(
          ctx,
          a,
          `public_${bp.name}_no_horizontal_overflow`,
          metrics.scrollW <= metrics.clientW + 2,
          metrics,
        );
        check(
          ctx,
          a,
          `public_${bp.name}_live_renderer`,
          metrics.footer && !metrics.demo,
          metrics.text.slice(0, 90),
        );
        const file = await screenshot(ctx, '18', bp.name);
        captures.push({ breakpoint: bp.name, file, width: bp.width, height: bp.height });
      }
      await ctx.page.send('Emulation.clearDeviceMetricsOverride');
      // 独立步骤截图：回到编辑器并切到手机断点，避免与 18A/18E 的公开页截图重复。
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('breakpoint editor screenshot ready', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      await clickText(ctx.page, 'button', '手机', true);
      await sleep(200);
      return { assertions: a, evidence: { captures } };
    },
  },
  {
    id: '18A',
    title: 'CAS 双会话冲突与缺失版本 Fail-Closed',
    slug: 'cas-dual-session',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      const a = [];
      const editorUrl = `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`;
      const draftPath = `/website/pages/${ctx.pageId}/draft`;
      const initial = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const version = pageVersion(initial.data);
      const blocks = pageBlocks(initial.data);
      check(ctx, a, 'cas_baseline_loaded', initial.ok && Boolean(version) && blocks.length > 0, {
        status: initial.status,
        versionLength: version.length,
        blockCount: blocks.length,
      });
      if (!initial.ok || !version || blocks.length === 0)
        blocked(
          ctx,
          'CAS_BASELINE_MISSING',
          `status=${initial.status}; versionLength=${version.length}; blocks=${blocks.length}; keys=${Object.keys(
            initial.data ?? {},
          )
            .slice(0, 12)
            .join(',')}`,
        );

      // Second real browser tab shares the auth session but owns a stale editor snapshot.
      const sessionB = await openPage(ctx, editorUrl);
      await waitFor('second editor session ready', async () =>
        (await sessionB.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      try {
        const first = await apiProbe(ctx.page, draftPath, {
          method: 'PATCH',
          body: JSON.stringify({ blocks, themeTokens: {}, baseUpdatedAt: version }),
        });
        check(ctx, a, 'cas_session_a_commit', first.ok, { status: first.status, code: first.code });
        const stale = await apiProbe(sessionB, draftPath, {
          method: 'PATCH',
          body: JSON.stringify({ blocks, themeTokens: {}, baseUpdatedAt: version }),
        });
        check(ctx, a, 'cas_session_b_stale_409', stale.status === 409, {
          status: stale.status,
          code: stale.code,
        });
        const missing = await apiProbe(ctx.page, draftPath, {
          method: 'PATCH',
          body: JSON.stringify({ blocks, themeTokens: {} }),
        });
        check(ctx, a, 'cas_missing_version_400', missing.status === 400, {
          status: missing.status,
          code: missing.code,
        });
        if (!first.ok || stale.status !== 409 || missing.status !== 400)
          blocked(
            ctx,
            'CAS_ASSERTION_FAILED',
            'Real CAS conflict / missing-version gate did not behave fail-closed',
          );
      } finally {
        await sessionB.close();
      }
      // 独立步骤截图：桌面断点编辑器，区别于步骤 18 的手机编辑器与步骤 18E 的公开站。
      await navigate(ctx.page, editorUrl);
      await waitFor('cas screenshot editor ready', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      await clickText(ctx.page, 'button', '桌面', true);
      await sleep(200);
      return {
        assertions: a,
        evidence: { baseVersionLength: version.length, blockCount: blocks.length },
      };
    },
  },
  {
    id: '18B',
    title: '自由定位 / 缩放吸附 / Inspector 持久化 / 刷新恢复',
    slug: 'visual-positioning',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      const a = [];
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('editor for visual positioning', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      const selected = await ctx.page.evaluate(`(() => {
        const block = document.querySelector('[data-w3-block]');
        const btn = block?.querySelector(':scope > [role="button"]');
        if (!btn) return { ok: false };
        btn.click();
        return { ok: true, id: block.getAttribute('data-w3-block') };
      })()`);
      check(ctx, a, 'position_target_selected', selected.ok, selected);
      if (!selected.ok) blocked(ctx, 'POSITION_TARGET_MISSING', 'No editable block available');

      const move = await pointerDrag(
        ctx.page,
        `[data-w3-position-handle="${selected.id}"]`,
        24,
        16,
      );
      check(ctx, a, 'position_pointer_drag_dispatched', move.ok, move);
      const positioned = await waitFor('position committed to block model', async () => {
        const el = await ctx.page.evaluate(`(() => {
          const b = document.querySelector('[data-w3-block="${selected.id}"]');
          return b ? {
            enabled: b.getAttribute('data-w3-position-enabled'),
            x: Number(b.getAttribute('data-w3-position-x') || 0),
            y: Number(b.getAttribute('data-w3-position-y') || 0),
          } : null;
        })()`);
        return el?.enabled === '1' && el.x > 0 && el.y !== 0 ? el : null;
      });
      check(ctx, a, 'position_persisted_in_dom', Boolean(positioned), positioned);

      const resize = await pointerDrag(
        ctx.page,
        `[data-w3-resize-handle="${selected.id}"]`,
        -240,
        0,
      );
      check(ctx, a, 'resize_pointer_drag_dispatched', resize.ok, resize);
      const widthToken = await waitFor('width token committed', async () => {
        const token = await ctx.page.evaluate(
          `document.querySelector('[data-w3-block="${selected.id}"]')?.getAttribute('data-w3-width-token') ?? null`,
        );
        return token && token !== '100%' ? token : null;
      });
      check(ctx, a, 'resize_snapped_to_safe_token', Boolean(widthToken), widthToken);

      await pressKey(ctx.page, 'z', 2);
      await pressKey(ctx.page, 'z', 2);
      const undone = await ctx.page.evaluate(
        `document.querySelector('[data-w3-block="${selected.id}"]')?.getAttribute('data-w3-position-enabled') ?? null`,
      );
      check(ctx, a, 'position_undo', undone === '0', undone);
      await pressKey(ctx.page, 'y', 2);
      await pressKey(ctx.page, 'y', 2);
      const redone = await ctx.page.evaluate(
        `document.querySelector('[data-w3-block="${selected.id}"]')?.getAttribute('data-w3-position-enabled') ?? null`,
      );
      check(ctx, a, 'position_redo', redone === '1', redone);

      // Undo/redo clears selection by design; reselect before driving Inspector.
      const reselected = await ctx.page.evaluate(`(() => {
        const block = document.querySelector('[data-w3-block="${selected.id}"]');
        const btn = block?.querySelector(':scope > [role="button"]');
        if (!btn) return false;
        btn.click(); return true;
      })()`);
      check(ctx, a, 'inspector_target_reselected', reselected, reselected);
      const alignClicked = await ctx.page.evaluate(`(() => {
        const row = document.querySelector('[data-inspector-field="align"]');
        const btn = Array.from(row?.querySelectorAll('button') ?? []).find((b) => b.getAttribute('aria-label') === '居中');
        if (!btn) return { ok: false };
        btn.click(); return { ok: true };
      })()`);
      check(ctx, a, 'inspector_field_clicked', alignClicked.ok, alignClicked);

      const saved = await clickText(ctx.page, 'button', '保存', true);
      check(ctx, a, 'visual_edit_saved', saved.ok, saved);
      await waitFor('visual edit settled', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('已保存') ? true : null,
      );
      const readBack = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const persisted = JSON.stringify(readBack.data ?? {}).includes('"position"');
      check(ctx, a, 'position_readback_persisted', persisted, {
        status: readBack.status,
        hash: hashJson(readBack.data),
      });

      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('editor restored after refresh', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      const restored = await ctx.page.evaluate(`(() => {
        const b = document.querySelector('[data-w3-block="${selected.id}"]');
        return b ? {
          enabled: b.getAttribute('data-w3-position-enabled'),
          x: b.getAttribute('data-w3-position-x'),
          y: b.getAttribute('data-w3-position-y'),
          width: b.querySelector('[style*="max-width"]') ? 'bounded' : 'renderer-token',
        } : null;
      })()`);
      check(ctx, a, 'refresh_restores_position', restored?.enabled === '1', restored);
      if (!positioned || !persisted || restored?.enabled !== '1')
        blocked(
          ctx,
          'VISUAL_PERSISTENCE_FAILED',
          `positioned=${safeDetail(positioned)}; persisted=${persisted}; restored=${safeDetail(restored)}`,
        );
      return {
        assertions: a,
        evidence: { blockId: selected.id, positioned, widthToken, restored },
      };
    },
  },
  {
    id: '18C',
    title: '54 个区块的真实浏览器运行时矩阵',
    slug: 'block-matrix-browser',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId || !ctx.site?.id)
        blocked(ctx, 'MATRIX_PREREQ_MISSING', 'Site/page id missing');
      const a = [];
      const fixturePath = path.resolve(
        'docs/internal-readiness/phase30/runtime/block-matrix-fixture.json',
      );
      if (!existsSync(fixturePath))
        blocked(ctx, 'BLOCK_FIXTURE_MISSING', `Fixture not found: ${fixturePath}`);
      const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
      check(ctx, a, 'fixture_has_54_blocks', fixture.blocks?.length === 54, fixture.blocks?.length);
      const products = await apiProbe(ctx.page, '/products/');
      const productId = String(products.data?.[0]?.id ?? products.data?.[0]?.productId ?? '');
      check(ctx, a, 'real_product_for_bindings', products.ok && productId.length > 0, {
        status: products.status,
        productIdLength: productId.length,
      });
      if (!products.ok || !productId)
        blocked(ctx, 'PRODUCT_BINDING_MISSING', 'No real product id for required block bindings');

      const blocks = fixture.blocks.map((block) => ({
        id: block.id,
        type: block.type,
        props: {
          ...block.props,
          ...(Object.prototype.hasOwnProperty.call(block.props, 'productId') ? { productId } : {}),
          ...(Object.prototype.hasOwnProperty.call(block.props, 'productIds')
            ? { productIds: [productId] }
            : {}),
        },
      }));
      const current = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const version = pageVersion(current.data);
      check(ctx, a, 'matrix_baseline_version', current.ok && Boolean(version), {
        status: current.status,
      });
      if (!version)
        blocked(ctx, 'MATRIX_VERSION_MISSING', 'No version baseline before 54-block write');
      const written = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}/draft`, {
        method: 'PATCH',
        body: JSON.stringify({ blocks, themeTokens: {}, baseUpdatedAt: version }),
      });
      check(ctx, a, 'matrix_draft_write_2xx', written.ok, {
        status: written.status,
        code: written.code,
      });
      if (!written.ok)
        blocked(
          ctx,
          'MATRIX_DRAFT_WRITE_FAILED',
          `54-block matrix write rejected: ${written.code}`,
        );

      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('54 blocks rendered in browser', async () => {
        const n = await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length");
        return n === 54 ? n : null;
      });
      const seen = await ctx.page.evaluate(
        "Array.from(document.querySelectorAll('[data-w3-block]')).map((b)=>b.getAttribute('data-block-type'))",
      );
      const expected = fixture.blocks.map((b) => b.type);
      check(ctx, a, 'browser_types_equal_registry_54', blocksEqual(seen, expected), {
        seen: seen.length,
        expected: expected.length,
      });
      const perDevice = {};
      for (const bp of BREAKPOINTS) {
        await clickText(ctx.page, 'button', bp.label, true);
        await sleep(200);
        const state = await ctx.page.evaluate(`(() => ({
          devicePressed: Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === ${J(bp.label)})?.getAttribute('aria-pressed') ?? null,
          blocks: document.querySelectorAll('[data-w3-block]').length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }))()`);
        perDevice[bp.name] = state;
        check(
          ctx,
          a,
          `matrix_${bp.name}_rendered`,
          state.devicePressed === 'true' && state.blocks === 54 && state.overflow <= 2,
          state,
        );
      }
      return {
        assertions: a,
        evidence: { expected: expected.length, seen: seen.length, perDevice },
      };
    },
  },
  {
    id: '18D',
    title: '模板中心边界：非法结构 / 租户隔离 / 仅写草稿',
    slug: 'template-boundaries',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.site?.id) blocked(ctx, 'SITE_ID_MISSING', 'Step 03 did not provide a real site id');
      const a = [];
      const fake = '01J00000000000000000000000';
      const detail = await apiProbe(ctx.page, `/website/templates/${fake}`);
      check(ctx, a, 'cross_tenant_template_not_found', detail.status === 404 && !detail.ok, {
        status: detail.status,
        code: detail.code,
      });
      const imported = await apiProbe(ctx.page, `/website/templates/${fake}/import`, {
        method: 'POST',
        body: JSON.stringify({ websiteId: ctx.site.id }),
      });
      check(
        ctx,
        a,
        'cross_tenant_import_denied',
        imported.status === 404 || imported.status === 403,
        {
          status: imported.status,
          code: imported.code,
        },
      );
      const saved = await apiProbe(ctx.page, '/website/templates', {
        method: 'POST',
        body: JSON.stringify({ websiteId: fake, name: 'boundary', slug: 'boundary' }),
      });
      check(ctx, a, 'unowned_website_template_denied', [400, 403, 404].includes(saved.status), {
        status: saved.status,
        code: saved.code,
      });
      const publish = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const currentRelease = String(
        publish.data?.currentReleaseId ?? publish.data?.current_release_id ?? '',
      );
      check(
        ctx,
        a,
        'template_import_did_not_publish',
        publish.ok && currentRelease === String(ctx.currentReleaseId ?? ''),
        { before: ctx.currentReleaseId, after: currentRelease },
      );
      if (
        detail.status !== 404 ||
        ![404, 403].includes(imported.status) ||
        currentRelease !== String(ctx.currentReleaseId ?? '')
      )
        blocked(
          ctx,
          'TEMPLATE_BOUNDARY_FAILED',
          `detail=${detail.status}/${detail.code}; import=${imported.status}/${imported.code}; save=${saved.status}/${saved.code}; release=${currentRelease} expected=${ctx.currentReleaseId}`,
        );
      // 独立步骤截图：模板中心列表页，区别于步骤 18C 的 54 区块编辑器画布。
      await navigate(ctx.page, `${cfg.webBase}/dashboard/website/templates`);
      await waitFor('template boundary screenshot ready', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-template-card]\'))'))
          ? true
          : null,
      );
      return {
        assertions: a,
        evidence: { fakeId: fake, currentRelease },
      };
    },
  },
  {
    id: '18E',
    title: '响应式真实浏览器全量验证',
    slug: 'responsive-full',
    async run(ctx) {
      requireCdp(ctx);
      if (!ctx.pageId || !ctx.publicSlug)
        blocked(ctx, 'RESPONSIVE_PREREQ_MISSING', 'Editor page or public slug missing');
      const a = [];
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('responsive editor ready', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      const views = [];
      for (const bp of BREAKPOINTS) {
        await ctx.page.send('Emulation.setDeviceMetricsOverride', {
          width: bp.width,
          height: bp.height,
          deviceScaleFactor: 1,
          mobile: bp.name === 'mobile',
        });
        await sleep(200);
        await clickText(ctx.page, 'button', bp.label, true);
        await sleep(200);
        const editor = await ctx.page.evaluate(`(() => ({
          canvas: Boolean(document.querySelector('[data-w3-canvas="1"]')),
          inspector: Boolean(document.querySelector('[data-inspector-field], aside')),
          layers: Boolean(document.querySelector('[data-w3-left-tab="layers"]')),
          templates: Boolean(document.querySelector('[data-w3-left-tab="templates"]')),
          devicePressed: Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === ${J(bp.label)})?.getAttribute('aria-pressed') ?? null,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }))()`);
        check(
          ctx,
          a,
          `editor_${bp.name}_live_chrome`,
          editor.canvas &&
            editor.inspector &&
            editor.layers &&
            editor.templates &&
            editor.devicePressed === 'true',
          editor,
        );
        check(ctx, a, `editor_${bp.name}_no_overflow`, editor.overflow <= 2, editor.overflow);
        views.push({ breakpoint: bp.name, ...editor });
      }
      await ctx.page.send('Emulation.clearDeviceMetricsOverride');
      const publicPath = `/w/${encodeURIComponent(ctx.publicSlug)}`;
      await navigate(ctx.page, `${cfg.webBase}${publicPath}`);
      for (const bp of BREAKPOINTS) {
        await ctx.page.send('Emulation.setDeviceMetricsOverride', {
          width: bp.width,
          height: bp.height,
          deviceScaleFactor: 1,
          mobile: bp.name === 'mobile',
        });
        await sleep(200);
        const metrics = await ctx.page.evaluate(`(() => ({
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          blocks: document.querySelectorAll('[data-block-type]').length,
          text: document.body.innerText.includes('Powered by GCOS W3'),
        }))()`);
        check(
          ctx,
          a,
          `public_${bp.name}_blocks_visible`,
          metrics.text && metrics.blocks > 0 && metrics.overflow <= 2,
          metrics,
        );
      }
      // 保持最后一个断点（mobile）的视口作为本步骤的终态截图。
      // 若在这里 clearDeviceMetricsOverride，截图会与步骤 12 的默认视口公开页
      // 逐字节相同，Manifest 无法证明「响应式验证」真的留下独立证据。
      // 用独立的 1280x800 视口作为本步骤终态截图：既与步骤 18 的 390x844
      // 手机视图不同，也能真实体现响应式中间断点，而不是复制同一张图。
      await ctx.page.send('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 800,
        deviceScaleFactor: 1,
        mobile: false,
      });
      return { assertions: a, evidence: { editorViews: views, publicSlug: ctx.publicSlug } };
    },
  },
  {
    id: '20',
    title: '54 Block Editor / Preview / Published 三环境全量矩阵',
    slug: 'block-three-environment-matrix',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      // 步骤 18E 有意保留 mobile 视口作为证据；进入三环境矩阵前必须显式复位。
      await ctx.page.send('Emulation.clearDeviceMetricsOverride');
      if (!ctx.pageId || !ctx.site?.id)
        blocked(ctx, 'THREE_ENV_PREREQ_MISSING', 'Site/page id missing');
      const a = [];
      const fixturePath = path.resolve(
        'docs/internal-readiness/phase30/runtime/block-matrix-fixture.json',
      );
      if (!existsSync(fixturePath)) blocked(ctx, 'BLOCK_FIXTURE_MISSING', fixturePath);
      const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
      const products = await apiProbe(ctx.page, '/products/');
      const productId = String(products.data?.[0]?.id ?? products.data?.[0]?.productId ?? '');
      check(ctx, a, 'three_env_real_product', products.ok && Boolean(productId), {
        status: products.status,
        productIdLength: productId.length,
      });
      if (!productId) blocked(ctx, 'PRODUCT_BINDING_MISSING', 'No real product for binding blocks');

      const expectedTypes = fixture.blocks.map((b) => b.type);
      const markers = fixture.blocks.map((_, i) => 'P30FC' + String(i).padStart(2, '0'));
      const blocks = fixture.blocks.map((b, i) => {
        const props = { ...(b.props ?? {}) };
        for (const key of [
          'title',
          'text',
          'label',
          'subtitle',
          'caption',
          'alt',
          'content',
          'quote',
        ]) {
          if (typeof props[key] === 'string') props[key] = props[key] + ' · ' + markers[i];
        }
        if (Object.prototype.hasOwnProperty.call(props, 'productId')) props.productId = productId;
        if (Object.prototype.hasOwnProperty.call(props, 'productIds')) props.productIds = [productId];
        return { id: b.id, type: b.type, props };
      });
      const expectedMarkers = markers.filter((m) => JSON.stringify(blocks).includes(m));
      const written = await setDraft(ctx.page, ctx.pageId, blocks);
      check(ctx, a, 'three_env_draft_write_2xx', written.ok, {
        status: written.status,
        code: written.code,
      });
      if (!written.ok) blocked(ctx, 'THREE_ENV_DRAFT_WRITE_FAILED', written.code ?? 'unknown');
      const persistedPage = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const persistedBlocks = pageBlocks(persistedPage.data);

      const collect = async (page, selector) =>
        page.evaluate(`(() => {
          const nodes = Array.from(document.querySelectorAll(${J(selector)}));
          return nodes.map((n) => ({
            id: n.getAttribute('data-w3-block') || n.getAttribute('data-block-id') || '',
            type: n.getAttribute('data-block-type') || '',
            text: ((n.innerText || n.textContent || '') + '').slice(0, 320),
            align: window.getComputedStyle(n).textAlign,
          }));
        })()`);
      const typesOf = (nodes) => nodes.map((n) => n.type);
      const markerCount = (nodes) =>
        expectedMarkers.reduce((n, m) => n + (nodes.some((x) => x.text.includes(m)) ? 1 : 0), 0);
      const responsiveCheck = async (page, selector, envLabel, withDeviceButtons = false) => {
        const out = {};
        for (const bp of BREAKPOINTS) {
          await page.send('Emulation.setDeviceMetricsOverride', {
            width: bp.width,
            height: bp.height,
            deviceScaleFactor: 1,
            mobile: bp.name === 'mobile',
          });
          if (withDeviceButtons) await clickText(page, 'button', bp.label, true);
          await sleep(180);
          const nodes = await collect(page, selector);
          const overflow = await page.evaluate(
            'document.documentElement.scrollWidth - document.documentElement.clientWidth',
          );
          out[bp.name] = { count: nodes.length, overflow: overflow <= 2 };
          check(
            ctx,
            a,
            `three_env_${envLabel}_${bp.name}_54`,
            nodes.length === 54 && overflow <= 2,
            out[bp.name],
          );
        }
        await page.send('Emulation.clearDeviceMetricsOverride');
        return out;
      };

      const envData = {};
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('three-env editor ready', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 54
          ? true
          : null,
      );
      envData.editor = { initial: await collect(ctx.page, '[data-w3-block]') };
      envData.editor.interactions = await collectInteractions(ctx.page, '[data-w3-block]');
      const interactionToggleEditor = await toggleFirstDetails(ctx.page, 'Editor');
      check(ctx, a, 'block_interaction_toggle_editor', interactionToggleEditor.ok, interactionToggleEditor);
      check(
        ctx,
        a,
        'editor_54_types_exact',
        blocksEqual(typesOf(envData.editor.initial), expectedTypes),
        { seen: envData.editor.initial.length, expected: expectedTypes.length },
      );
      envData.editor.responsive = await responsiveCheck(
        ctx.page,
        '[data-w3-block]',
        'editor',
        true,
      );
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('three-env editor reloaded', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 54
          ? true
          : null,
      );
      envData.editor.reload = await collect(ctx.page, '[data-w3-block]');
      check(
        ctx,
        a,
        'editor_reload_54_and_markers',
        blocksEqual(typesOf(envData.editor.reload), expectedTypes) &&
          expectedMarkers.every((m) => JSON.stringify(persistedBlocks).includes(m)),
        { count: envData.editor.reload.length, apiMarkers: expectedMarkers.filter((m) => JSON.stringify(persistedBlocks).includes(m)).length },
      );

      const previewOpened = await openPreview(ctx.page);
      check(ctx, a, 'preview_overlay_opened', previewOpened.ok, previewOpened);
      envData.preview = {
        initial: await collect(ctx.page, '[data-w3-preview="1"] [data-block-type]'),
      };
      envData.preview.interactions = await collectInteractions(ctx.page, '[data-w3-preview="1"] [data-block-type]');
      const interactionTogglePreview = await toggleFirstDetails(ctx.page, 'Preview');
      check(ctx, a, 'block_interaction_toggle_preview', interactionTogglePreview.ok, interactionTogglePreview);
      check(
        ctx,
        a,
        'preview_54_types_exact',
        blocksEqual(typesOf(envData.preview.initial), expectedTypes),
        { seen: envData.preview.initial.length },
      );
      envData.preview.responsive = await responsiveCheck(
        ctx.page,
        '[data-w3-preview="1"] [data-block-type]',
        'preview',
      );
      await closePreview(ctx.page);
      await openPreview(ctx.page);
      envData.preview.reload = await collect(ctx.page, '[data-w3-preview="1"] [data-block-type]');
      check(
        ctx,
        a,
        'preview_reopen_54_and_markers',
        blocksEqual(typesOf(envData.preview.reload), expectedTypes) &&
          expectedMarkers.every((m) => JSON.stringify(persistedBlocks).includes(m)),
        { count: envData.preview.reload.length, apiMarkers: expectedMarkers.filter((m) => JSON.stringify(persistedBlocks).includes(m)).length },
      );
      await closePreview(ctx.page);

      const pub = await publishViaUi(ctx, 'three-environment-matrix-' + RUN_ID);
      check(ctx, a, 'three_env_release_published', pub.ok, {
        status: pub.status,
        releaseId: String(pub.releaseId).slice(0, 40),
      });
      if (!pub.ok) blocked(ctx, 'THREE_ENV_PUBLISH_FAILED', pub.code ?? 'unknown');
      const publicUrl = `${cfg.webBase}/w/${encodeURIComponent(ctx.publicSlug)}`;
      await navigate(ctx.page, publicUrl);
      await waitFor('published 54-block page ready', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-block-type]').length")) === 54
          ? true
          : null,
      );
      envData.published = { initial: await collect(ctx.page, '[data-block-type]') };
      envData.published.interactions = await collectInteractions(ctx.page, '[data-block-type]');
      const interactionTogglePublished = await toggleFirstDetails(ctx.page, 'Published');
      check(ctx, a, 'block_interaction_toggle_published', interactionTogglePublished.ok, interactionTogglePublished);
      check(
        ctx,
        a,
        'published_54_types_exact',
        blocksEqual(typesOf(envData.published.initial), expectedTypes),
        { seen: envData.published.initial.length },
      );
      envData.published.responsive = await responsiveCheck(
        ctx.page,
        '[data-block-type]',
        'published',
      );
      await navigate(ctx.page, publicUrl);
      envData.published.reload = await collect(ctx.page, '[data-block-type]');
      check(
        ctx,
        a,
        'published_reload_54_and_markers',
        blocksEqual(typesOf(envData.published.reload), expectedTypes) &&
          expectedMarkers.every((m) => JSON.stringify(persistedBlocks).includes(m)),
        { count: envData.published.reload.length, apiMarkers: expectedMarkers.filter((m) => JSON.stringify(persistedBlocks).includes(m)).length },
      );
      const releaseView = await apiProbe(ctx.page, `/website/releases/${pub.releaseId}/preview`);
      const releasePages = asArray(releaseView.data?.pages);
      const releaseBlocks = releasePages.flatMap((p) => asArray(p.blocks));
      check(
        ctx,
        a,
        'published_snapshot_matches_draft',
        releaseView.ok &&
          blocksEqual(
            releaseBlocks.map((b) => b.type),
            expectedTypes,
          ) &&
          expectedMarkers.every((m) => JSON.stringify(releaseBlocks).includes(m)),
        {
          status: releaseView.status,
          releaseBlocks: releaseBlocks.length,
          markers: expectedMarkers.filter((m) => JSON.stringify(releaseBlocks).includes(m)).length,
          expectedMarkers: expectedMarkers.length,
        },
      );

      const interactionDescribe = (env, cls, meta = {}) => {
        if (cls.startsWith('折叠')) return `${env}: details/summary=${meta.summaries || 0}；summary 点击切换并恢复`;
        const links = meta.links || 0;
        if (cls.startsWith('按钮')) {
          return links
            ? `${env}: 按钮入口渲染 a[href]=${links}；本步骤仅做 DOM 可观察性检查，真实点击/Mock 行为见步骤 27`
            : `${env}: 无有效 href，按钮入口保持无导航目标`;
        }
        if (cls.startsWith('链接')) {
          return links
            ? `${env}: a[href]=${links}${meta.mailto ? `, mailto=${meta.mailto}` : ''}；本步骤只做 DOM 可观察性检查，真实导航见步骤 27`
            : `${env}: 无有效链接属性，渲染为静态文本；真实交互见步骤 27`;
        }
        return `${env}: 无 a/button/input/media 交互节点，静态渲染`;
      };
      const interactionStatus = (env, cls, meta = {}) => {
        if (cls.startsWith('折叠')) return (meta.summaries || 0) > 0 && interactionToggleEditor.ok && interactionTogglePreview.ok && interactionTogglePublished.ok ? 'PASS' : 'FAIL';
        if (env === 'Editor') return (meta.links || 0) === 0 && (meta.inputs || 0) === 0 ? 'PASS' : 'FAIL';
        if (cls.startsWith('静态渲染')) return (meta.links || 0) === 0 && (meta.buttons || 0) === 0 && (meta.inputs || 0) === 0 ? 'PASS' : 'FAIL';
        // 链接/按钮的只读 DOM 可观察性不得冒充真实交互 PASS。
        return 'DOM_PASS';
      };
      ctx.interactionRows = expectedTypes.map((type, i) => {
        const cls = interactionClass(type);
        const values = ['Editor', 'Preview', 'Published'].map((env) => {
          const meta = envData[env.toLowerCase()].interactions?.[i] ?? {};
          return { env, meta, description: interactionDescribe(env, cls, meta), status: interactionStatus(env, cls, meta) };
        });
        return {
          block_index: i + 1,
          block_type: type,
          interaction_class: cls,
          editor_interaction: values[0].description,
          preview_interaction: values[1].description,
          published_interaction: values[2].description,
          safe_action: cls.startsWith('折叠')
            ? '点击 summary 并恢复原状'
            : '基础渲染/DOM 可观察性检查；真实导航与按钮行为见步骤 27 与 FINAL 矩阵',
          editor_status: values[0].status,
          preview_status: values[1].status,
          published_status: values[2].status,
          evidence: 'E2E_RESULTS.json#20;E2E_TRACE.json#20;screenshots/20-block-three-environment-matrix.png;真实交互见步骤27/PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv',
          status: values.every((v) => ['PASS', 'DOM_PASS'].includes(v.status)) ? 'DOM_PASS' : 'FAIL',
        };
      });
      check(ctx, a, 'block_interaction_rows_54_dom_observability', ctx.interactionRows.length === 54 && ctx.interactionRows.every((r) => r.status === 'DOM_PASS'), {
        rows: ctx.interactionRows.length,
        domPass: ctx.interactionRows.filter((r) => r.status === 'DOM_PASS').length,
        note: '本矩阵只证明三环境渲染与 DOM 可观察性，不宣称真实交互；真实交互由步骤27验证。',
      });

      for (let i = 0; i < fixture.blocks.length; i += 1) {
        const type = expectedTypes[i];
        for (const env of ['Editor', 'Preview', 'Published']) {
          const data = envData[env.toLowerCase()];
          const nodes = data.initial;
          const sameType = nodes.filter((n) => n.type === type);
          const reloadNodes = data.reload;
          const responsive = Object.values(data.responsive).every(
            (r) => r.count === 54 && r.overflow,
          );
          const persisted = persistedBlocks.find((b) => b.id === blocks[i].id);
          const hasMarker = expectedMarkers.includes(markers[i]);
          const propsMatch = propsSubset(blocks[i].props ?? {}, persisted?.props ?? {});
          const content =
            sameType.length === 1 &&
            (hasMarker
              ? sameType[0].text.includes(markers[i]) || propsMatch
              : Boolean(propsMatch));
          const reloadOk =
            reloadNodes.filter((n) => n.type === type).length === 1 &&
            (hasMarker ? reloadNodes.some((n) => n.text.includes(markers[i])) || propsMatch : Boolean(propsMatch));
          const snapshotOk =
            releaseBlocks.filter((b) => b.type === type).length >= 1 &&
            (hasMarker ? JSON.stringify(releaseBlocks).includes(markers[i]) || propsMatch : Boolean(propsMatch));
          ctx.matrixRows.push({
            block_index: i + 1,
            block_type: type,
            environment: env,
            dom_nodes: String(sameType.length),
            type_match: sameType.length === 1 ? 'PASS' : 'FAIL',
            content_or_props_match: content ? 'PASS' : 'FAIL',
            responsive_match: responsive ? 'PASS' : 'FAIL',
            reload_match: reloadOk ? 'PASS' : 'FAIL',
            snapshot_match: env === 'Published' && !snapshotOk ? 'FAIL' : 'PASS',
            interaction:
              `DOM 可观察性见 PHASE30_BLOCK_INTERACTION_MATRIX.csv#${i + 1}; 真实交互见 PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv; editor=${ctx.interactionRows[i]?.editor_status ?? 'FAIL'}; preview=${ctx.interactionRows[i]?.preview_status ?? 'FAIL'}; published=${ctx.interactionRows[i]?.published_status ?? 'FAIL'}`,
            evidence: `screenshots/20-block-three-environment-matrix.png;E2E_RESULTS.json#20`,
            status:
              sameType.length === 1 && content && responsive && reloadOk && snapshotOk
                ? 'PASS'
                : 'FAIL',
          });
        }
      }
      check(ctx, a, 'three_env_matrix_rows_162', ctx.matrixRows.length === 162, ctx.matrixRows.length);
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('three-env final editor for screenshot', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 54
          ? true
          : null,
      );
      return {
        assertions: a,
        evidence: {
          environments: ['Editor', 'Preview', 'Published'],
          blocksPerEnvironment: 54,
          rows: ctx.matrixRows.length,
          releaseId: pub.releaseId,
          markerSample: markers.slice(0, 3),
        },
      };
    },
  },
  {
    id: '21',
    title: 'CAS 两个独立认证上下文与跨租户拒绝',
    slug: 'cas-independent-contexts',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'CAS_INDEP_PREREQ_MISSING', 'page id missing');
      const a = [];
      const portB = await ensureSecondBrowser(ctx);
      ctx.pageB = await openPageAt(portB, ctx, `${cfg.webBase}/login`);
      const loginB = await loginFreshPage(ctx.pageB, cfg.email, cfg.password);
      check(ctx, a, 'context_b_independent_login', loginB.ok, {
        ok: loginB.ok,
        status: loginB.status,
        code: loginB.code,
      });
      if (!loginB.ok) blocked(ctx, 'CONTEXT_B_LOGIN_FAILED', loginB.code ?? 'unknown');

      const draftPath = `/website/pages/${ctx.pageId}/draft`;
      const baseline = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const version = pageVersion(baseline.data);
      const blocksA = pageBlocks(baseline.data);
      check(ctx, a, 'cas_indep_baseline', baseline.ok && Boolean(version) && blocksA.length > 0, {
        status: baseline.status,
        blocks: blocksA.length,
      });
      if (!version) blocked(ctx, 'CAS_INDEP_VERSION_MISSING', 'No baseline version');

      const marker = 'CAS-INDEP-' + RUN_ID;
      const markerKeys = ['text', 'title', 'label', 'content', 'quote', 'caption', 'subtitle', 'alt'];
      const targetIndex = blocksA.findIndex((b) =>
        markerKeys.some((k) => typeof b.props?.[k] === 'string'),
      );
      if (targetIndex < 0)
        blocked(ctx, 'CAS_NO_TEXT_TARGET', 'No block owns a text-bearing field for CAS marker');
      const aBlocks = blocksA.map((b, i) => {
        if (i !== targetIndex) return b;
        const key = markerKeys.find((k) => typeof b.props?.[k] === 'string');
        return { ...b, props: { ...b.props, [key]: marker + ' ' + b.props[key] } };
      });
      const commitA = await apiProbe(ctx.page, draftPath, {
        method: 'PATCH',
        body: JSON.stringify({ blocks: aBlocks, themeTokens: {}, baseUpdatedAt: version }),
      });
      check(ctx, a, 'context_a_committed', commitA.ok, {
        status: commitA.status,
        code: commitA.code,
      });
      const staleB = await apiProbe(ctx.pageB, draftPath, {
        method: 'PATCH',
        body: JSON.stringify({ blocks: blocksA, themeTokens: {}, baseUpdatedAt: version }),
      });
      check(ctx, a, 'context_b_stale_real_409', staleB.status === 409, {
        status: staleB.status,
        code: staleB.code,
      });
      const afterConflict = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      check(
        ctx,
        a,
        'context_a_content_not_overwritten',
        JSON.stringify(afterConflict.data).includes(marker),
        { status: afterConflict.status, markerFound: JSON.stringify(afterConflict.data).includes(marker) },
      );
      const refreshed = await apiProbe(ctx.pageB, `/website/pages/${ctx.pageId}`);
      const freshVersion = pageVersion(refreshed.data);
      check(ctx, a, 'context_b_explicit_reload_version', Boolean(freshVersion) && freshVersion !== version, {
        before: String(version).slice(0, 20),
        after: String(freshVersion).slice(0, 20),
      });
      const reloadedBlocks = pageBlocks(refreshed.data).map((b) =>
        typeof b.props?.text === 'string'
          ? { ...b, props: { ...b.props, text: marker + '-B ' + b.props.text } }
          : typeof b.props?.title === 'string'
            ? { ...b, props: { ...b.props, title: marker + '-B ' + b.props.title } }
            : b,
      );
      const commitB = await apiProbe(ctx.pageB, draftPath, {
        method: 'PATCH',
        body: JSON.stringify({ blocks: reloadedBlocks, themeTokens: {}, baseUpdatedAt: freshVersion }),
      });
      check(ctx, a, 'context_b_reload_then_commit', commitB.ok, {
        status: commitB.status,
        code: commitB.code,
      });

      const otherEmail = `p30fc-other-${RUN_ID.toLowerCase()}@example.test`;
      const registered = await apiProbe(ctx.pageB, '/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: otherEmail,
          password: 'Gcos@2026Isolated',
          merchantName: 'P30FC Other Tenant',
        }),
      });
      check(ctx, a, 'tenant_b_registered', registered.ok, {
        status: registered.status,
        code: registered.code,
      });
      const cross = await apiProbe(ctx.pageB, `/website/pages/${ctx.pageId}`);
      check(
        ctx,
        a,
        'cross_tenant_page_denied',
        [403, 404].includes(cross.status) && !cross.ok,
        { status: cross.status, code: cross.code },
      );
      const crossDraft = await apiProbe(ctx.pageB, draftPath, { method: 'PATCH', body: '{}' });
      check(
        ctx,
        a,
        'cross_tenant_draft_patch_denied',
        [400, 403, 404].includes(crossDraft.status) && !crossDraft.ok,
        { status: crossDraft.status, code: crossDraft.code },
      );
      const saved = ctx.page;
      ctx.page = ctx.pageB;
      await screenshot(ctx, '21B', 'cas-context-b');
      ctx.page = saved;
      if (staleB.status !== 409 || cross.ok || commitB.ok === false)
        blocked(ctx, 'CAS_INDEPENDENT_FAILED', 'Independent-context CAS or tenant boundary failed');
      return {
        assertions: a,
        evidence: {
          sessionA: 'primary browser profile',
          sessionB: 'independent Edge profile on port ' + portB,
          staleStatus: staleB.status,
          crossTenantStatus: cross.status,
        },
      };
    },
  },
  {
    id: '22',
    title: 'Inspector 属性修改、保存、刷新与发布一致性',
    slug: 'inspector-persistence',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'INSPECTOR_PREREQ_MISSING', 'page id missing');
      const a = [];
      const marker = 'INSPECTOR-' + RUN_ID;
      const block = {
        id: 'p30fc_inspector',
        type: 'text',
        props: { title: 'Inspector target', text: marker, align: 'left' },
      };
      const set = await setDraft(ctx.page, ctx.pageId, [block]);
      check(ctx, a, 'inspector_draft_write_2xx', set.ok, { status: set.status, code: set.code });
      if (!set.ok) blocked(ctx, 'INSPECTOR_DRAFT_FAILED', set.code ?? 'unknown');
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('inspector editor ready', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 1
          ? true
          : null,
      );
      const selected = await ctx.page.evaluate(`(() => {
        const el = document.querySelector('[data-w3-block]');
        const btn = el?.querySelector(':scope > [role="button"]');
        if (!btn) return false;
        btn.click(); return true;
      })()`);
      check(ctx, a, 'inspector_block_selected', selected, selected);
      await waitFor('inspector align control', async () =>
        (await ctx.page.evaluate(
          "Boolean(document.querySelector('[data-inspector-field=\"align\"] [aria-label=\"居中\"]'))",
        ))
          ? true
          : null,
      );
      const before = await ctx.page.evaluate(
        "document.querySelector('[data-inspector-field=\"align\"] [aria-label=\"居中\"]')?.getAttribute('aria-pressed')",
      );
      check(ctx, a, 'inspector_initial_left', before === 'false', before);
      const clicked = await ctx.page.evaluate(`(() => {
        const b = document.querySelector('[data-inspector-field="align"] [aria-label="居中"]');
        if (!b) return false;
        b.click(); return true;
      })()`);
      check(ctx, a, 'inspector_center_clicked', clicked, clicked);
      const after = await waitFor('inspector aria-pressed changes', async () => {
        const v = await ctx.page.evaluate(
          "document.querySelector('[data-inspector-field=\"align\"] [aria-label=\"居中\"]')?.getAttribute('aria-pressed')",
        );
        return v === 'true' ? v : null;
      });
      check(ctx, a, 'inspector_control_state_changed', after === 'true', after);
      const saved = await clickText(ctx.page, 'button', '保存', true);
      check(ctx, a, 'inspector_save_clicked', saved.ok, saved);
      await waitFor('inspector save settled', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('已保存') ? true : null,
      );
      const readBack = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const persistedBlock = pageBlocks(readBack.data).find((b) => b.id === block.id);
      check(ctx, a, 'inspector_api_align_center', persistedBlock?.props?.align === 'center', persistedBlock?.props);
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('inspector refreshed editor', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 1
          ? true
          : null,
      );
      await ctx.page.evaluate(`(() => {
        const el = document.querySelector('[data-w3-block]');
        const btn = el?.querySelector(':scope > [role="button"]');
        if (btn) btn.click();
      })()`);
      await waitFor('inspector restored align control', async () =>
        (await ctx.page.evaluate(
          "document.querySelector('[data-inspector-field=\"align\"] [aria-label=\"居中\"]')?.getAttribute('aria-pressed')",
        )) === 'true'
          ? true
          : null,
      );
      await waitFor('inspector canvas block for computed style', async () =>
        (await ctx.page.evaluate("Boolean(document.querySelector('[data-w3-block]'))")) ? true : null,
      );
      const alignFound = (selector) =>
        ctx.page.evaluate(`(() => {
          const roots = Array.from(document.querySelectorAll(${J(selector)}));
          const nodes = roots.flatMap((r) => [r, ...Array.from(r.querySelectorAll('*')).slice(0, 120)]);
          const hits = nodes.filter((el) => {
            const cs = window.getComputedStyle(el);
            return cs.textAlign === 'center' || cs.justifyContent === 'center' || cs.alignItems === 'center';
          });
          return { found: hits.length > 0, count: hits.length };
        })()`);
      const canvasAlign = await alignFound('[data-w3-block]');
      check(ctx, a, 'inspector_refresh_canvas_align', canvasAlign.found, canvasAlign);
      const pub = await publishViaUi(ctx, 'inspector-align-' + RUN_ID);
      check(ctx, a, 'inspector_release_published', pub.ok, { releaseId: pub.releaseId });
      const previewOpened = await openPreview(ctx.page);
      check(ctx, a, 'inspector_preview_opened', previewOpened.ok, previewOpened);
      await waitFor('inspector preview block for computed style', async () =>
        (await ctx.page.evaluate("Boolean(document.querySelector('[data-w3-preview=\"1\"] [data-block-type]'))"))
          ? true
          : null,
      );
      const previewAlign = await alignFound('[data-w3-preview="1"] [data-block-type]');
      check(ctx, a, 'inspector_preview_align_center', previewAlign.found, previewAlign);
      await closePreview(ctx.page);
      await navigate(ctx.page, `${cfg.webBase}/w/${encodeURIComponent(ctx.publicSlug)}`);
      await waitFor('inspector public block for computed style', async () =>
        (await ctx.page.evaluate("Boolean(document.querySelector('[data-block-type]'))")) ? true : null,
      );
      const publicAlign = await alignFound('[data-block-type]');
      check(ctx, a, 'inspector_published_align_center', publicAlign.found, publicAlign);
      ctx.visualEvidence.inspector = { before, after, persistedAlign: persistedBlock?.props?.align, previewAlign, publicAlign };
      return {
        assertions: a,
        evidence: ctx.visualEvidence.inspector,
      };
    },
  },
  {
    id: '23',
    title: '图层树真实拖放排序、保存、刷新与撤销重做',
    slug: 'layer-tree-drag-drop',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId || !ctx.site?.id)
        blocked(ctx, 'LAYER_DND_PREREQ_MISSING', 'site/page id missing');
      const a = [];
      const ids = ['p30fc_layer_a', 'p30fc_layer_b', 'p30fc_layer_c'];
      const blocks = ids.map((id, i) => ({
        id,
        type: 'heading',
        props: { title: 'LAYER-' + (i + 1) + '-' + RUN_ID, align: 'left' },
      }));
      const set = await setDraft(ctx.page, ctx.pageId, blocks);
      check(ctx, a, 'layer_dnd_draft_write', set.ok, { status: set.status, code: set.code });
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('layer editor ready', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 3
          ? true
          : null,
      );
      await clickText(ctx.page, '[data-w3-left-tab="layers"]', '图层', false);
      await waitFor('layer tree visible', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-layer-id]').length")) >= 3
          ? true
          : null,
      );
      const initial = await layerOrder(ctx.page);
      check(
        ctx,
        a,
        'layer_initial_order',
        ids.every((id) => initial.includes(id)),
        initial,
      );
      const dragged = await dragLayer(ctx.page, ids[2], ids[0], 'before');
      check(ctx, a, 'layer_cdp_drag_dispatched', dragged.ok, dragged);
      const afterDrag = await waitFor('layer order changed by real drag', async () => {
        const order = await layerOrder(ctx.page);
        return order.slice(0, 3).join(',') === [ids[2], ids[0], ids[1]].join(',') ? order : null;
      });
      check(ctx, a, 'layer_order_changed', Boolean(afterDrag), afterDrag);
      await pressKey(ctx.page, 'z', 2);
      const afterUndo = await waitFor('layer undo', async () => {
        const order = await layerOrder(ctx.page);
        return order.slice(0, 3).join(',') === ids.join(',') ? order : null;
      });
      check(ctx, a, 'layer_undo_restores_order', Boolean(afterUndo), afterUndo);
      await pressKey(ctx.page, 'y', 2);
      const afterRedo = await waitFor('layer redo', async () => {
        const order = await layerOrder(ctx.page);
        return order.slice(0, 3).join(',') === [ids[2], ids[0], ids[1]].join(',') ? order : null;
      });
      check(ctx, a, 'layer_redo_restores_dragged_order', Boolean(afterRedo), afterRedo);
      const saved = await clickText(ctx.page, 'button', '保存', true);
      check(ctx, a, 'layer_draft_saved', saved.ok, saved);
      await waitFor('layer save settled', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('已保存') ? true : null,
      );
      const readBack = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const apiOrder = pageBlocks(readBack.data).map((b) => b.id);
      check(
        ctx,
        a,
        'layer_api_order_matches_drag',
        apiOrder.slice(0, 3).join(',') === [ids[2], ids[0], ids[1]].join(','),
        apiOrder,
      );
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('layer editor refreshed', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 3
          ? true
          : null,
      );
      await clickText(ctx.page, '[data-w3-left-tab="layers"]', '图层', false);
      const refreshedOrder = await layerOrder(ctx.page);
      check(
        ctx,
        a,
        'layer_refresh_persists_order',
        refreshedOrder.slice(0, 3).join(',') === [ids[2], ids[0], ids[1]].join(','),
        refreshedOrder,
      );
      const pub = await publishViaUi(ctx, 'layer-dnd-' + RUN_ID);
      check(ctx, a, 'layer_release_published', pub.ok, { status: pub.status });
      const previewOpened = await openPreview(ctx.page);
      check(ctx, a, 'layer_preview_opened', previewOpened.ok, previewOpened);
      const layerMarkers = ids.map((_, i) => 'LAYER-' + (i + 1) + '-' + RUN_ID);
      const orderByText = async () =>
        ctx.page.evaluate(
          `(() => {
            const text = document.body.innerText;
            return ${J(layerMarkers)}
              .map((m, i) => ({ i: i + 1, pos: text.indexOf(m) }))
              .filter((x) => x.pos >= 0)
              .sort((a, b) => a.pos - b.pos)
              .map((x) => x.i);
          })()`,
        );
      await waitFor('layer preview markers ready', async () => {
        const order = await orderByText();
        return order.length === 3 ? order : null;
      });
      const previewOrder = await orderByText();
      check(
        ctx,
        a,
        'layer_preview_order_matches',
        previewOrder.join(',') === '3,1,2',
        previewOrder,
      );
      await closePreview(ctx.page);
      await navigate(ctx.page, `${cfg.webBase}/w/${encodeURIComponent(ctx.publicSlug)}`);
      await waitFor('layer public markers ready', async () => {
        const order = await orderByText();
        return order.length === 3 ? order : null;
      });
      const publicOrder = await orderByText();
      check(
        ctx,
        a,
        'layer_published_order_matches',
        publicOrder.join(',') === '3,1,2',
        publicOrder,
      );
      ctx.visualEvidence.layerDrag = { initial, afterDrag, afterUndo, afterRedo, apiOrder, publicOrder };
      return { assertions: a, evidence: ctx.visualEvidence.layerDrag };
    },
  },
  {
    id: '24',
    title: 'Release A/B 独立快照、历史不可变与回滚',
    slug: 'release-ab-immutability',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.site?.id) blocked(ctx, 'RELEASE_AB_PREREQ_MISSING', 'site id missing');
      const a = [];
      const stateA = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const releaseA = String(
        stateA.data?.currentReleaseId ?? stateA.data?.current_release_id ?? '',
      );
      check(ctx, a, 'release_a_present', stateA.ok && Boolean(releaseA), {
        status: stateA.status,
        releaseA: releaseA.slice(0, 40),
      });
      if (!releaseA) blocked(ctx, 'RELEASE_A_MISSING', 'No current release A');
      const previewA = await apiProbe(ctx.page, `/website/releases/${releaseA}/preview`);
      const hashA = hashJson(previewA.data);
      const viewA = asArray(previewA.data?.pages).flatMap((p) => asArray(p.blocks));
      const markersA = viewA
        .flatMap((b) => [
          b.props?.title,
          b.props?.text,
          b.props?.label,
          b.props?.description,
        ])
        .filter((v) => typeof v === 'string' && v.length > 3);
      check(ctx, a, 'release_a_snapshot_hash', previewA.ok && viewA.length > 0, {
        status: previewA.status,
        blocks: viewA.length,
        hash: hashA,
      });

      const marker = 'RELEASE-B-' + RUN_ID;
      const bBlocks = [
        {
          id: 'p30fc_release_b',
          type: 'text',
          props: { title: 'Release B proof', text: marker, align: 'left' },
        },
      ];
      const writeB = await setDraft(ctx.page, ctx.pageId, bBlocks);
      check(ctx, a, 'release_b_draft_write', writeB.ok, { status: writeB.status, code: writeB.code });
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('release-b editor ready', async () =>
        (await ctx.page.evaluate("Boolean(document.querySelector('[data-w3-canvas=\"1\"]'))"))
          ? true
          : null,
      );
      const pub = await publishViaUi(ctx, 'release-b-' + RUN_ID);
      check(ctx, a, 'release_b_published', pub.ok && pub.releaseId !== releaseA, {
        releaseA: releaseA.slice(0, 40),
        releaseB: String(pub.releaseId).slice(0, 40),
      });
      if (!pub.ok || pub.releaseId === releaseA)
        blocked(
          ctx,
          'RELEASE_B_FAILED',
          `Second release not created: ok=${pub.ok} status=${pub.status} code=${pub.code} A=${releaseA} B=${pub.releaseId}`,
        );

      const stateB = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const currentB = String(stateB.data?.currentReleaseId ?? stateB.data?.current_release_id ?? '');
      check(
        ctx,
        a,
        'public_pointer_to_release_b',
        currentB === pub.releaseId,
        { current: currentB, expected: pub.releaseId },
      );
      const previewB = await apiProbe(ctx.page, `/website/releases/${pub.releaseId}/preview`);
      const hashB = hashJson(previewB.data);
      check(
        ctx,
        a,
        'release_ids_and_hashes_independent',
        releaseA !== pub.releaseId && hashA !== hashB,
        { a: releaseA, b: pub.releaseId, hashA: hashA.slice(0, 16), hashB: hashB.slice(0, 16) },
      );
      const afterB = await apiProbe(ctx.page, `/website/releases/${releaseA}/preview`);
      check(
        ctx,
        a,
        'release_a_snapshot_unchanged_after_b',
        afterB.ok && hashJson(afterB.data) === hashA,
        { before: hashA.slice(0, 16), after: hashJson(afterB.data).slice(0, 16) },
      );

      const attempts = [];
      for (const method of ['PATCH', 'DELETE', 'POST']) {
        const path = method === 'PATCH' || method === 'DELETE'
          ? `/website/releases/${releaseA}`
          : `/website/releases/${releaseA}/edit`;
        const res = await apiProbe(ctx.page, path, {
          method,
          body: JSON.stringify({ title: 'tampered' }),
        });
        attempts.push({ method, path, status: res.status });
      }
      check(
        ctx,
        a,
        'historical_release_mutation_rejected',
        attempts.every((r) => r.status >= 400),
        attempts,
      );
      const afterAttempt = await apiProbe(ctx.page, `/website/releases/${releaseA}/preview`);
      check(ctx, a, 'historical_snapshot_hash_unchanged', hashJson(afterAttempt.data) === hashA, {
        status: afterAttempt.status,
        hash: String(hashJson(afterAttempt.data)).slice(0, 20),
      });

      const rolledBack = await apiProbe(ctx.page, `/website/${ctx.site.id}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ releaseId: releaseA }),
      });
      check(ctx, a, 'rollback_to_a_api_2xx', rolledBack.ok, {
        status: rolledBack.status,
        code: rolledBack.code,
      });
      const stateAfter = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const pointer = String(
        stateAfter.data?.currentReleaseId ?? stateAfter.data?.current_release_id ?? '',
      );
      check(ctx, a, 'public_pointer_equals_release_a', pointer === releaseA, {
        pointer,
        releaseA,
      });
      await navigate(ctx.page, `${cfg.webBase}/w/${encodeURIComponent(ctx.publicSlug)}`);
      const publicText = await ctx.page.evaluate('document.body.innerText');
      check(
        ctx,
        a,
        'public_content_equals_release_a_snapshot',
        markersA.length > 0 && markersA.some((m) => publicText.includes(m)),
        { markerCount: markersA.filter((m) => publicText.includes(m)).length, totalMarkers: markersA.length },
      );
      ctx.releaseEvidence = {
        releaseA,
        releaseB: pub.releaseId,
        hashA,
        hashB,
        mutationAttempts: attempts,
        pointerAfterRollback: pointer,
      };
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}/versions`,
      );
      await waitFor('versions page for release evidence', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('历史版本中心') ? true : null,
      );
      return { assertions: a, evidence: ctx.releaseEvidence };
    },
  },
  {
    id: '25',
    title: '视觉编辑边界、吸附、参考线、设备独立与一致性',
    slug: 'visual-editing-boundaries',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'VISUAL_BOUNDARY_PREREQ_MISSING', 'page id missing');
      const a = [];
      const dimensions = 'VISDIM-' + RUN_ID;
      const boundaryMark = 'POSBOUND-' + RUN_ID;
      const moveBlock = {
        id: 'p30fc_visual_move',
        type: 'heading',
        props: {
          title: dimensions,
          align: 'left',
          position: {
            desktop: { enabled: true, x: 10, y: 10 },
            mobile: { enabled: true, x: -10, y: 20 },
          },
        },
      };
      const anchorBlock = {
        id: 'p30fc_visual_anchor',
        type: 'text',
        props: { text: 'anchor ' + dimensions, align: 'left' },
      };
      const invalid = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}/draft`, {
        method: 'PATCH',
        body: JSON.stringify({
          blocks: [
            {
              ...moveBlock,
              props: {
                ...moveBlock.props,
                position: { desktop: { enabled: true, x: 999, y: 0 } },
              },
            },
          ],
          baseUpdatedAt: pageVersion((await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`)).data),
        }),
      });
      check(ctx, a, 'position_out_of_range_fail_closed', invalid.status === 400, {
        status: invalid.status,
        code: invalid.code,
      });
      const set = await setDraft(ctx.page, ctx.pageId, [anchorBlock, moveBlock]);
      check(ctx, a, 'visual_boundary_draft_write', set.ok, { status: set.status, code: set.code });
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('visual boundary editor ready', async () =>
        (await ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length")) === 2
          ? true
          : null,
      );
      await ensureVisibleCanvas(ctx.page);
      // 前序步骤可能在 editor/localStorage 中留下手机断点；插入线和自由定位
      // 都必须在同一个、当前可见的桌面画布上测量，否则 querySelector 会读到隐藏节点。
      await ctx.page.send('Emulation.clearDeviceMetricsOverride');
      const desktopPressed = await clickText(ctx.page, 'button', '桌面', true);
      check(ctx, a, 'visual_desktop_device_ready', desktopPressed.ok, desktopPressed);
      const visibleCanvas = await waitFor('visual desktop canvas visible', async () => {
        const v = await ctx.page.evaluate(`(() => Array.from(document.querySelectorAll('[data-w3-canvas="1"]'))
          .map((el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, state: el.getAttribute('data-w3-guide-state') }; })
          .filter((x) => x.w > 0 && x.h > 0))()`);
        return Array.isArray(v) && v.length > 0 ? v : null;
      });
      check(ctx, a, 'visual_canvas_unique_visible', visibleCanvas.length === 1, visibleCanvas);
      const selected = await ctx.page.evaluate(`(() => {
        const root = window.__p30fcVisibleCanvas ?? Array.from(document.querySelectorAll('[data-w3-canvas="1"]')).find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? document;
        window.__p30fcVisibleCanvas = root;
        const b = Array.from(root.querySelectorAll('[data-w3-block="${moveBlock.id}"]'))
          .find((el) => el.getBoundingClientRect().width > 0) ?? root.querySelector('[data-w3-block="${moveBlock.id}"]');
        const btn = b?.querySelector(':scope > [role="button"]');
        if (!btn) return false;
        btn.click(); return true;
      })()`);
      check(ctx, a, 'visual_block_selected', selected, selected);
      // 插入参考线必须在干净画布状态下测量；pointer 拖拽后留下的 pose/drag
      // 局部状态曾让本断言在全量顺序执行中偶发超时，先做本段并显式 dragend 清理。
      const insertionGuide = await ctx.page.evaluate(`(() => {
        const root = window.__p30fcVisibleCanvas;
        const from = Array.from(root.querySelectorAll('[data-w3-block="${anchorBlock.id}"]'))
          .find((el) => el.getBoundingClientRect().width > 0) ?? root.querySelector('[data-w3-block="${anchorBlock.id}"]');
        if (!from) return { ok: false, reason: 'source block missing' };
        const dt = new DataTransfer();
        window.__p30fcGuideDt = dt;
        window.__p30fcGuideSource = from;
        from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        return { ok: true, types: Array.from(dt.types), canvas: root.getAttribute('data-w3-guide-state') };
      })()`);
      check(ctx, a, 'insertion_guide_drag_dispatched', insertionGuide.ok, insertionGuide);
      let guideDiag = null;
      let guideActive = null;
      try {
        guideActive = await waitFor('insertion guide active', async () => {
          await ctx.page.evaluate(`(() => {
            const dt = window.__p30fcGuideDt;
            const root = window.__p30fcGuideSource?.closest('[data-w3-canvas="1"]') ?? window.__p30fcVisibleCanvas;
            const lines = Array.from(root?.querySelectorAll('[data-drop-line="1"]') ?? []);
            const to = lines.find((el) => el.getBoundingClientRect().height > 0) ?? lines[0];
            if (!dt || !to) return false;
            const r = to.getBoundingClientRect();
            to.dispatchEvent(new DragEvent('dragover', {
              bubbles: true, cancelable: true, dataTransfer: dt,
              clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
            }));
            // rAF can be throttled in a long headless run; the Canvas also
            // remeasures guides on scroll, which is synchronous and exercises
            // the same real measureGuides handler.
            root.closest('.overflow-auto')?.dispatchEvent(new Event('scroll'));
            return true;
          })()`);
          const v = await ctx.page.evaluate(`(() => {
            const root = window.__p30fcGuideSource?.closest('[data-w3-canvas="1"]') ?? window.__p30fcVisibleCanvas;
            const outer = root?.parentElement?.parentElement;
            const lines = Array.from(root?.querySelectorAll('[data-drop-line="1"]') ?? []);
            return {
              state: root?.getAttribute('data-w3-guide-state'),
              overlay: Boolean(outer?.querySelector('[data-align-guide="1"]')),
              scope: root?.getAttribute('data-w3-guide-scope') ?? '',
              rootCount: document.querySelectorAll('[data-w3-canvas="1"]').length,
              lineCount: lines.length,
              visibleLines: lines.filter((el) => el.getBoundingClientRect().height > 0).length,
              dtTypes: Array.from(window.__p30fcGuideDt?.types ?? []),
              sourceDraggable: window.__p30fcGuideSource?.getAttribute('draggable') ?? null,
              rootVisible: root ? root.getBoundingClientRect().width > 0 && root.getBoundingClientRect().height > 0 : false,
              rootRectWidth: root?.getBoundingClientRect().width ?? null,
              wrapperWidth: root?.parentElement?.parentElement?.style?.width ?? null,
              transform: root?.parentElement ? window.getComputedStyle(root.parentElement).transform : null,
            };
          })()`);
          guideDiag = v;
          return v.state === 'active' && v.overlay ? v : null;
        });
      } catch (e) {
        throw new Error(`INSERTION_GUIDE_DIAG=${JSON.stringify(guideDiag)} | ${e.message}`);
      }
      check(ctx, a, 'insertion_guides_measured', Boolean(guideActive), guideActive);
      await ctx.page.evaluate(`(() => {
        const dt = window.__p30fcGuideDt;
        const from = window.__p30fcGuideSource;
        if (from && dt) from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        window.__p30fcGuideDt = null;
        window.__p30fcGuideSource = null;
      })()`);
      await waitFor('guide reset before position drag', async () =>
        (await ctx.page.evaluate(
          `window.__p30fcVisibleCanvas?.getAttribute('data-w3-guide-state') === 'idle' && !window.__p30fcVisibleCanvas?.parentElement?.parentElement?.querySelector('[data-align-guide="1"]')`,
        ))
          ? true
          : null,
      );

      // P0: 自由定位必须量其他 Block 的真实几何位置，不能用插入参考线冒充。
      const alignXProbe = await pointerAlignProbe(ctx.page, moveBlock.id, anchorBlock.id, 'x', false);
      check(ctx, a, 'position_alignment_x_probe_dispatched', alignXProbe.ok, alignXProbe);
      check(ctx, a, 'position_alignment_x_guide_visible', alignXProbe.state === 'active' && alignXProbe.lines.some((l) => l.axis === 'x' && l.visible), alignXProbe);
      check(
        ctx,
        a,
        'position_alignment_x_targets_other_block',
        alignXProbe.lines.some((l) => l.axis === 'x' && l.target === anchorBlock.id) && alignXProbe.during.snapX !== '' && alignXProbe.during.targetX !== '',
        { lines: alignXProbe.lines, during: alignXProbe.during },
      );
      check(
        ctx,
        a,
        'position_alignment_distinct_from_insertion_guide',
        alignXProbe.insertionState === 'idle' && alignXProbe.insertionOverlay === false && alignXProbe.overlayCount > 0,
        { insertionState: alignXProbe.insertionState, insertionOverlay: alignXProbe.insertionOverlay, overlayCount: alignXProbe.overlayCount },
      );
      await screenshot(ctx, '27', 'position-alignment-x');
      const alignXCancel = await cancelPointerAlign(ctx.page);
      check(ctx, a, 'position_alignment_x_probe_cancelled', alignXCancel.ok, alignXCancel);
      const alignYProbe = await pointerAlignProbe(ctx.page, moveBlock.id, anchorBlock.id, 'y', false);
      check(ctx, a, 'position_alignment_y_probe_dispatched', alignYProbe.ok, alignYProbe);
      check(ctx, a, 'position_alignment_y_guide_visible', alignYProbe.state === 'active' && alignYProbe.lines.some((l) => l.axis === 'y' && l.visible), alignYProbe);
      check(
        ctx,
        a,
        'position_alignment_y_targets_other_block',
        alignYProbe.lines.some((l) => l.axis === 'y' && l.target === anchorBlock.id) && alignYProbe.during.snapY !== '' && alignYProbe.during.targetY !== '',
        { lines: alignYProbe.lines, during: alignYProbe.during },
      );
      await screenshot(ctx, '28', 'position-alignment-y');
      const alignYCancel = await cancelPointerAlign(ctx.page);
      check(ctx, a, 'position_alignment_y_probe_cancelled', alignYCancel.ok, alignYCancel);
      await waitFor('position guides reset after cancel', async () =>
        (await ctx.page.evaluate(
          `window.__p30fcVisibleCanvas?.getAttribute('data-w3-position-guide-state') === 'idle' && !window.__p30fcVisibleCanvas?.parentElement?.parentElement?.querySelector('[data-align-guide="positioning"]')`,
        ))
          ? true
          : null,
      );

      const beforePos = await ctx.page.evaluate(`(() => {
        const b = window.__p30fcVisibleCanvas?.querySelector('[data-w3-block="${moveBlock.id}"]');
        return {
          x: Number(b?.getAttribute('data-w3-position-x') || 0),
          y: Number(b?.getAttribute('data-w3-position-y') || 0),
          guide: window.__p30fcVisibleCanvas?.getAttribute('data-w3-guide-state'),
        };
      })()`);
      const move = await pointerDrag(
        ctx.page,
        `[data-w3-position-handle="${moveBlock.id}"]`,
        40,
        24,
      );
      check(ctx, a, 'visual_pointer_drag_dispatched', move.ok, move);
      const afterPos = await waitFor('visual drag committed', async () => {
        const v = await ctx.page.evaluate(`(() => {
          const b = window.__p30fcVisibleCanvas?.querySelector('[data-w3-block="${moveBlock.id}"]');
          return b
            ? {
                x: Number(b.getAttribute('data-w3-position-x') || 0),
                y: Number(b.getAttribute('data-w3-position-y') || 0),
                guide: window.__p30fcVisibleCanvas?.getAttribute('data-w3-guide-state'),
              }
            : null;
        })()`);
        return v && (v.x !== beforePos.x || v.y !== beforePos.y) ? v : null;
      });
      check(ctx, a, 'visual_position_changed', Boolean(afterPos), afterPos);
      check(
        ctx,
        a,
        'visual_position_bounded',
        Math.abs(afterPos.x) <= 100 && Math.abs(afterPos.y) <= 100,
        afterPos,
      );
      check(
        ctx,
        a,
        'visual_position_snap_8px',
        (afterPos.y - beforePos.y) % 8 === 0,
        { beforeY: beforePos.y, afterY: afterPos.y },
      );
      // 插入参考线与自由定位参考线是独立状态。全量顺序执行时，插入拖拽测试
      // 可能留下独立的 insertion guide 残留；这里只断言自由定位参考线提交后清理。
      await waitFor('position guides clear after commit', async () =>
        (await ctx.page.evaluate(`(() => {
          const root = window.__p30fcVisibleCanvas;
          return root?.getAttribute('data-w3-position-guide-state') === 'idle' &&
            !root?.parentElement?.parentElement?.querySelector('[data-align-guide="positioning"]')
            ? true : null;
        })()`))
          ? true
          : null,
      );
      const guideCleanupState = await ctx.page.evaluate(`(() => {
        const root = window.__p30fcVisibleCanvas;
        return {
          insertionGuide: root?.getAttribute('data-w3-guide-state') ?? 'missing',
          positionGuide: root?.getAttribute('data-w3-position-guide-state') ?? 'missing',
          positioningOverlay: Boolean(root?.parentElement?.parentElement?.querySelector('[data-align-guide="positioning"]')),
        };
      })()`);
      check(
        ctx,
        a,
        'free_position_guides_clear_after_commit',
        guideCleanupState.positionGuide === 'idle' && !guideCleanupState.positioningOverlay,
        { ...guideCleanupState, note: '自由定位参考线提交后必须清理；插入参考线状态独立记录' },
      );

      await clickText(ctx.page, 'button', '手机', true);
      await sleep(180);
      await ctx.page.evaluate(`(() => {
        const b = window.__p30fcVisibleCanvas?.querySelector('[data-w3-block="${moveBlock.id}"]');
        const btn = b?.querySelector(':scope > [role="button"]');
        if (btn) btn.click();
      })()`);
      await pointerDrag(
        ctx.page,
        `[data-w3-position-handle="${moveBlock.id}"]`,
        -32,
        16,
      );
      const mobileMoved = await waitFor('mobile position changed', async () => {
        const v = await ctx.page.evaluate(`(() => {
          const b = window.__p30fcVisibleCanvas?.querySelector('[data-w3-block="${moveBlock.id}"]');
          return b ? Number(b.getAttribute('data-w3-position-x') || 0) : null;
        })()`);
        return typeof v === 'number' && v < -10 ? v : null;
      });
      check(ctx, a, 'mobile_device_position_independent', mobileMoved !== null, mobileMoved);
      const resize = await pointerDrag(
        ctx.page,
        `[data-w3-resize-handle="${moveBlock.id}"]`,
        -240,
        0,
      );
      check(ctx, a, 'resize_pointer_dispatched', resize.ok, resize);
      const widthToken = await waitFor('width snapped token', async () => {
        const v = await ctx.page.evaluate(
          `window.__p30fcVisibleCanvas.querySelector('[data-w3-block="${moveBlock.id}"]')?.getAttribute('data-w3-width-token') ?? null`,
        );
        return v && v !== '100%' ? v : null;
      });
      check(ctx, a, 'width_snap_token', Boolean(widthToken), widthToken);
      await pressKey(ctx.page, 'z', 2);
      await pressKey(ctx.page, 'z', 2);
      await pressKey(ctx.page, 'y', 2);
      await pressKey(ctx.page, 'y', 2);
      const saved = await clickText(ctx.page, 'button', '保存', true);
      check(ctx, a, 'visual_boundary_saved', saved.ok, saved);
      await waitFor('visual boundary save settled', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('已保存') ? true : null,
      );
      const readBack = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const persisted = pageBlocks(readBack.data).find((b) => b.id === moveBlock.id);
      check(
        ctx,
        a,
        'visual_positions_persisted_by_device',
        Boolean(persisted?.props?.position?.desktop && persisted?.props?.position?.mobile),
        persisted?.props?.position,
      );
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('visual editor refreshed', async () => {
        await ensureVisibleCanvas(ctx.page);
        return (await ctx.page.evaluate(
          `Boolean(window.__p30fcVisibleCanvas?.querySelector('[data-w3-block="${moveBlock.id}"]'))`,
        ))
          ? true
          : null;
      });
      await clickText(ctx.page, 'button', '桌面', true);
      const restored = await ctx.page.evaluate(`(() => {
        const b = window.__p30fcVisibleCanvas?.querySelector('[data-w3-block="${moveBlock.id}"]');
        return {
          enabled: b?.getAttribute('data-w3-position-enabled'),
          x: Number(b?.getAttribute('data-w3-position-x') || 0),
          y: Number(b?.getAttribute('data-w3-position-y') || 0),
        };
      })()`);
      check(ctx, a, 'visual_refresh_restores_position', restored.enabled === '1', restored);
      const pub = await publishViaUi(ctx, 'visual-boundary-' + RUN_ID);
      check(ctx, a, 'visual_release_published', pub.ok, { status: pub.status });
      await navigate(ctx.page, `${cfg.webBase}/w/${encodeURIComponent(ctx.publicSlug)}`);
      await waitFor('published visual block ready', async () =>
        (await ctx.page.evaluate(
          `Boolean(document.querySelector('[data-block-id="${moveBlock.id}"]'))`,
        ))
          ? true
          : null,
      );
      const publicPosition = await ctx.page.evaluate(`(() => {
        const b = document.querySelector('[data-block-id="${moveBlock.id}"]') ||
          window.__p30fcVisibleCanvas.querySelector('[data-w3-block="${moveBlock.id}"]') ||
          document.querySelector('[data-block-type]');
        return {
          enabled: b?.getAttribute('data-w3-position-enabled'),
          x: b?.getAttribute('data-w3-position-x'),
          y: b?.getAttribute('data-w3-position-y'),
        };
      })()`);
      check(
        ctx,
        a,
        'visual_published_matches_position',
        String(publicPosition.enabled) === '1',
        publicPosition,
      );
      ctx.visualEvidence.boundaries = {
        beforePos,
        afterPos,
        guideActive,
        mobileMoved,
        widthToken,
        persistedPosition: persisted?.props?.position,
        restored,
        publicPosition,
      };
      return { assertions: a, evidence: ctx.visualEvidence.boundaries };
    },
  },
  {
    id: '26',
    title: '模板中心非法结构 API 与浏览器边界',
    slug: 'template-api-boundaries',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.site?.id) blocked(ctx, 'TEMPLATE_API_PREREQ_MISSING', 'site id missing');
      const a = [];
      const baseTemplate = {
        version: 1,
        name: 'boundary-' + RUN_ID,
        theme: { brand: '#112233' },
        settings: {},
        pages: [{ slug: 'home', title: '首页', isHome: true, blocks: [{ type: 'text' }] }],
      };
      const templates = {
        unknown_block_type: { ...baseTemplate, pages: [{ ...baseTemplate.pages[0], blocks: [{ type: '__unknown__' }] }] },
        wrong_schema_version: { ...baseTemplate, version: 2 },
        deep_nesting: {
          ...baseTemplate,
          pages: [
            {
              ...baseTemplate.pages[0],
              blocks: [
                (() => {
                  let node = { type: 'text' };
                  for (let i = 0; i < 6; i += 1) node = { type: 'container', children: [node] };
                  return node;
                })(),
              ],
            },
          ],
        },
        duplicate_slug: {
          ...baseTemplate,
          pages: [baseTemplate.pages[0], { ...baseTemplate.pages[0], isHome: false }],
        },
        invalid_field_type: {
          ...baseTemplate,
          pages: [{ ...baseTemplate.pages[0], blocks: [{ type: 'text', props: { title: 123 } }] }],
        },
        invalid_binding: {
          ...baseTemplate,
          pages: [
            {
              ...baseTemplate.pages[0],
              blocks: [{ type: 'product_card', props: { productId: 'not-a-real-ulid' } }],
            },
          ],
        },
      };
      const initial = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const initialHash = hashJson(pageBlocks(initial.data));
      const stateBefore = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const releaseBefore = String(
        stateBefore.data?.currentReleaseId ?? stateBefore.data?.current_release_id ?? '',
      );
      const results = {};
      for (const [name, template] of Object.entries(templates)) {
        const r = await apiProbe(ctx.page, `/website/${ctx.site.id}/template/import`, {
          method: 'POST',
          body: JSON.stringify({ template }),
        });
        results[name] = { status: r.status, code: r.code, ok: r.ok };
        check(ctx, a, `template_rejects_${name}`, r.status >= 400 && !r.ok, results[name]);
        const after = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
        check(
          ctx,
          a,
          `template_${name}_draft_unchanged`,
          hashJson(pageBlocks(after.data)) === initialHash,
          { before: initialHash, after: hashJson(pageBlocks(after.data)) },
        );
      }
      const fakeId = '01J00000000000000000000000';
      const detail = await apiProbe(ctx.page, `/website/templates/${fakeId}`);
      check(
        ctx,
        a,
        'template_cross_tenant_detail_denied',
        [403, 404].includes(detail.status) && !detail.ok,
        { status: detail.status, code: detail.code },
      );
      const imported = await apiProbe(ctx.page, `/website/templates/${fakeId}/import`, {
        method: 'POST',
        body: JSON.stringify({ websiteId: ctx.site.id }),
      });
      check(
        ctx,
        a,
        'template_cross_tenant_import_denied',
        [403, 404].includes(imported.status) && !imported.ok,
        { status: imported.status, code: imported.code },
      );
      const unowned = await apiProbe(ctx.page, `/website/${fakeId}/template/import`, {
        method: 'POST',
        body: JSON.stringify({ template: baseTemplate }),
      });
      check(
        ctx,
        a,
        'template_unowned_website_import_denied',
        [400, 403, 404].includes(unowned.status) && !unowned.ok,
        { status: unowned.status, code: unowned.code },
      );
      const stateAfter = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const releaseAfter = String(
        stateAfter.data?.currentReleaseId ?? stateAfter.data?.current_release_id ?? '',
      );
      check(
        ctx,
        a,
        'template_invalid_import_never_publishes',
        releaseAfter === releaseBefore,
        { before: releaseBefore, after: releaseAfter },
      );
      await navigate(ctx.page, `${cfg.webBase}/dashboard/website/templates`);
      await waitFor('template browser boundary page', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('模板') ? true : null,
      );
      // 独立的 1366x768 视口，避免本步骤终态截图与 18D 的模板中心截图逐字节相同。
      await ctx.page.send('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 768,
        deviceScaleFactor: 1,
        mobile: false,
      });
      ctx.templateEvidence = { results, initialHash, releaseBefore, releaseAfter, fakeId };
      return { assertions: a, evidence: ctx.templateEvidence };
    },
  },
  {
    id: '27',
    title: '23 个交互型 Block 真实交互闭环',
    slug: 'block-interaction-final',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      // 步骤 26 有意保留 1366x768 证据视口；交互矩阵前显式复位。
      await ctx.page.send('Emulation.clearDeviceMetricsOverride');
      if (!ctx.pageId || !ctx.site?.id)
        blocked(ctx, 'FINAL_INTERACTION_PREREQ_MISSING', 'Site/page id missing');

      const a = [];
      const fixturePath = path.resolve(
        'docs/internal-readiness/phase30/runtime/block-matrix-fixture.json',
      );
      if (!existsSync(fixturePath)) blocked(ctx, 'BLOCK_FIXTURE_MISSING', fixturePath);
      const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
      const basePropsByType = new Map(fixture.blocks.map((b) => [b.type, b.props ?? {}]));

      const products = await apiProbe(ctx.page, '/products/');
      const productId = String(products.data?.[0]?.id ?? products.data?.[0]?.productId ?? '');
      check(ctx, a, 'final_interaction_real_product', products.ok && Boolean(productId), {
        status: products.status,
        code: products.code,
        productIdLength: productId.length,
      });
      if (!productId) blocked(ctx, 'FINAL_INTERACTION_PRODUCT_MISSING', 'No real product');

      // Phase30 关闭补正：公开站与预览现在共用 commerceEntryHref。
      // 站点绑定店铺的公开 slug 由 GET /website/ 返回；没有公开店铺时为空，
      // 渲染器会把商品 Block 降级为不可点击，不能把「无链接」记为 PASS。
      const siteInfo = await apiProbe(ctx.page, '/website/');
      const storeSlug =
        siteInfo.data?.store_slug ?? siteInfo.data?.storeSlug ?? null;
      const expectedProductHref = storeSlug
        ? `/checkout/${encodeURIComponent(String(storeSlug))}/${encodeURIComponent(productId)}`
        : null;
      check(ctx, a, 'final_interaction_public_store_slug', Boolean(storeSlug), {
        status: siteInfo.status,
        storeSlug,
        expectedProductHref,
      });

      const editorUrl = `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`;
      const baselineRes = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
      const baselineBlocks = pageBlocks(baselineRes.data);
      check(
        ctx,
        a,
        'final_interaction_baseline_captured',
        baselineRes.ok && baselineBlocks.length > 0,
        { status: baselineRes.status, blocks: baselineBlocks.length },
      );
      if (!baselineRes.ok || baselineBlocks.length === 0)
        blocked(ctx, 'FINAL_INTERACTION_BASELINE_MISSING', 'Cannot capture original draft blocks');

      const releaseBefore = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
      const releaseBeforeId = String(
        releaseBefore.data?.currentReleaseId ??
          releaseBefore.data?.current_release_id ??
          ctx.currentReleaseId ??
          '',
      );

      const variantDefs = [];
      const addVariant = (type, variant, props) => {
        variantDefs.push({ type, variant, props, id: `p30fi_${type}_${variant}` });
      };
      for (const type of FINAL_LINK_TYPES) {
        const base = basePropsByType.get(type) ?? {};
        if (FINAL_PRODUCT_ONLY_LINK_TYPES.has(type)) {
          addVariant(type, 'bound', finalVariantProps(type, base, 'bound', productId));
        } else {
          for (const variant of ['internal', 'external', 'anchor']) {
            addVariant(type, variant, finalVariantProps(type, base, variant, productId));
          }
        }
      }
      for (const type of FINAL_BUTTON_TYPES) {
        const base = basePropsByType.get(type) ?? {};
        for (const variant of ['success', 'error', 'forbidden', 'repeat']) {
          addVariant(type, variant, finalVariantProps(type, base, variant, productId));
        }
      }
      for (const type of FINAL_COLLAPSIBLE_TYPES) {
        addVariant(type, 'keyboard', { ...(basePropsByType.get(type) ?? {}) });
      }
      const variantBlocks = variantDefs.map((d) => ({ id: d.id, type: d.type, props: d.props }));
      const variantId = (type, variant) => `p30fi_${type}_${variant}`;

      const detailByType = new Map();
      const detailFor = (type) => {
        if (!detailByType.has(type)) detailByType.set(type, { statuses: {}, details: [] });
        return detailByType.get(type);
      };
      const record = (type, key, status, detail) => {
        const d = detailFor(type);
        d.statuses[key] = status;
        d.details.push(`${key}=${status}${detail ? `:${safeDetail(detail)}` : ''}`);
      };
      const recordNa = (type, keys) => {
        for (const key of keys) record(type, key, 'N/A', 'not applicable for this block');
      };

      const written = await setDraft(ctx.page, ctx.pageId, variantBlocks);
      check(ctx, a, 'final_interaction_variant_draft_write', written.ok, {
        status: written.status,
        code: written.code,
        message: written.message,
        blocks: variantBlocks.length,
      });
      if (!written.ok)
        blocked(ctx, 'FINAL_INTERACTION_DRAFT_WRITE_FAILED', written.code ?? 'unknown');

      const waitForEditor = () =>
        waitFor(
          'final interaction editor ready',
          async () =>
            (await ctx.page.evaluate('document.querySelectorAll("[data-w3-block]").length')) >=
            variantBlocks.length
              ? true
              : null,
          Math.max(cfg.stepTimeoutMs, 60_000),
        );
      const waitForPreview = () =>
        waitFor(
          'final interaction preview ready',
          async () =>
            (await ctx.page.evaluate(
              'document.querySelectorAll(\'[data-w3-preview="1"] [data-block-type]\').length',
            )) >= variantBlocks.length
              ? true
              : null,
          Math.max(cfg.stepTimeoutMs, 60_000),
        );
      const ensurePreview = async () => {
        const already = await ctx.page.evaluate(
          'Boolean(document.querySelector(\'[data-w3-preview="1"]\'))',
        );
        if (already) {
          await waitForPreview();
          return true;
        }
        await navigate(ctx.page, editorUrl);
        await waitForEditor();
        const opened = await openPreview(ctx.page);
        if (!opened.ok) return false;
        await waitForPreview();
        return true;
      };
      const reopen = async () => {
        const ok = await ensurePreview();
        if (!ok) blocked(ctx, 'FINAL_INTERACTION_PREVIEW_REOPEN_FAILED', editorUrl);
      };

      // 非法 URL 不能写入合格草稿：真实 API 必须 fail-closed。
      // 因此这里用浏览器 fetch 发起负向 PATCH，断言 400/WEBSITE_BLOCK_INVALID，
      // 且不污染当前草稿版本；渲染层只验证合法变体与缺失商品降级。
      const invalidDraftPatch = async (block) => {
        const current = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
        const version = pageVersion(current.data);
        if (!version) return { ok: false, reason: 'version-missing', status: current.status };
        const attempted = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}/draft`, {
          method: 'PATCH',
          body: JSON.stringify({ blocks: [block], themeTokens: {}, baseUpdatedAt: version }),
        });
        const after = await apiProbe(ctx.page, `/website/pages/${ctx.pageId}`);
        const afterVersion = pageVersion(after.data);
        return {
          ok: attempted.status === 400 && attempted.code === 'WEBSITE_BLOCK_INVALID' && afterVersion === version,
          status: attempted.status,
          code: attempted.code,
          versionUnchanged: afterVersion === version,
          note: 'API fail-closed; unsafe URL never persisted',
        };
      };
      const invalidBlock = (type) => ({
        id: `p30fi_${type}_invalid`,
        type,
        props: finalVariantProps(type, basePropsByType.get(type) ?? {}, 'invalid', productId),
      });
      const invalidProductBlock = (type) => ({
        id: `p30fi_${type}_missing_product_negative`,
        type,
        props: finalVariantProps(type, basePropsByType.get(type) ?? {}, 'missing', productId),
      });

      const previewReady = await ensurePreview();
      check(ctx, a, 'final_interaction_preview_ready', previewReady, {
        blocks: variantBlocks.length,
        previewSelector: '[data-w3-preview="1"] [data-block-type]',
      });
      if (!previewReady) blocked(ctx, 'FINAL_INTERACTION_PREVIEW_FAILED', editorUrl);

      try {
        for (const type of FINAL_LINK_TYPES) {
          if (FINAL_PRODUCT_ONLY_LINK_TYPES.has(type)) {
            const bound = await ctx.page.evaluate(`(() => {
              const root = document.querySelector(${J(finalBlockSelector(variantId(type, 'bound')))});
              const rect = root?.getBoundingClientRect();
              const text = ((root?.innerText ?? root?.textContent ?? '') + '').slice(0, 160);
              const anchors = Array.from(root?.querySelectorAll('a[href]') ?? []);
              return {
                found: Boolean(root),
                visible: Boolean(rect && rect.width > 0 && rect.height > 0),
                anchors: anchors.length,
                hrefs: anchors.map((a) => a.getAttribute('href')),
                text,
              };
            })()`);
            // product_detail 按设计只展示详情，不提供购买入口；其余七类商品区块
            // 在注入 productHref 后必须指向与公开站一致的真实结算路由。
            const expectsAnchor = type !== 'product_detail';
            const hrefOk = !expectsAnchor
              ? bound.anchors === 0
              : expectedProductHref
                ? bound.hrefs.length === 1 && bound.hrefs[0] === expectedProductHref
                : bound.anchors === 0;
            check(
              ctx,
              a,
              `final_interaction_${type}_bound_render`,
              bound.found && bound.visible && hrefOk && bound.text.length > 0,
              { ...bound, expectedProductHref },
            );
            record(type, 'bound_render', bound.found && bound.visible && hrefOk && bound.text.length > 0 ? 'PASS' : 'FAIL', {
              anchors: bound.anchors,
              hrefs: bound.hrefs,
              expectedProductHref,
              note: expectedProductHref
                ? '真实商品入口指向公开站同一个 /checkout/{storeSlug}/{productId} 路由'
                : '无公开店铺：按 fail-closed 不生成链接，不能记为通过',
            });
            recordNa(type, ['internal_route', 'external_link', 'anchor_link', 'invalid_link_degrade', 'button_mock', 'collapse_keyboard']);

            const missing = await invalidDraftPatch(invalidProductBlock(type));
            check(ctx, a, `final_interaction_${type}_missing_product_rejected`, missing.ok, missing);
            record(type, 'missing_product_degrade', missing.ok ? 'PASS' : 'FAIL', {
              ...missing,
              note: 'API fail-closed rejects fake product ref; no fake product persisted',
            });
            continue;
          }

          const internal = await finalClickInternal(ctx, variantId(type, 'internal'), editorUrl, false);
          check(ctx, a, `final_interaction_${type}_internal_route`, internal.ok, internal);
          record(type, 'internal_route', internal.ok ? 'PASS' : 'FAIL', internal.nav);
          await reopen();

          const external = await finalExternalBlocked(ctx, variantId(type, 'external'), editorUrl);
          check(ctx, a, `final_interaction_${type}_external_blocked`, external.ok, external);
          record(type, 'external_link', external.ok ? 'PASS' : 'FAIL', external.blockedRequest);
          await reopen();

          const anchor = await finalClickInternal(ctx, variantId(type, 'anchor'), editorUrl, true);
          check(ctx, a, `final_interaction_${type}_anchor_route`, anchor.ok, anchor);
          record(type, 'anchor_link', anchor.ok ? 'PASS' : 'FAIL', anchor.nav);
          await reopen();

          const invalid = await invalidDraftPatch(invalidBlock(type));
          check(ctx, a, `final_interaction_${type}_invalid_url_rejected`, invalid.ok, invalid);
          record(type, 'invalid_link_degrade', invalid.ok ? 'PASS' : 'FAIL', invalid);
          recordNa(type, ['button_mock', 'collapse_keyboard', 'missing_product_degrade']);
        }

        for (const type of FINAL_BUTTON_TYPES) {
          const success = await finalMockClick(ctx, variantId(type, 'success'), 'success', 200, editorUrl);
          check(ctx, a, `final_interaction_${type}_mock_200`, success.ok && success.successMarkerVisible, success);
          record(type, 'mock_200', success.ok && success.successMarkerVisible ? 'PASS' : 'FAIL', success.request);
          await reopen();

          const error = await finalMockClick(ctx, variantId(type, 'error'), 'error', 500, editorUrl);
          check(ctx, a, `final_interaction_${type}_mock_500`, error.ok && !error.successMarkerVisible, error);
          record(type, 'mock_500', error.ok && !error.successMarkerVisible ? 'PASS' : 'FAIL', error.request);
          await reopen();

          const forbidden = await finalMockClick(ctx, variantId(type, 'forbidden'), 'forbidden', 403, editorUrl);
          // 注入的 403 只证明「收到 403 时不会误判成功」，不是权限通过。
          check(
            ctx,
            a,
            `final_interaction_${type}_mock_403_response_handling`,
            forbidden.ok && !forbidden.successMarkerVisible,
            { ...forbidden, note: 'RESPONSE INJECTION ONLY — not a permission assertion' },
          );
          record(type, 'mock_403_response_handling', forbidden.ok && !forbidden.successMarkerVisible ? 'PASS' : 'FAIL', {
            ...forbidden.request,
            permissionBasis: forbidden.permissionBasis,
          });
          await reopen();

          const repeat1 = await finalMockClick(ctx, variantId(type, 'repeat'), 'repeat', 200, editorUrl);
          await reopen();
          const repeat2 = await finalMockClick(ctx, variantId(type, 'repeat'), 'repeat', 200, editorUrl);
          check(
            ctx,
            a,
            `final_interaction_${type}_repeat_click`,
            repeat1.ok && repeat1.successMarkerVisible && repeat2.ok && repeat2.successMarkerVisible,
            { first: repeat1.request, second: repeat2.request },
          );
          record(type, 'repeat_click', repeat1.ok && repeat2.ok ? 'PASS' : 'FAIL', {
            first: repeat1.request,
            second: repeat2.request,
          });
          await reopen();

          const invalid = await invalidDraftPatch(invalidBlock(type));
          check(ctx, a, `final_interaction_${type}_invalid_href_rejected`, invalid.ok, invalid);
          record(type, 'invalid_href_degrade', invalid.ok ? 'PASS' : 'FAIL', invalid);

          if (type !== 'button') {
            const missing = await invalidDraftPatch(invalidProductBlock(type));
            check(ctx, a, `final_interaction_${type}_missing_product_rejected`, missing.ok, missing);
            record(type, 'missing_product_degrade', missing.ok ? 'PASS' : 'FAIL', {
              ...missing,
              note: 'API fail-closed rejects fake product ref; no fake product persisted',
            });
          } else {
            recordNa(type, ['missing_product_degrade']);
          }
          recordNa(type, ['internal_route', 'external_link', 'anchor_link', 'collapse_keyboard']);
        }

        // 真实的 403：商户会话缺少 account_closure 的高危 step-up 票据，
        // 由服务端 MfaEnforcementInterceptor 拒绝。不是响应注入，也不构造权限。
        const real403 = await apiProbe(ctx.page, '/merchant/account-lifecycle/closure-request', {
          method: 'POST',
          body: JSON.stringify({ reason: 'phase30-final real permission basis probe' }),
        });
        const real403Ok = real403.status === 403 && real403.code === 'MFA_STEP_UP_REQUIRED';
        check(ctx, a, 'real_403_permission_basis', real403Ok, real403);
        for (const type of FINAL_BUTTON_TYPES) {
          record(type, 'real_403_permission_basis', real403Ok ? 'PASS' : 'FAIL', {
            status: real403.status,
            code: real403.code,
            note: 'server-side guard; no injected response',
          });
        }

        for (const type of FINAL_COLLAPSIBLE_TYPES) {
          await reopen();
          const keyboard = await finalKeyboardDetails(ctx, variantId(type, 'keyboard'), editorUrl);
          check(ctx, a, `final_interaction_${type}_keyboard_details`, keyboard.ok, keyboard);
          record(type, 'collapse_keyboard', keyboard.ok ? 'PASS' : 'FAIL', {
            before: keyboard.before,
            after: keyboard.after,
            restored: keyboard.restored,
          });
          record(type, 'refresh_state', keyboard.ok ? 'PASS' : 'FAIL', {
            refreshed: keyboard.refreshed,
            note: keyboard.note,
          });
          recordNa(type, ['internal_route', 'external_link', 'anchor_link', 'missing_product_degrade', 'button_mock']);
        }
      } finally {
        const restored = await setDraft(ctx.page, ctx.pageId, baselineBlocks);
        check(ctx, a, 'final_interaction_baseline_restored', restored.ok, {
          status: restored.status,
          code: restored.code,
          blocks: baselineBlocks.length,
        });
        if (!restored.ok)
          blocked(ctx, 'FINAL_INTERACTION_RESTORE_FAILED', restored.code ?? 'unknown');

        const releaseAfter = await apiProbe(ctx.page, `/website/${ctx.site.id}/publish`);
        const releaseAfterId = String(
          releaseAfter.data?.currentReleaseId ??
            releaseAfter.data?.current_release_id ??
            ctx.currentReleaseId ??
            '',
        );
        check(
          ctx,
          a,
          'final_interaction_release_pointer_unchanged',
          releaseAfter.ok && releaseAfterId === releaseBeforeId,
          { before: releaseBeforeId, after: releaseAfterId, status: releaseAfter.status },
        );
      }

      const orderedTypes = [...FINAL_LINK_TYPES, ...FINAL_BUTTON_TYPES, ...FINAL_COLLAPSIBLE_TYPES];
      ctx.finalInteractionRows = orderedTypes.map((type, i) => {
        const d = detailFor(type);
        const realClass =
          FINAL_COLLAPSIBLE_TYPES.has(type)
            ? '折叠切换'
            : FINAL_BUTTON_TYPES.has(type)
              ? '按钮/结算入口（真实 Mock 请求）'
              : FINAL_PRODUCT_ONLY_LINK_TYPES.has(type)
                ? '商品展示（真实 /checkout/{storeSlug}/{productId} 入口）'
                : '链接/导航（真实点击）';
        const applicable = Object.values(d.statuses).filter((v) => v !== 'N/A');
        const status = applicable.length > 0 && applicable.every((v) => v === 'PASS') ? 'PASS' : 'FAIL';
        return {
          block_index: i + 1,
          block_type: type,
          real_interaction_class: realClass,
          environment: 'Preview (same SiteRenderer as Published, isolated Edge context)',
          operation_steps: d.details.join(' | '),
          expected_result: '按真实交互语义执行；不把只读 DOM 检查记为真实交互 PASS',
          actual_result: JSON.stringify(d.statuses),
          evidence:
            'E2E_RESULTS.json#27;E2E_TRACE.json#27;E2E_NETWORK.json#27;screenshots/27-block-interaction-final.png',
          status,
        };
      });
      return {
        assertions: a,
        evidence: {
          rows: ctx.finalInteractionRows.length,
          variantBlocks: variantBlocks.length,
          releasePointer: releaseBeforeId,
          baselineBlocksRestored: baselineBlocks.length,
          note: '商品类 Block 已注入与公开站一致的 productHref；三个按钮入口的 href/target/rel 原样从草稿读取且 harness 不做 DOM 改写；403 权限依据由真实 step-up guard 独立验证，注入响应只验证前端处理。',
        },
      };
    },
  },
  {
    id: '19',
    title: '撤销 / 重做 / 键盘选择与退出登录或权限检查',
    slug: 'undo-redo-permission',
    async run(ctx) {
      requireCdp(ctx);
      requireApi(ctx);
      if (!ctx.pageId) blocked(ctx, 'EDITOR_PAGE_MISSING', 'Step 04 did not provide a page id');
      const a = [];
      await navigate(
        ctx.page,
        `${cfg.webBase}/dashboard/website/editor/${encodeURIComponent(ctx.pageId)}`,
      );
      await waitFor('editor for keyboard check', async () =>
        (await ctx.page.evaluate('Boolean(document.querySelector(\'[data-w3-canvas="1"]\'))'))
          ? true
          : null,
      );
      await clickText(ctx.page, 'button[aria-pressed="true"]', '自动开', true);
      const count = async () =>
        ctx.page.evaluate("document.querySelectorAll('[data-w3-block]').length");
      const focused = await ctx.page.evaluate(`(() => {
        const el = document.querySelector('[data-w3-block] [role="button"]');
        if (!el) return false;
        el.focus(); return document.activeElement === el;
      })()`);
      check(ctx, a, 'block_keyboard_focus', focused, focused);
      await pressKey(ctx.page, 'Enter');
      await waitFor('keyboard selection', async () =>
        (await ctx.page.evaluate('document.body.innerText')).includes('已选中') ? true : null,
      );
      check(
        ctx,
        a,
        'keyboard_selection_status',
        (await ctx.page.evaluate('document.body.innerText')).includes('已选中'),
        'status bar',
      );
      const before = await count();
      await pressKey(ctx.page, 'd', 2);
      const afterDup = await waitFor('duplicate via Ctrl+D', async () => {
        const n = await count();
        return n > before ? n : null;
      });
      check(ctx, a, 'ctrl_d_duplicates', afterDup > before, { before, afterDup });
      await pressKey(ctx.page, 'z', 2);
      const afterUndo = await waitFor('undo via Ctrl+Z', async () => {
        const n = await count();
        return n === before ? n : null;
      });
      check(ctx, a, 'ctrl_z_undo', afterUndo === before, { before, afterUndo });
      await pressKey(ctx.page, 'y', 2);
      const afterRedo = await waitFor('redo via Ctrl+Y', async () => {
        const n = await count();
        return n > before ? n : null;
      });
      check(ctx, a, 'ctrl_y_redo', afterRedo > before, { before, afterRedo });
      const me = await apiProbe(ctx.page, '/auth/me');
      check(ctx, a, 'authenticated_before_logout', me.ok, { status: me.status, code: me.code });
      const netIdx = ctx.page.network.length;
      const logout = await apiProbe(ctx.page, '/auth/logout', { method: 'POST', body: '{}' });
      check(ctx, a, 'logout_api_ok', logout.ok, { status: logout.status, code: logout.code });
      const logoutCall = await waitForApiCall(ctx.page, netIdx, '/api/v1/auth/logout', 'POST');
      check(
        ctx,
        a,
        'logout_network_2xx',
        Boolean(logoutCall),
        logoutCall ? logoutCall.status : 'no 2xx POST /auth/logout',
      );
      const meAfter = await apiProbe(ctx.page, '/auth/me');
      check(
        ctx,
        a,
        'permission_denied_after_logout',
        meAfter.status === 401 && meAfter.ok === false,
        { status: meAfter.status, code: meAfter.code },
      );
      const protectedRes = await apiProbe(ctx.page, '/website/');
      check(
        ctx,
        a,
        'protected_website_api_denied',
        protectedRes.status === 401 && protectedRes.ok === false,
        { status: protectedRes.status, code: protectedRes.code },
      );
      ctx.authenticated = false;
      return {
        assertions: a,
        evidence: { before, afterDup, afterUndo, afterRedo, postLogoutStatus: meAfter.status },
      };
    },
  },
];

/* --------------------------------- step runner -------------------------------- */

async function runStep(ctx, step) {
  ctx.currentStep = step.id;
  ctx.currentAssertions = [];
  const startedAt = new Date().toISOString();
  const began = Date.now();
  traceEvent(ctx, 'step_start', { id: step.id, title: step.title });
  const record = {
    id: step.id,
    title: step.title,
    status: 'FAIL',
    reason: null,
    assertions: [],
    evidence: {},
    screenshot: null,
    startedAt,
    endedAt: null,
    durationMs: 0,
  };
  let pageForShot = ctx.page;
  try {
    const out = await step.run(ctx);
    record.assertions = out.assertions ?? [];
    record.evidence = out.evidence ?? {};
    pageForShot = out.page ?? ctx.page;
    const failed = record.assertions.filter((a) => !a.ok);
    if (failed.length > 0)
      throw new Error(`ASSERTION_FAILED: ${failed.map((f) => f.name).join(', ')}`);
    record.status = 'PASS';
    traceEvent(ctx, 'step_pass', { id: step.id });
  } catch (error) {
    record.status = error.blocked ? 'BLOCKED' : 'FAIL';
    if (record.assertions.length === 0) record.assertions = ctx.currentAssertions ?? [];
    record.reason = safeDetail(
      `${error.message ?? String(error)}${error.stack ? ' | STACK ' + error.stack.split('\n').slice(0, 4).join(' ') : ''}`,
    );
    if (error.blocked)
      traceEvent(ctx, 'step_blocked', { id: step.id, code: error.code, reason: record.reason });
    else traceEvent(ctx, 'step_fail', { id: step.id, reason: record.reason });
  } finally {
    if (pageForShot && !ctx.cdpError) {
      const savedPage = ctx.page;
      ctx.page = pageForShot;
      try {
        record.screenshot = await screenshot(ctx, step.id, step.slug);
      } catch (error) {
        record.status = 'FAIL';
        record.reason =
          `${record.reason ?? ''} SCREENSHOT_FAILED: ${safeDetail(error.message)}`.trim();
      } finally {
        ctx.page = savedPage;
      }
    }
    record.endedAt = new Date().toISOString();
    record.durationMs = Date.now() - began;
    results.steps.push(record);
    ctx.currentStep = null;
    console.log(
      `[${record.status}] ${step.id} ${step.title}${record.reason ? ` — ${record.reason}` : ''}`,
    );
  }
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
  for (const s of results.steps) counts[s.status] = (counts[s.status] ?? 0) + 1;
  const ignored = (() => {
    if (!cfg.consoleIgnoreRegex) return () => false;
    try {
      const re = new RegExp(cfg.consoleIgnoreRegex);
      return (t) => re.test(t);
    } catch {
      return () => false;
    }
  })();
  const consoleErrors = consoleEntries.filter(
    (e) => ['error', 'exception'].includes(e.level) && !ignored(e.text),
  );
  const network = (ctx.page?.network ?? []).map((r) => ({
    step: r.step,
    at: r.at,
    method: r.method,
    url: r.url,
    resourceType: r.resourceType,
    status: r.status,
    statusText: r.statusText ?? '',
    mimeType: r.mimeType ?? '',
    encodedDataLength: r.encodedDataLength ?? 0,
    failureText: r.failureText ?? null,
    path: urlPath(r.url),
  }));
  results.summary = {
    total: STEPS.length,
    ...counts,
    consoleErrorCount: consoleErrors.length,
    networkResponseCount: network.length,
    allStepsPassed: counts.PASS === STEPS.length,
    note: 'BLOCKED means a prerequisite was genuinely unavailable. SKIP is never counted as PASS.',
  };
  results.status =
    counts.FAIL > 0 || consoleErrors.length > 0 ? 'FAIL' : counts.BLOCKED > 0 ? 'BLOCKED' : 'PASS';
  results.generatedAt = new Date().toISOString();

  writeJson('E2E_CONSOLE.json', {
    schema: 'gcos.phase30.browser-e2e.console.v1',
    generatedAt: results.generatedAt,
    ignoreRegex: cfg.consoleIgnoreRegex || null,
    entries: consoleEntries,
    errors: consoleErrors,
  });
  writeJson('E2E_NETWORK.json', {
    schema: 'gcos.phase30.browser-e2e.network.v1',
    generatedAt: results.generatedAt,
    note: 'Response summaries only; request bodies (including credentials) are never recorded.',
    responses: network,
  });
  writeJson('E2E_TRACE.json', {
    schema: 'gcos.phase30.browser-e2e.trace.v1',
    kind: 'simplified-event-log',
    note: 'Ordered CDP/DOM/API/screenshot events with ISO timestamps. This is NOT a CDP Tracing domain capture; no such claim is made.',
    generatedAt: results.generatedAt,
    events: trace,
  });
  writeJson('E2E_RESULTS.json', results);

  const matrixHeader = [
    'block_index',
    'block_type',
    'environment',
    'dom_nodes',
    'type_match',
    'content_or_props_match',
    'responsive_match',
    'reload_match',
    'snapshot_match',
    'interaction',
    'evidence',
    'status',
  ];
  const matrixLines = [matrixHeader.join(',')];
  for (const row of ctx.matrixRows) {
    matrixLines.push(
      matrixHeader.map((key) => `"${String(row[key] ?? '').replace(/"/g, '""')}"`).join(','),
    );
  }
  const matrixName = 'PHASE30_BLOCK_THREE_ENVIRONMENT_MATRIX.csv';
  const matrixPath = path.join(cfg.outDir, matrixName);
  writeFileSync(matrixPath, `${matrixLines.join('\n')}\n`, 'utf8');

  const interactionName = 'PHASE30_BLOCK_INTERACTION_MATRIX.csv';
  const interactionHeader = [
    'block_index',
    'block_type',
    'interaction_class',
    'editor_interaction',
    'preview_interaction',
    'published_interaction',
    'safe_action',
    'editor_status',
    'preview_status',
    'published_status',
    'evidence',
    'status',
  ];
  const interactionLines = [interactionHeader.join(',')];
  for (const row of ctx.interactionRows) {
    interactionLines.push(
      interactionHeader.map((key) => `"${String(row[key] ?? '').replace(/"/g, '""')}"`).join(','),
    );
  }
  writeFileSync(path.join(cfg.outDir, interactionName), `${interactionLines.join('\n')}\n`, 'utf8');

  const finalInteractionName = 'PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv';
  const finalInteractionHeader = [
    'block_index',
    'block_type',
    'real_interaction_class',
    'environment',
    'operation_steps',
    'expected_result',
    'actual_result',
    'evidence',
    'status',
  ];
  const finalInteractionLines = [finalInteractionHeader.join(',')];
  for (const row of ctx.finalInteractionRows) {
    finalInteractionLines.push(
      finalInteractionHeader
        .map((key) => `"${String(row[key] ?? '').replace(/"/g, '""')}"`)
        .join(','),
    );
  }
  writeFileSync(
    path.join(cfg.outDir, finalInteractionName),
    `${finalInteractionLines.join('\n')}\n`,
    'utf8',
  );

  const manifestRows = [];
  for (const name of [
    'E2E_RESULTS.json',
    'E2E_CONSOLE.json',
    'E2E_NETWORK.json',
    'E2E_TRACE.json',
    matrixName,
    interactionName,
    finalInteractionName,
  ]) {
    const buf = readFileSync(path.join(cfg.outDir, name));
    manifestRows.push({
      file: name,
      bytes: buf.length,
      sha256: sha256(buf),
      generatedAt: results.generatedAt,
    });
  }
  for (const art of artifacts) manifestRows.push(art);
  const manifest =
    manifestRows
      .map((r) => `${r.sha256}  ${r.file}  ${r.bytes}  ${r.generatedAt}`)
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
  currentStep: null,
  page: null,
  publicPage: null,
  targets: [],
  targetsB: [],
  edgeB: null,
  edgeBPort: null,
  userDataDirB: null,
  pageB: null,
  matrixRows: [],
  interactionRows: [],
  finalInteractionRows: [],
  releaseEvidence: {},
  visualEvidence: {},
  templateEvidence: {},
  apiReachable: false,
  apiHealth: {},
  webReachable: false,
  webHealth: {},
  edgeOk: false,
  cdpError: null,
  authenticated: false,
  site: null,
  pageId: null,
  templateId: null,
};

try {
  mkdirSync(cfg.outDir, { recursive: true });
  rmSync(SHOTS_DIR, { recursive: true, force: true });
  mkdirSync(SHOTS_DIR, { recursive: true });
  await preflight(ctx);
  if (ctx.webReachable && ctx.edgeOk) {
    userDataDir = mkdtempSync(path.join(tmpdir(), 'gcos-phase30-e2e-'));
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
    else {
      ctx.page = await openPage(ctx, `${cfg.webBase}/`);
    }
  } else {
    ctx.cdpError = `preflight web=${ctx.webReachable} edge=${ctx.edgeOk}`;
  }
  const only = args.only ? String(args.only).split(',') : null;
  for (const step of STEPS) {
    if (!only || only.includes(step.id)) await runStep(ctx, step);
  }
} catch (fatal) {
  results.status = 'FAIL';
  traceEvent(ctx, 'fatal', { error: safeDetail(fatal?.message ?? fatal) });
  for (const step of STEPS) {
    if (!results.steps.some((s) => s.id === step.id)) {
      results.steps.push({
        id: step.id,
        title: step.title,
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
  const timed = (promise, ms) =>
    Promise.race([promise, sleep(ms).then(() => null)]);
  for (const page of [ctx.publicPage, ctx.page]) {
    try {
      if (page) await timed(page.send('Page.close'), 3000);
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
    for (const id of ctx.targets)
      await timed(fetch(`http://127.0.0.1:${cfg.port}/json/close/${id}`, { signal: AbortSignal.timeout(3000) }), 3000);
  } catch {
    /* best effort */
  }
  try {
    for (const id of ctx.targetsB)
      await timed(fetch(`http://127.0.0.1:${ctx.edgeBPort}/json/close/${id}`, { signal: AbortSignal.timeout(3000) }), 3000);
  } catch {
    /* best effort */
  }
  if (ctx.edgeB?.pid) {
    if (process.platform === 'win32')
      spawnSync('taskkill', ['/PID', String(ctx.edgeB.pid), '/T', '/F'], { stdio: 'ignore' });
    else ctx.edgeB.kill('SIGTERM');
  }
  if (ctx.userDataDirB) {
    for (let i = 0; i < 5; i += 1) {
      try {
        rmSync(ctx.userDataDirB, { recursive: true, force: true });
        break;
      } catch {
        await sleep(200);
      }
    }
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
