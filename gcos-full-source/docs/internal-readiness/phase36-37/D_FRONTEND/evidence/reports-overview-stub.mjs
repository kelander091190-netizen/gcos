#!/usr/bin/env node
/**
 * 受控传输 stub：逐条复刻 apps/api/src/reporting/reporting.dto.ts 的 ReportQueryDto 校验，
 * 仅用于验证前端发出的 /merchant/reports/overview 查询是否满足【真实后端契约】。
 *
 * 声明：本 stub 不是真实业务数据，也不代表后端能力；它只证明：
 *   - 若前端请求缺 from/to 或格式不合法 / from>=to → 按真实 DTO 会返回 400；
 *   - 若前端请求带合法 UTC from/to → 契约校验通过，返回 200 信封。
 * 真实 DTO 规则来源：reporting.dto.ts:15 UTC_INSTANT、:45-56 from/to @Matches + 范围约束、
 *   main.ts:24-26 全局 ValidationPipe({ whitelist, forbidNonWhitelisted })。
 *
 * Usage: node reports-overview-stub.mjs --port 3202 --log <path>
 */
import http from 'node:http';
import { appendFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(arg('--port', '3202'));
const LOG = arg('--log', '/tmp/reports-overview-stub.log');

// 与 reporting.dto.ts:15 完全一致的严格 UTC 时刻正则。
const UTC_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ALLOWED = new Set(['from', 'to', 'currency']); // whitelist（forbidNonWhitelisted）

function validate(url) {
  const errors = [];
  for (const k of url.searchParams.keys()) {
    if (!ALLOWED.has(k)) errors.push(`property ${k} should not exist (forbidNonWhitelisted)`);
  }
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  if (!from || !UTC_INSTANT.test(from)) errors.push('from must be a UTC ISO-8601 instant ending in Z');
  if (!to || !UTC_INSTANT.test(to)) errors.push('to must be a UTC ISO-8601 instant ending in Z');
  if (!errors.length) {
    const f = Date.parse(from), t = Date.parse(to); // range constraint dto.ts:20-25
    if (!(Number.isFinite(f) && Number.isFinite(t) && f < t)) {
      errors.push('from must be a UTC instant strictly before to');
    }
  }
  return errors;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const line = `${new Date().toISOString()} ${req.method} ${req.url}`;
  try { appendFileSync(LOG, line + '\n'); } catch {}
  res.setHeader('content-type', 'application/json; charset=utf-8');

  if (u.pathname === '/api/v1/merchant/reports/overview') {
    const errors = validate(u);
    if (errors.length) {
      res.statusCode = 400;
      res.end(JSON.stringify({ statusCode: 400, message: errors, requestId: 'stub-400' }));
      return;
    }
    res.statusCode = 200;
    res.end(JSON.stringify({
      data: {
        mode: 'CONTROLLED_STUB_DTO_CONTRACT_ONLY',
        from: u.searchParams.get('from'),
        to: u.searchParams.get('to'),
        note: 'NOT real business data; DTO contract validation passed (200).',
      },
      requestId: 'stub-200',
    }));
    return;
  }
  // 其它端点：空列表/空对象信封，保证页面外壳不被其它 4xx 干扰。
  res.statusCode = 200;
  res.end(JSON.stringify({ data: Array.isArray(u.pathname.match(/s$|list$/)) ? [] : {}, requestId: 'stub-other' }));
});

server.listen(PORT, '127.0.0.1', () => {
  writeFileSync(LOG, `# reports-overview DTO-contract stub listening on ${PORT}\n`);
  process.stdout.write(`STUB_READY ${PORT}\n`);
});
