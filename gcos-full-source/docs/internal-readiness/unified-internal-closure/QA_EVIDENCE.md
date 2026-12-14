# QA_EVIDENCE — 8 项 IMPLEMENTED_NOT_VERIFIED 独立实测证据

- 任务：`GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001` / Task #43
- 执行人：qa-lead（独立 QA）
- 执行日期：2026-12-15
- 性质：只读源码实证 + 隔离环境实际执行；未改权威源码、Migration、DB、配置、测试断言；未连生产、真实 Provider、真实资金、真实邮件/短信。
- 硬边界：`SKIP` 不计 PASS；单元测试/领域测试/InMemory/INTERNAL_SIMULATION 不等于产品级 `IMPLEMENTED_AND_VERIFIED`；PG16 环境凭据失败不得写成产品 PASS。
- 总判定：**8/8 项产品级 E2E 均未达到 `IMPLEMENTED_AND_VERIFIED` 证据门槛**。内部实现证据有 45/45 PASS；隔离 PG16 集成附加证据 8/8 FAIL（28P01 环境凭据阻塞）。

## 1. 实际执行环境

| 项目 | 实际值 |
|---|---|
| Node | `v22.23.4` |
| pnpm | 可用 |
| API 包 | `@gcos/api` |
| 隔离 PG16 容器 | `gcos-mvp05-s2-pg16-test`，端口 `55432`，LISTENING |
| 隔离 Redis 容器 | `gcos-rt-redis`，端口 `16379`，LISTENING |
| PG 目标库 | `gcos_phase8_e2e_pg16_rt_001` |
| PG 管理员用户 | `gcos_test_admin`（来自容器环境变量 `POSTGRES_USER`） |
| API 应用用户 | `gcos_app`（集成测试连接失败，SQLSTATE `28P01`） |
| Web/API 开发服务端口 | `3000`/`3102` 未发现 LISTENING，浏览器 E2E 未执行 |
| 真实外部渠道 | 未连接；真实邮件/短信/支付/计价均不在本轮范围 |

## 2. 实际执行命令与原始证据

### 2.1 单元/领域/适配器/静态写门测试（实际执行）

```bash
cd "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" && \
CI=1 pnpm --filter @gcos/api exec vitest run \
  src/unified/unified-domain.test.ts \
  src/unified/unified-persistence.test.ts \
  src/unified/incident-write-gate.test.ts \
  src/fees/fee-snapshot.adapter.test.ts \
  --reporter=verbose --no-color
```

原始日志：`docs/internal-readiness/unified-internal-closure/evidence/QA_EVIDENCE_UNIT_DOMAIN.log`
SHA-256：`efccb3457109637f0c1b053eed5a470dc31075b1d4951e041d5153cd08a5e0ff`
关键输出：

```text
Test Files  4 passed (4)
     Tests  45 passed (45)
Duration  2.75s
UNIT_DOMAIN_EXIT=0
```

覆盖用例摘录：`usage metering domain > records idempotently and reports quota states`、`usage metering domain > rejects invalid events and builds unpriced bills`、`fee simulation domain > calculates merchant-borne fees as internal simulation only`、`incident and SLA domain > computes SLA breach and escalation`、`order acceptance domain > accepts only after the auto-accept window and protects disputes/refunds`、`notification preference domain > honours unsubscribe and keeps security notices on internal channel`、`tenant lifecycle domain > blocks closure under legal hold or open business and builds scoped exports`、`in-memory adapter is idempotent by snapshotKey and never mutates history`、`Postgres adapter appends with ON CONFLICT DO NOTHING and no UPDATE/DELETE`、`create and transition declare write permission + high-risk step-up metadata`。

定性：仅证明内部领域/InMemory/适配器/静态元数据实现存在且通过；**不能**替代产品级 E2E，不能证明真实 API+DB+浏览器闭环。

### 2.2 隔离 PG16 集成测试（实际执行）

```bash
UNIFIED_PG_RUNTIME=1 UNIFIED_PG_HOST=127.0.0.1 UNIFIED_PG_PORT=55432 \
UNIFIED_PG_ADMIN_USER=gcos_test_admin \
UNIFIED_PG_ADMIN_PASSWORD='<redacted>' \
APP_DB_PASSWORD='<redacted>' \
CI=1 pnpm --filter @gcos/api exec vitest run \
  src/unified/unified-postgres.integration.test.ts \
  --reporter=verbose --no-color
```

原始日志：`docs/internal-readiness/unified-internal-closure/evidence/QA_EVIDENCE_PG_INTEGRATION.log`
SHA-256：`8a6e818eacd6c7e2f37a24f18277bc89970ccda1d4d991f51d67e6ac65f5a63d`
关键输出：

```text
× ... password authentication failed for user "gcos_app"
Serialized Error: code: '28P01', severity: 'FATAL', routine: 'auth_failed'
Test Files  1 failed (1)
     Tests  8 failed (8)
PG_INTEGRATION_EXIT=1
```

日志末尾另记录 `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL Command "vitest" not found`（管道尾噪声）；核心失败点仍为 `gcos_app` 认证失败。定性：**FAIL_ENV / BLOCKED（环境凭据）**，不是产品断言失败，不能写 PASS，也不能算产品 E2E 通过。

## 3. 唯一 ID 对账

| 来源 | 结果 |
|---|---|
| `IMPLEMENTED_NOT_VERIFIED_8_ACCEPTANCE.md:15-24` | 官方 8 项：FEE-007、NOT-003、OPS-003、ORD-007、TEN-007、USAGE-001、USAGE-002、USAGE-003 |
| `UNIFIED_136_BASELINE.md:26` | 与上述 8 项一致；USAGE-001/002/003 为初版遗漏后补出 |
| `PARTIAL_56_RECONCILIATION.md:68-74` | 8 项均只计 `IMPLEMENTED_NOT_VERIFIED`，不重复计入 PARTIAL |
| 本文件 | 8 项逐项实证，无新增/删减/重复 ID |

## 4. 逐项实证与判定

### 4.1 FEE-007 费率模拟与审计

- 源码：`apps/api/src/unified/fee-simulation.ts:48 simulateFee`；`FeeSimulationInput/Result/Outcome` 在 `:12/:23/:35`；费用快照适配器测试 `apps/api/src/fees/fee-snapshot.adapter.test.ts`。
- API 路由：未发现独立费率模拟 HTTP 路由；平台设置仅有 `FeeRulesPanel`（`FRONTEND_EVIDENCE.md:277`）。
- DB/Repository/Migration：`fee_snapshot`（`infrastructure/db/0052_phase33_fee_rules.sql:39`），字段注释 `:80/:82/:84`，CHECK `:63`，索引 `:69-74`；`DATABASE_EVIDENCE.md:276-278` 记 0052 未注册账本、未切默认。
- 前端：`platform/(console)/settings/page.tsx:104-106` FeeRulesPanel；未见费率模拟端点真实调用（`FRONTEND_EVIDENCE.md:277`）。
- 执行测试：`QA_EVIDENCE_UNIT_DOMAIN.log` 中 fee simulation 2 项 + fee snapshot adapter 6 项 PASS。
- 原始输出摘录：`fee simulation domain > calculates merchant-borne fees as internal simulation only` PASS；`Postgres adapter appends with ON CONFLICT DO NOTHING and no UPDATE/DELETE` PASS；`service skips persistence when the simulation fails` PASS。
- 判定：`PASS/FAIL/SKIP = SKIP`；内部证据 PASS，产品级“配置费率→模拟报价→审计落库→浏览器可查”未执行。
- 缺口：无专门前端模拟页、无产品级 API+DB+浏览器链路、真实费率/资金属授权阻断。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.2 NOT-003 通知偏好与退订

- 源码：`apps/api/src/unified/notification-preferences.ts:29 canNotify`、`:52 unsubscribed`、`:56 applyUnsubscribe`；安全类不可退订见 `:38`。
- API 路由：现有通知列表/已读端点如 `GET /platform/ops/notifications`、`POST /platform/ops/notifications/:id/read`（`ops/platform-ops.controller.ts:457/492`），未发现偏好/退订专用 HTTP 路由。
- DB/Repository/Migration：`ops_outbox_entry`（`0031:21`）、`ops_notification`（`0032:75`）、平台 setting 偏好（`0050:244`）；默认 InMemory（`DATABASE_EVIDENCE.md:280-283`）。
- 前端：`dashboard/settings/account` 无偏好 Tab；通知页仅列表（`FRONTEND_EVIDENCE.md:278`）。
- 执行测试：`QA_EVIDENCE_UNIT_DOMAIN.log` 中 `notification preference domain > honours unsubscribe and keeps security notices on internal channel` PASS。
- 判定：`PASS/FAIL/SKIP = SKIP`；真实邮件/短信送达未连接，产品级偏好/退订 UI+API 链未跑。
- 缺口：偏好持久化默认 memory；缺偏好/退订 UI 与隔离 E2E；真实渠道 `BLOCKED_EXTERNAL`。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.3 OPS-003 事故管理

- 源码：`apps/api/src/unified/incident.ts:43 createIncident`、`:73 transitionIncident`；`sla.ts:31 computeSlaStatus`、`:71 planSlaEscalation`；`incident.service.ts:30 IncidentService`；`incident-write-gate.test.ts:46-49` 静态写门断言。
- API 路由：`IncidentController`（`incident.controller.ts:37`）：`GET /platform/ops/incidents`（`:43`）、`GET /platform/ops/incidents/:id`（`:53`）、`POST /platform/ops/incidents`（`:63`）、`POST /platform/ops/incidents/:id/transitions`（`:80`）。
- DB/Repository/Migration：`ops_incident`（`infrastructure/db/0044_subscription_usage_and_incident.sql:78`）、`ops_incident_event`（`:90`）、索引 `:101-104`；`PostgresIncidentRepository`（`postgres-unified.repository.ts:341`）。
- 前端：`platform/(console)/incidents/page.tsx:32,42`、`incidents/[id]/page.tsx:16,42`，真实调用 `POST /platform/ops/incidents`、`GET`、`transitions_post`（`FRONTEND_EVIDENCE.md:279`）。
- 执行测试：领域/SLA/写门/持久化 PASS；PG 集成 `persists incident state and SLA history...`、`refuses an illegal incident transition...` 因 28P01 FAIL。
- 原始输出摘录：`incident and SLA domain > computes SLA breach and escalation` PASS；`create and transition declare write permission + high-risk step-up metadata` PASS；PG 日志 `password authentication failed for user "gcos_app"`。
- 判定：`PASS/FAIL/SKIP = SKIP`；附加 PG 集成 `FAIL_ENV`。API+DB+浏览器事故创建→升级→关闭未跑通。
- 缺口：PG 应用凭据不可用；浏览器 E2E 未执行；无生产告警/值班真实接线。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.4 ORD-007 验收与自动完成

- 源码：`apps/api/src/unified/order-acceptance.ts:24 evaluateAutoAcceptance`；履约 `fulfillment/fulfillment.state-machine.ts`、`fulfillment.service.ts`（`ARCHITECTURE_EVIDENCE.md:284`）；`fact.to` 唯一履约出口冻结。
- API 路由：`FulfillmentController`（`fulfillment.controller.ts:19`）：`POST /merchant/fulfillment/orders`（`:61`）、`GET /merchant/fulfillment/orders`（`:82`）、`GET /merchant/fulfillment/orders/:orderNo`（`:98`）、`POST /merchant/fulfillment/orders/:orderNo/events`（`:127`）。
- DB/Repository/Migration：`order_fulfillment_bridge`、`checkout_attempt`、`guest_order_trust_anchor`、`gcos_quote_order_finalize`（`DATABASE_EVIDENCE.md:290-293`）。
- 前端：`dashboard/fulfillment/page.tsx:59` 只读，真实调用 `GET /merchant/fulfillment/orders`；写操作冻结（`FRONTEND_EVIDENCE.md:280`）。
- 执行测试：`order acceptance domain > accepts only after the auto-accept window and protects disputes/refunds` PASS。
- 判定：`PASS/FAIL/SKIP = SKIP`；验收触发自动完成的 API+DB+浏览器 E2E 未执行，且不得绕过 `fact.to` 唯一出口。
- 缺口：运行态自动完成未验证；写操作需授权；负向（争议/退款保护）仅领域级。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.5 TEN-007 租户导出与关闭

- 源码：`apps/api/src/unified/tenant-lifecycle.ts:21 evaluateTenantClosure`、`:56 buildExportScope`；`account-lifecycle` 仅个人账户生命周期（`ARCHITECTURE_EVIDENCE.md:285`、`SECURITY_EVIDENCE.md:208`）。
- API 路由：`MerchantAccountLifecycleController`（`identity/account-lifecycle.controller.ts:34`）有 `POST /merchant/account-lifecycle/export-request`（`:56`）、`POST /merchant/account-lifecycle/closure-request`（`:75`）、`POST /merchant/account-lifecycle/close`（`:138`）；平台 legal-hold `:161-190`。未发现 tenant 级 export/close API。
- DB/Repository/Migration：`merchant_invitation`（`0046:40`）、`membership`（`0001:63`）；`DATABASE_EVIDENCE.md:295-298` 记默认 memory/RBAC 不完整。
- 前端：无租户导出/关闭入口，未见相关 API 调用（`FRONTEND_EVIDENCE.md:281`）。
- 执行测试：`tenant lifecycle domain > blocks closure under legal hold or open business and builds scoped exports` PASS。
- 判定：`PASS/FAIL/SKIP = SKIP`；个人账户生命周期不得冒充租户导出/关闭。
- 缺口：租户级 API/UI 未实证存在；legal-hold/open business 仅领域断言；无产品级租户隔离导出 E2E。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.6 USAGE-001 资源事件计量

- 源码：`apps/api/src/unified/usage-metering.ts:69 createUsageMeteringService`、`:14 InMemoryUsageRepository`；`usage.service.ts:31 UsageService`；`usage.repository.ts:3 USAGE_REPOSITORY`。
- API 路由：`UsageController`（`usage.controller.ts:18`）：`POST /merchant/usage/events`（`:23`）、`GET /merchant/usage/quota`（`:38`）、`GET /merchant/usage/bill`（`:58`）。
- DB/Repository/Migration：`usage_event`（`infrastructure/db/0044_subscription_usage_and_incident.sql:63`），字段 `:66-68`，UNIQUE(tenant_id,event_id) `:71`，FORCE RLS `:111-112`，策略 `:126`，grant `:141`；`PostgresUsageRepository`（`postgres-unified.repository.ts:277`）。
- 前端：`subscription/page.tsx` billing Tab → `UsageStatementPanel.tsx:59`；真实调用 `GET /merchant/usage/bill`（`FRONTEND_EVIDENCE.md:282`）。
- 执行测试：领域/持久化 PASS；PG 集成 `keeps usage metering idempotent at the database level` FAIL（28P01）。
- 原始输出摘录：`usage metering persistence slice > records once and ignores an idempotent replay` PASS；PG 日志 `Object.record src/unified/usage-metering.ts:96` → `password authentication failed for user "gcos_app"`。
- 判定：`PASS/FAIL/SKIP = SKIP`；附加 PG 集成 `FAIL_ENV`。产品级“事件重放只记一次 + statement 生成”未通过。
- 缺口：`USAGE_REPOSITORY` 默认 InMemory（`unified.module.ts:55-58`）；领域返回 `INTERNAL_SIMULATION`；PG 凭据阻塞；跨租户负向未跑。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.7 USAGE-002 额度、警告与超额

- 源码：`apps/api/src/unified/usage-metering.ts:52 QuotaDecision`、`:102-120 quota()`，状态 `OK/WARNING/EXCEEDED`，阈值 0.8（`DATABASE_EVIDENCE.md:306`）。
- API 路由：`GET /merchant/usage/quota`（`usage.controller.ts:38`）；前端未见独立额度 UI。
- DB/Repository/Migration：复用 `usage_event`（`0044:63`），FORCE RLS `:111-112/126`。
- 前端：`UsageStatementPanel.tsx` 仅展示 `GET /merchant/usage/bill`；额度/超额提示未前端展示（`FRONTEND_EVIDENCE.md:283`）。
- 执行测试：`usage metering domain > records idempotently and reports quota states` PASS；`usage metering persistence slice > computes WARNING then EXCEEDED quota states from stored units` PASS。
- 判定：`PASS/FAIL/SKIP = SKIP`；产品级限额触发/警告/超额 API+DB+浏览器链路未跑。
- 缺口：默认 InMemory；无真实额度强制；前端无独立额度 UI；真实计费属资金授权。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

### 4.8 USAGE-003 资源费用账单

- 源码：`apps/api/src/unified/usage-metering.ts:59-67 UsageBill`、`buildBill`（`:122-143`），`chargeStatus:'NOT_PRICED'`、`monetaryEffect:'NONE'`、`mode:'INTERNAL_SIMULATION'`。
- API 路由：`GET /merchant/usage/bill`（`usage.controller.ts:58`）；`api-endpoints.ts:176/1217`。
- DB/Repository/Migration：无账单表；计量源 `usage_event`（`0044:63`）；unpriced statement 为领域对象（`DATABASE_EVIDENCE.md:309-312`）。
- 前端：`UsageStatementPanel.tsx:9-10,77-78,144-145`，真实调用 `GET /merchant/usage/bill`，明确 NOT_PRICED/NONE（`FRONTEND_EVIDENCE.md:284`）。
- 执行测试：`usage metering domain > rejects invalid events and builds unpriced bills` PASS；`usage metering persistence slice > never prices a usage statement` PASS。
- 判定：`PASS/FAIL/SKIP = SKIP`；unpriced statement 产品级 E2E 未跑，真实计价/账单属授权阻断。
- 缺口：无真实费用计算、无真实账单/发票；不得把 unpriced statement 包装为商业账单。
- 是否达到 `IMPLEMENTED_AND_VERIFIED`：**否**。

## 5. 汇总

| ID | 内部证据 | 产品级 E2E | PASS/FAIL/SKIP 主判定 | 附加 PG 集成 | 达 IAV |
|---|---|---|---|---|---|
| FEE-007 | 领域+适配器 PASS | 未运行 | SKIP | 不适用 | 否 |
| NOT-003 | 领域 PASS | 未运行 | SKIP | 不适用 | 否 |
| OPS-003 | 领域+写门 PASS | 未运行 | SKIP | FAIL_ENV(28P01) | 否 |
| ORD-007 | 领域 PASS | 未运行 | SKIP | 不适用 | 否 |
| TEN-007 | 领域 PASS | 未运行 | SKIP | 不适用 | 否 |
| USAGE-001 | 领域+持久化 PASS | 未运行 | SKIP | FAIL_ENV(28P01) | 否 |
| USAGE-002 | 领域+持久化 PASS | 未运行 | SKIP | 同计量源，未单独跑 | 否 |
| USAGE-003 | 领域+持久化 PASS | 未运行 | SKIP | 不适用 | 否 |

- PASS：0/8（产品级）
- FAIL：0/8（产品级断言）；附加 PG 环境失败 1/1 测试文件、8/8 用例
- SKIP：8/8（产品级 E2E 未运行，不计 PASS）
- 可提升为 `IMPLEMENTED_AND_VERIFIED` 的项：**0 项**。按当前证据，所有 8 项均仍保持 `IMPLEMENTED_NOT_VERIFIED`。

## 6. 结论与后续

本轮真实执行了 4 个测试文件（45/45 PASS）和 1 个 PG16 集成测试文件（8/8 FAIL_ENV），证据已落盘。内部实现证据充分但不等于产品验收通过；产品级 API+DB+浏览器闭环未执行，PG16 应用凭据失败，真实渠道/资金/计价未连接。因此 QA 独立结论为：**8 项均 NOT VERIFIED，维持 IMPLEMENTED_NOT_VERIFIED，不得进入 IMPLEMENTED_AND_VERIFIED，COMMERCIAL_RELEASE = NOT_READY 不变**。

后续如需提升状态，必须先提供可用隔离 `gcos_app` 凭据或重建应用角色，再逐项跑通对应 API+DB+浏览器 E2E，并保留命令、stdout/stderr、退出码、日志 SHA-256；真实邮件/短信/支付/计价项仍须外部授权，Mock/InMemory/INTERNAL_SIMULATION 不得冒充 LIVE。
