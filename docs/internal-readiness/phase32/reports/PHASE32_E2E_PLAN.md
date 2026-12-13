# Phase32 商业链路浏览器 E2E 计划与说明

TASK_ID: GCOS-PHASE32-COMMERCE-E2E-001
执行人：impl-fe（按 team-lead 改派，仅编写 E2E，不再修改前端页面源码）
日期：2026-12-13

## 1. 交付物与边界

- 脚本：`scripts/phase32-commerce-e2e.mjs`
- 本报告：`docs/internal-readiness/phase32/reports/PHASE32_E2E_PLAN.md`
- 运行时产物（仅真实执行后生成）：`docs/internal-readiness/phase32/runtime/commerce-e2e-run/`
  - `E2E_RESULTS.json`、`E2E_CONSOLE.json`、`E2E_NETWORK.json`、`E2E_TRACE.json`
  - `MANIFEST.sha256`、`screenshots/<scenario>-<slug>.png`

边界：

- 复用 `scripts/phase30-browser-e2e.mjs` 的 Microsoft Edge headless + CDP page WebSocket 传输，不引入 playwright。
- 不修改任何前端页面源码、后端源码、Migration、冻结文件、测试断言。
- 不使用静态假数据充当真实结果；所有订单、退款、支付意图、租户、商品必须由真实 API 或显式传入的隔离环境 fixture 提供。
- `BLOCKED` 不等于 PASS；任何前置缺失、能力未开放、真实 BLOCKED 状态均按 BLOCKED 落盘，整体退出码非 0。
- 金额/币种只读取服务端返回值；脚本不计算应付金额。

## 2. Fail-closed 规则

场景出现下列任一情况会被标记为 BLOCKED，而不是跳过或伪装 PASS：

- 未传入真实公开店铺 slug / 商品不存在 / 公开店铺无 `has_digital_file` 商品。
- 缺少 buyer / merchant / platform / 第二租户 merchant / platform step-up 密码 / internal token / tenant id 等隔离环境凭据。
- `POST /buyer/carts/prepare`、`POST /buyer/checkout` 因 `checkout_attempt` / `quote_line` 等运行库缺表或同类 schema/runtime 前置错误返回 5xx/`INTERNAL_ERROR`。
- 买家履约 API 明确返回 `serviceFulfillmentStatus = BLOCKED_MIGRATION_0043`（Migration 0043 未授权执行/登记）。
- 退款申请被服务端业务策略拒绝，无法产生真实 refundId。
- Payment intake 缺少 `provider_event_inbox` / `checkout_attempt` 等前置证据。
- 平台登录需要 MFA 但未提供验证码。
- 跨租户读取没有返回 403/404 或明确拒绝码；这会被判为 FAIL/BLOCKED，绝不因拿到数据而 PASS。

任一 FAIL 或浏览器 console error（未被 `GCOS_E2E_CONSOLE_IGNORE_REGEX` 忽略）会使整体状态为 FAIL；只有 5 个场景全部 PASS 才输出 PASS。

## 3. 场景与断言矩阵

| 场景 | 真实 API（经浏览器 `/api/v1` rewrite） | DOM 断言 | BLOCKED 条件 |
|---|---|---|---|
| A 数字商品购买 | `GET /public/stores/:slug/products`、`POST /buyer/session`、`POST /buyer/carts/prepare`、`POST /buyer/checkout`、`POST /public/orders/:orderNo/pay`、`POST /public/orders/:orderNo/query`、`POST /public/orders/:orderNo/download-url` | 结算页展示真实商品名与表单；MOCK_ONLY 支付披露；订单详情页展示真实订单号与“可下载”；点击下载按钮 | 无商品/缺 buyer 凭据/缺 checkout_attempt/quote_line/未返回一次性 access token/服务端未授权下载 |
| B 数字服务履约 | `GET /buyer/orders/:orderNo/fulfillment` | 商户后台 `/dashboard/fulfillment/:orderNo` 展示 `data-testid="fulfillment-blocked"` 与 `BLOCKED_MIGRATION_0043`（若 API 仍 BLOCKED） | API 返回 `BLOCKED_MIGRATION_0043`、缺 service_order 前置、缺商户凭据 |
| C 退款申请/审核 | `POST /buyer/orders/:orderNo/refund-requests`、`GET /platform/refunds/`、`POST /platform/refunds/:refundId/review`、`POST /platform/refunds/:refundId/decision`、`GET /platform/auth/me` | 平台 `/platform/refunds` 真实列表中出现该 refundId | 退款申请被拒、缺平台凭据/二次验证密码/MFA、审核或决议失败 |
| D 支付事件幂等乱序 | `POST /internal/payment-events/`、`POST /internal/payment-events/worker/tick`、`GET /platform/ledger` | `/platform/reconciliation` 展示真实“财务账本”标题并发出 ledger 2xx 请求 | 缺 internal token/tenant id/paymentIntentId/证据前置；first ingest 非成功；duplicate 非 `DUPLICATE_NOOP`；乱序失败事件污染状态 |
| E 跨租户越权拒绝 | `GET /orders/:orderNo`（第二租户商户会话） | `/dashboard/orders/:orderNo` 显示无法访问/不存在/无权/403/404，且不泄露第一租户商品名 | 缺第二租户凭据；API 未拒绝；DOM 泄露订单商品 |

场景 A 成功产出的 `orderNo`、一次性 `accessToken`、`paymentIntentId`、金额币种会在浏览器内存中传递给 B/C/D/E；这些值不会写入日志或产物。

## 4. 运行方式

服务需由操作者先启动。工作区根目录执行：

```bash
node scripts/phase32-commerce-e2e.mjs \
  --web-base http://127.0.0.1:3000 \
  --api-base http://127.0.0.1:3102 \
  --out docs/internal-readiness/phase32/runtime/commerce-e2e-run \
  --store-slug <real-public-store-slug> \
  --product-id <optional-real-ulid> \
  --buyer-email <isolated-buyer@example.test> \
  --merchant-email <tenant-a-merchant@example.test> \
  --merchant-password <password> \
  --platform-email <platform-operator@example.test> \
  --platform-password <password> \
  --platform-confirm-password <step-up-password> \
  --platform-mfa <optional-6-digit-code> \
  --other-merchant-email <tenant-b-merchant@example.test> \
  --other-merchant-password <password> \
  --internal-token <PAYMENT_EVENT_INTAKE_TOKEN> \
  --tenant-id <tenant-a-ulid>
```

所有参数均有 `GCOS_E2E_*` / `GCOS_WEB_BASE_URL` / `GCOS_API_BASE_URL` 环境变量等价形式，详见脚本头注释。`--help` 可打印使用说明。

输出目录默认必须在工作区内；如需写到外部目录，须显式设置 `GCOS_E2E_ALLOW_OUTSIDE_WORKSPACE=true`，避免误写用户目录。

## 5. 凭据与隐私

- 脚本不记录请求 body、密码、CSRF token、quote token、订单 access token 或 internal token。
- 带 `access_token` 的 URL 在导航 trace 与网络产物中统一脱敏为 `[redacted]`。
- evidence 只记录订单号（非秘密）、状态码、错误码、服务端状态、过期秒数等非敏感字段；截图由真实运行时页面生成。

## 6. 已执行验证

- `node --check scripts/phase32-commerce-e2e.mjs`：PASS。
- `node scripts/phase32-commerce-e2e.mjs --help`：PASS。
- 按 team-lead 指示，本阶段不运行真实 E2E；集成阶段统一运行后再以脚本生成的 `E2E_RESULTS.json` 为唯一结论来源。
- 未执行 `pnpm --filter @gcos/web test` / `typecheck` 作为本改派任务门禁，因为本任务只新增 E2E 脚本与文档，不涉及 Web/API 源码；全量门禁由 team-lead 报告为已全绿。

## 7. 预期 BLOCKED 情况（隔离库当前事实）

- 隔离运行库缺少 `checkout_attempt` / `quote_line`：A 会在 prepare/checkout 阶段 BLOCKED；D 也会因缺少本地支付意图证据 BLOCKED。
- `service_order` / `service_order_event` 依赖 Migration 0043 且未授权执行：B 会在真实 API 返回 `BLOCKED_MIGRATION_0043` 后 BLOCKED，并校验前端呈现明确的 BLOCKED DOM。
- 上述 BLOCKED 是正确结果，不代表脚本失败或静态造假；需在权威库迁移/账本闭合后重跑才能取得 PASS。

## 8. 未闭合项

- 尚未在集成环境真实跑 5 场景；本交付仅为可执行 harness 与计划。
- 若平台审核账号未配置 refund decide 权限或 step-up 装置，C 会 BLOCKED。
- 若隔离环境没有第二个真实商户租户账号，E 会 BLOCKED。
- 三方对账差异端点仍未开放；D 仅验证账本读取与支付事件幂等，不虚报三方对账闭合。

## 5. 真实执行记录（team-lead，2026-12-13）

### 5.1 脚本自检
- `node --check scripts/phase32-commerce-e2e.mjs` → syntax OK。
- `--help` → 正常返回用法提示。

### 5.2 fail-closed 实跑（无 fixture / 无服务）
执行：
```
node scripts/phase32-commerce-e2e.mjs --out docs/internal-readiness/phase32/runtime/commerce-e2e-run-noservice \
  --store-slug "" --buyer-email "" --merchant-email "" --platform-email "" \
  --other-merchant-email "" --internal-token "" --tenant-id ""
```
真实结果（原日志 `evidence/P32_E2E_NOFIXTURE.log`）：
```
[BLOCKED] A/B/C/D/E — CDP_UNAVAILABLE: preflight web=false edge=true
status=BLOCKED total=5 PASS=0 FAIL=0 BLOCKED=5 allScenariosPassed=false
exit code = 1
```
结论：fail-closed 机制真实生效——缺服务/缺 fixture 时全部场景明确 BLOCKED，退出码非 0，**没有一个场景被伪装成 PASS**。

### 5.3 完整 E2E 未执行的真实原因（不虚报 PASS）
- 隔离运行库 `gcos_mvp05_rt_down_test` 实测缺 `checkout_attempt`/`quote_line`/`service_order`/`refund_request` 表，buyer/checkout 与数字服务履约链路在该运行库无法跑通；迁移验证库 `gcos_full_mig_verify_008` 虽有全部交易表，但未被配置为本次 API 运行库。
- 完整 5 场景还需真实隔离 fixture：公开店铺 slug + 数字商品、buyer/merchant/第二租户 merchant/platform 账号与密码、平台 step-up 密码、internal payment-event token、tenant id。本次会话未完成这些隔离环境编排。
- 依据任务书"若有外部依赖/授权限制必须如实标记 BLOCKED，不得虚报 PASS"，浏览器 E2E 判定为 **BLOCKED（缺运行期服务编排与 fixture）**，而非 PASS/PARTIAL。
- 一旦提供上述隔离服务与 fixture，脚本可直接执行；预期 A/D 可能因运行库缺表继续 BLOCKED，B 可能因 `BLOCKED_MIGRATION_0043` BLOCKED，均如实落盘。
