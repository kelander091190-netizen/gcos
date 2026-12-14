# BACKEND EVIDENCE — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001 第一阶段后端行号级实证

- 生成：2026-12-15；**由 team-lead 接管落盘**（backend-lead 因团队运行三次中断、多次 nudge 未落盘，按用户第 4 项指令接管未完成条目）
- 性质：只读源码实证，未改任何源码/Migration/DB/配置；未连生产/真实 Provider/资金；`COMMERCIAL_RELEASE = NOT_READY` 不变。
- 行号来源：本轮实读 `apps/api/src` 源码（`grep -n` + `sed` 复核），每行号均为本轮实测，非 Phase37 矩阵摘录。
- 分类口径：A = 源码功能完整、仅缺产品级 E2E；B = 冻结边界内可内部补齐；C = 外部依赖/资金/授权阻断不可内部闭合。

## 0. 冻结边界核验（只声明，未修改）

| 冻结项 | 实证 | 结论 |
|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `result.fact.to` 为唯一状态出口（:102/:499）；`payment-intake.service.ts:124` 写 `fact.to`、:308 判 `fact.to !== 'succeeded'` 才不结算 | 未改，ORD-007 不得新增第二履约出口 |
| `apps/api/src/auth/session.guard.ts` | SHA-256 `ae4ce7cd…7034d7de`（team-lead 本轮实测 MATCH） | 未改 |
| `apps/api/src/platform/platform.guard.ts` | SHA-256 `1f2cf6c2…a19bcaa2b81`（MATCH） | 未改 |
| payment.ts / webhook.ts / amount.ts、0006/0013/0014/finalize 签名、intent 白名单、退款语义 | 未触碰 | 冻结 |

---

## 1. SUB-001~004 订阅（源码已实现，推翻"未实现"误判）

真实源码（本轮实测存在）：
- `apps/api/src/unified/subscription.ts`：`SUBSCRIPTION_STATES`（:21-22，5→8 态）、`transitionSubscription`（:178）、`applyRenewal`（:258，:309 调用 transition）、`evaluateEntitlement`（:329）、`previewPlanChange`（:376）、`applyPlanChange`（:432，:438 preview → :442 transition）。
- `apps/api/src/unified/subscription.controller.ts`：`@Controller('merchant/subscription')`（:32），路由 `@Get()` :37 / `@Post()` :53 / `@Post('transitions')` :72 / `@Post('renewals')` :91 / `@Post('plan-change')` :111 / `@Get('entitlement')` :130 / `@Post('plan-preview')` :148 / `@Get('events')` :163。
- 领域与测试：`subscription.service.ts`、`subscription.repository.ts`、`subscription.dto.ts`、`subscription-lifecycle.test.ts` 均存在。

| ID | 需求 | 后端实证 | 缺口 | 分类 |
|---|---|---|---|---|
| SUB-001 | 套餐与功能 entitlement | `evaluateEntitlement` subscription.ts:329；`@Get('entitlement')` controller:130 | 产品级 E2E；默认 InMemory（`unified.module.ts:45-53`）；真实资金接线未授权 | B（源码完整、E2E+持久化缺） |
| SUB-002 | 订阅生命周期与账单 | `transitionSubscription`:178 / `applyRenewal`:258；`@Post('renewals')`:91 | 同上；真实账单属 C | B |
| SUB-003 | 套餐升级/降级/取消 | `previewPlanChange`:376 / `applyPlanChange`:432；`:111/:148` 路由 | 同上 | B |
| SUB-004 | 套餐权限执行 | `evaluateEntitlement`:329 + 9 路由鉴权 | 强制点覆盖、产品级验证 | B |

> 历史"SaaS 订阅未实现 / 全局 grep subscription=0"结论被本轮行号实证**推翻**，改为"源码已实现，缺产品级验证与真实资金接线"。

---

## 2. USAGE-001~003 用量计量（源码已实现，无真实计费）

真实源码：
- `apps/api/src/unified/usage-metering.ts`：`InMemoryUsageRepository`（:14）、quota 逻辑（:102）。
- `apps/api/src/unified/usage.controller.ts`：`@Controller('merchant/usage')`（:18），路由 `@Post('events')`:23 / `@Get('quota')`:38 / `@Get('bill')`:58。
- `usage.repository.ts`、`usage.service.ts` 存在；流程 usage event → PG 幂等写入 → unpriced statement（真实 PG 模式需 `SUBSCRIPTION_PERSISTENCE_MODE=postgres`，默认 InMemory，见 DATABASE_EVIDENCE）。

| ID | 后端实证 | 缺口 | 分类 |
|---|---|---|---|
| USAGE-001 资源事件计量 | `usage-metering.ts:14,102`；`@Post('events')`:23 | 产品级幂等 E2E 未跑（qa 标 SKIP，PG 集成 28P01 阻断） | A（内部）/ C（真实计费） |
| USAGE-002 额度警告超额 | quota:102；`@Get('quota')`:38 | 限额触发/警告/超额产品级未跑 | A（内部） |
| USAGE-003 资源费用账单 | `@Get('bill')`:58；unpriced statement | NOT_PRICED/NONE/monetaryEffect 无；真实计价属资金授权阻断 | A（内部 unpriced）/ C（真实计价） |

---

## 3. 后端主责的 23 项 B? 收敛（行号实证）

| ID | 源码/行号实证 | API / 调用关系 | 缺口 | 分类裁决 |
|---|---|---|---|---|
| AUTH-002 邮箱验证与滥用防护 | `apps/api/src/auth/account-security.controller.ts:64 @Controller('auth')`、`:71 @Post('email-verification/request')`、`:89 @Post('email-verification/confirm')`；service `account-security.service.ts` | 内部端点+token+限流齐 | 真实邮件送达=外部授权阻断；滥用负向 E2E 未跑 | **A（内部）/ C（真实渠道）**；与 SECURITY_EVIDENCE 的 A 判定一致，解决 DATABASE_EVIDENCE 标 B? 的冲突 → 取 A |
| AUTH-004 多因素认证 | 同 controller `:143 @Post('mfa/enroll')`、`:151 confirm`、`:169 unbind`、`:192 step-up/challenge`、`:227/:249 recovery` | MFA 内核齐 | enforce 默认 shadow（`mfa-enforcement-mode.ts:31`），商业 enforce=BLOCKED_AUTH；真实因子隔离 7/7 PASS（见 SECURITY_EVIDENCE） | A 内核 / BLOCKED_AUTH(enforce) |
| AUTH-005 密码重置与账户恢复 | controller `:107 @Post('password-reset/request')`（summary 明标 fail-closed; simulation opt-in only）、`:125 confirm` | token 一次性+限流 | 真实投递授权阻断 | A（内部）/ C（真实渠道） |
| AUTH-008 数据导出与账户关闭 | `identity/account-lifecycle.controller.ts:39 @Get('current')`、`:56 export-request`、`:75 closure-request`、`:98 verify`、`:118 grace`、`:138 close` | 个人账户生命周期编排完整 | export no payload yet；**不得冒充租户级（见 TEN-007）** | A（个人编排）/ B（payload） |
| FIN-003 三方对账 | `apps/api/src/financial-ledger/`（59 TS 文件，reconciliation 相关）；只读差异端点存在 | 对账差异只读 API | 真实 Provider 对账=外部阻断；产品级未跑 | B（内部）/ C（真实对账） |
| FIN-006 差异工单与升级 | 同上 financial-ledger 领域 | 差异工单设计存在 | 独立升级流程未运营化 | B |
| NOT-002 通知队列与送达日志 | `apps/api/src/ops/`（63 TS），`outbox-mode.ts:12-18` 默认 memory，PG 模式 `OPS_OUTBOX_MODE=shadow|postgres` | outbox 内部实现 | 重启丢失（内存）；默认切换需授权 | B（durable 表已在，切默认需授权） |
| ORD-005 委托履约阶段 | `apps/api/src/fulfillment/`（11 TS，含 `.state-machine.ts`/`.repository.ts`） | 履约阶段领域实现 | 完整里程碑 P0.5 降级；运行态未验证 | B |
| ORD-009 退款申请与售后入口 | `apps/api/src/refund/refund-buyer.controller.ts:49 createRefundRequest`、`:62 refunds.requestRefund`、`:92 createRefundRequestByOrderNo` | buyer 退款申请入口真实 | 真实退款受 Provider 阻断；422 权威证据缺失（Phase24 历史） | B（入口）/ C（真实退款） |
| ORD-010 订单沟通与争议 | `apps/api/src/order/`（14 TS）+ ops dispute 状态机 | 内部争议状态投影 | 真实拒付/争议需 Provider dispute Webhook | B（内部）/ C（真实争议） |
| OPS-001 应用与基础设施监控 | `apps/api/src/ops/` 监控读面 | `/platform/*` 运营读面 | ready 探针假阳性 | B |
| OPS-002 关键业务告警 | 同上 ops 告警实现 | 告警读面 | 同上 | B |
| OPS-003 事故管理 | `apps/api/src/unified/incident.controller.ts:37 @Controller('platform/ops/incidents')`、`:44 platformIncidentList`；`incident.service.ts:30 class`、`:33 create`、`:87 transition`、`:99 transitionIncident`；`incident-write-gate.test.ts:21-25` 13 操作 ENFORCED 绑定 incident_mutation + HIGH_RISK_STEP_UP | 平台事故+ SLA（due date 派生自 append-only event log） | 产品级 API+DB+浏览器未跑（qa SKIP + PG 28P01 FAIL_ENV） | B（源码完整缺 E2E） |
| ORD-007 验收与自动完成 | `payment-intake.service.ts:124` 写 `fact.to`、`:308` 判 `fact.to !== 'succeeded'` 才不结算 | 自动完成必须走 `fact.to` 唯一出口 | 验收触发自动完成的产品级 E2E 未跑；不得绕过冻结出口 | A（源码）/ 需 E2E；不得新增第二出口 |
| TEN-007 租户导出与关闭 | **全库无 tenant export/close 路由**（本轮 grep `tenant.*(export\|close\|delete)` controller 0 命中）；仅 `account-lifecycle.controller.ts` 个人级 export-request/closure-request | — | **GAP：租户级导出/关闭 API 不存在**，个人账户生命周期不得冒充 | **B（源码缺口，需新增独立租户级 API）** |
| STORE-006 SEO 后端 | `store.controller.ts:12 @Controller('store')`、`:18 @Get`、`:27 @Post`、`:36 @Patch(':id')`、`:46 publish`、`:55 pause`、`:64 resume`；无 sitemap/robots 路由 | 店铺 CRUD 真实；SEO 仅元数据层 | sitemap.ts/robots.ts 0 命中（frontend/architecture 实证） | B（后端店铺接口齐，SEO 路由缺） |
| STORE-007 品牌主题后端 | `store.controller.ts` + `website.controller.ts` theme-presets/settings；`lib/w3/api.ts` 消费 | 主题预设 GET/PATCH 真实 | 深度定制有限、无浏览器证据 | A（后端接口）/ B（深度） |

> CAT-004（数字商品文件关联）：DB 侧复合 FK + FORCE RLS 已闭合（见 DATABASE_EVIDENCE:115），后端 `product.service.ts`/`file.service.ts` 存在；缺口为 purchase 端到端越权负向 → B。
> SEC-001~007、AUTH-006/007、TEN-003/004 的安全判定以 SECURITY_EVIDENCE 为主责（本文件不重复裁决）。

---

## 4. 8 项 IMPLEMENTED_NOT_VERIFIED 后端接口关系汇总

| ID | 后端 API | 权限/guard | Repository/DB | 测试 | 产品级判定 |
|---|---|---|---|---|---|
| FEE-007 | 费率引擎（fee engine BigInt 版本化） | 平台/商户作用域 | fee_snapshot（0052 FILE_CREATION_ONLY） | 领域+适配器 45/45 PASS | SKIP（qa） |
| NOT-003 | 通知偏好/退订内部状态 | 登录态 | outbox 默认 memory | 领域 PASS | SKIP |
| OPS-003 | `platform/ops/incidents` | PLATFORM_OWNER/ADMIN + HIGH_RISK_STEP_UP | incident.repository.ts | incident-write-gate 13/13 PASS | SKIP + PG FAIL_ENV |
| ORD-007 | payment-intake `fact.to` | 冻结 PAY-SM | payment 投影 | 领域 PASS | SKIP |
| TEN-007 | **无租户级 API（GAP）** | — | — | account-lifecycle 个人级有测试 | SKIP |
| USAGE-001 | `merchant/usage/events` | 租户 GUC | InMemoryUsageRepository 默认 | 领域 PASS | SKIP |
| USAGE-002 | `merchant/usage/quota` | 租户 GUC | 同上 | 领域 PASS | SKIP |
| USAGE-003 | `merchant/usage/bill` | 租户 GUC | unpriced statement | 领域 PASS | SKIP |

---

## 5. 边界声明

- 本组结论为**内部工程实证**，非商业发布；所有默认 InMemory 未切换 PG，所有 Migration 未注册权威账本/未在生产执行。
- 真实 Provider / 资金 / 退款 / KYB / 真实邮件短信均未连接。
- 分类裁决需经 ChatGPT 独立审查后方可进入任何实施；本轮不做代码修改。
- `COMMERCIAL_RELEASE = NOT_READY`。
