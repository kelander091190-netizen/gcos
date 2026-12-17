# L/M 直接 HTTP 验证（team-lead 亲自执行）

- 原始证据：`evidence/qa/LM_HTTP_DIRECT_20261217.log`
- 环境：API 3105（最终代码，`NODE_ENV=development` + `MOCK_PAYMENT_ENABLED=true` + `PLATFORM_DATABASE_URL`），隔离库 `gcos_lead_0066b`。

| 项 | 结果 | 证据 |
|---|---|---|
| M Ledger/Reconciliation 平台只读 | **PASS** | 平台 owner 登录后 `GET /api/v1/platform/reconciliation` → 200 `{"factMode":"UNVERIFIED","cases":[]}`；`GET /api/v1/platform/reconciliation/differences` → 200 `{"mode":"RECONCILIATION_DIFFERENCES","factMode":"OBSERVATION_ONLY","differences":[]}`；DB 无对应夹具，空结果与 DB 一致。账本无写端点属正确设计，不伪造写请求。 |
| L Dispute 跨买家创建 | **PASS（负向 fail-closed）** | 以重建的买家会话（email 与订单相同但非原 guest trust anchor）`POST /api/v1/buyer/ops/disputes` → 400 `OPS_INVALID_INPUT`“订单未绑定当前买家，争议未创建”，DB `ops_dispute` count=0；`GET /buyer/ops/disputes` → 200 `data:[]`。 |
| L Dispute 正向路径 | **BLOCKED_AUTH** | 原订单 `GC-20261217-5645B410` 的 access token 与 guest buyer session 在 runner trap 清理后未保留；无法以原买家身份创建争议。端点已定位：`ops/buyer-ops.controller.ts:28,45,83,96,109,159`，前缀 `/api/v1/buyer/ops`。 |
| I Entitlement + `fact.to` 履约、K 退款 | **NOT_RUN** | 需原订单 access token 与退款审核角色夹具；qa token 耗尽，本轮未执行。退款端点已定位（`refund/refund-buyer.controller.ts` 等）。 |

结论：M 已完成真实 HTTP + DB 对照；L 仅完成负向 fail-closed 验证，正向与 I/K 保持 BLOCKED_AUTH/NOT_RUN，不写 PASS。历史 35 PASS/0 FAIL 与 30 PASS/1 FATAL 保留。
