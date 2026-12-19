#!/usr/bin/env node
/**
 * D_FRONTEND Phase36 浏览器证据用「受控 stub 传输」。
 *
 * 重要声明：本 stub 只返回受控的空/错误信封，用于验证前端 UI 的状态机
 * （loading / error / empty / 未选择租户不请求 / 无假按钮），
 * 绝不用于证明业务数据真实性，绝不把 stub 响应标为真实能力。
 * 真实 API 字段/operationId 由源码与 vitest 白盒测试对照后端 controller 验证。
 *
 * 所有原本需要真实后端的 GET 统一返回 ok([]) 或受控 200 空信封；
 * 这样页面不会展示演示数据，只会进入 empty/error 态，可观察 fail-closed。
 */
import http from 'node:http';

const PORT = Number(process.env.STUB_PORT ?? 3102);

function ok(data, requestId = 'stub-req') {
  return { ok: true, data, request_id: requestId };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  res.setHeader('content-type', 'application/json');
  // 三方差异端点：若前端未显式带 tenantId，返回 422（验证不应发生，因为前端不发请求）。
  if (url.pathname.endsWith('/platform/reconciliation/differences')) {
    const tenantId = url.searchParams.get('tenantId');
    if (!tenantId) {
      res.statusCode = 422;
      res.end(JSON.stringify({ ok: false, error: { code: 'TENANT_SCOPE_REQUIRED', message: 'stub: tenantId required', request_id: 'stub-req', retryable: false } }));
      return;
    }
    // 受控空差异集：仅验证渲染路径与 minor+币种字段结构，不代表真实差异。
    res.end(JSON.stringify(ok({ mode: 'RECONCILIATION_DIFFERENCES', factMode: 'OBSERVATION_ONLY', differences: [] })));
    return;
  }
  // 平台总览：返回一组明确的受控计数字段，验证前端只渲染服务端键（非硬编码 148/$1,284,930）。
  if (url.pathname.endsWith('/platform/dashboard')) {
    res.end(JSON.stringify(ok({
      merchant_total: 3, merchant_active: 2, merchant_suspended: 1,
      product_published: 5, order_total: 7, payment_mode: 'MOCK_PAYMENT',
      payment_notice: 'STUB TRANSPORT — NOT REAL DATA. All transactions are simulated.',
      recent_merchants: [], recent_orders: [],
    }, 'stub-dashboard')));
    return;
  }
  // 用量对账单：受控未计价信封，验证 NOT_PRICED / monetaryEffect NONE 渲染。
  if (url.pathname.endsWith('/merchant/usage/bill')) {
    res.end(JSON.stringify(ok({
      tenantId: 'STUB_TENANT', from: url.searchParams.get('from'), to: url.searchParams.get('to'),
      unitsByMetric: {}, chargeStatus: 'NOT_PRICED', monetaryEffect: 'NONE', mode: 'INTERNAL_SIMULATION',
    }, 'stub-usage')));
    return;
  }
  // 默认：空列表/空详情，触发 UI 的 empty 态（fail-closed，无演示行）。
  res.end(JSON.stringify(ok([], 'stub-empty')));
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`D_FRONTEND stub API listening on 127.0.0.1:${PORT}\n`);
});
