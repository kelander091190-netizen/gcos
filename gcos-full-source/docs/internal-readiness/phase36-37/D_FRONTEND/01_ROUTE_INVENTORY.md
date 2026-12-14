# D 组 · Phase36/37 前端路由与页面现状清单（Task #5）

- TASK_ID：Phase36+Phase37 统一实施 / D 组 frontend-lead / TaskList #5「D组前端现状调查」
- 生成时间：2026-12-13（UTC 15:18）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 结论：**D 组范围内 54 个路由（商户 26 + 平台 console 27 + 平台登录 1）完成源码级盘点。多数页面通过 `SimpleTablePageView` + `useApiList`/`ApiTable` 走真实 API，但存在 1 个死链接（`/platform/trust`）、1 处误导性文案（`Provider authoritative`）、3 个静态展示面（平台总览/系统运维/功能开关组合卡片）、2 个尚未接线的真实后端端点（`reconciliation/differences`、`merchant/usage/bill`），以及 5 项能力横幅缺口未解除。浏览器运行态证据尚未采集，本清单只声明 SOURCE_EXTRACTED。**

---

## 0. 调查方法与证据口径

| 项 | 说明 |
|---|---|
| 扫描范围 | `apps/web/src/app` 共 **86** 个 `page.tsx`；D 组负责 54 个（商户 26、平台 console 27、平台登录 1）；C 组 W3 建站 9 个（`/dashboard/website/*`）不在本清单内；买家端 15 + 营销 7 + `/portal` 1 非本组本次范围。 |
| 数据来源判定 | 逐页静态审计：① 直接 `useApiList`/`useApiDetail`/`apiGet`/`apiPost`；② `ApiTable`（内部 `useApiList`）；③ `SimpleTablePageView` 的 `REAL_ENDPOINTS` title→路径映射（需核对 title 是否命中，否则回退 `cfg.rows` 静态行）；④ 无端点的能力横幅/说明页。 |
| 对照后端 | `apps/api/src/**/*.controller.ts` 的 `@Controller`/`@Get`/`@Post` 路由 + `apps/web/src/lib/api-endpoints.ts` 白名单；`docs/unified-completion/contracts/page-api-mapping.csv` 仅作历史参考，以源码为准。 |
| 证据等级 | **SOURCE_EXTRACTED**（源码静态提取，未在当前交接任务浏览器运行验证）。不得以本清单替代浏览器截图/API 日志。浏览器证据在 Task #11 实现阶段按页采集（见 §6）。 |
| 哈希 | 证据源文件 SHA-256 见 `00_SOURCE_MANIFEST.sha256`（28 项，0 缺失）。 |

`DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true'`（`apps/web/src/lib/api-client.ts:33`）：默认/生产为 false，一律走真实 API；仅显式开启演示模式才回退静态示例行。因此下表静态配置页在真实模式下由 `SimpleTablePageView:160-178` 按 `REAL_ENDPOINTS` 映射取服务端字段，仅当 title 未命中时才显示 `cfg.rows`。

---

## 1. 商户端路由清单（`/dashboard/*`，26 页）

标记：`REAL`=真实 API；`REAL-MAP`=`SimpleTablePageView` title 命中真实端点；`SIM`=内部模拟/能力横幅；`FALLBACK`=仅 DEMO_MODE 为静态，生产默认真实。

| # | 路由 | 页面 | 真实端点（契约路径） | 关键字段 | 能力状态 | 备注 |
|---|---|---|---|---|---|---|
| 1 | `/dashboard` | 经营仪表盘 | `GET /orders`、`GET /products`、`GET /merchant/reports/overview` | 订单号/客户/商品/amount_minor+币种/status/created_at | ANALYTICS `SOURCE_EXTRACTED` | TrendChart 仅 DEMO_MODE 展示；「平台服务费」卡写「以服务端为准」；欢迎语硬编码 "Koto Studio"（:69）。 |
| 2 | `/dashboard/products` | 商品管理 | `GET /products/`、`PATCH /products/:id/status` | 服务端字段 | — | 真实接线。 |
| 3 | `/dashboard/products/new` | 新增商品 | `GET /store/`、`POST /products/` | 店铺/商品表单 | — | 真实接线。 |
| 4 | `/dashboard/products/[id]` | 商品详情 | `GET /products/:id`、`GET /files/` | 商品/文件字段 | — | 真实接线。 |
| 5 | `/dashboard/products/[id]/edit` | 编辑商品 | `GET /products/:id`、`PATCH /products/:id` | 商品字段 | — | 真实接线。 |
| 6 | `/dashboard/orders` | 订单管理 | `GET /orders/`、`GET /orders/page` | 订单字段 | SOURCE_EXTRACTED | 真实接线。 |
| 7 | `/dashboard/orders/[orderNo]` | 订单详情 | `GET /orders/:orderNo` | 订单详情 | DIGITAL_FULFILLMENT | 真实接线。 |
| 8 | `/dashboard/fulfillment` | 履约中心 | `GET /merchant/fulfillment/orders` | 履约单字段 | DIGITAL_FULFILLMENT `BLOCKED`（0043 迁移） | 只读服务端事实，不写完成态。 |
| 9 | `/dashboard/fulfillment/[orderNo]` | 履约详情 | `GET /merchant/fulfillment/orders/:orderNo`、`…/events` | 履约事实 + 事件 | DIGITAL_FULFILLMENT / CLAMAV | 事件时间线来自服务端，不补造。 |
| 10 | `/dashboard/customers` | 客户管理 | `GET /merchant/customers`（REAL-MAP title=`客户管理`） | buyer_email/order_count/total_amount_minor/pricing_currency/latest_order_at | BUYER_IDENTITY `BLOCKED` | 真实模式隐藏静态 `cfg.rows`；统计卡「以服务端返回为准」。 |
| 11 | `/dashboard/refunds` | 售后退款 | `GET /merchant/refunds` | id/order_id/amount_minor/reason/status/created_at | REFUND `BLOCKED` | 退款政策弹窗明确「操作当前不可用」，不执行写操作。 |
| 12 | `/dashboard/tickets` | 售后工单 | `GET /merchant/ops/tickets`（REAL-MAP title=`售后工单`） | subject/status/created_at | OPS_TICKET `UNVERIFIED` | 真实列表；分配/变更未 E2E。 |
| 13 | `/dashboard/disputes` | 争议处理 | `GET /merchant/ops/disputes`（REAL-MAP title=`争议处理`） | id/order_id/reason/status/created_at | DISPUTE `UNVERIFIED` | 决策由平台执行，banner 说明。 |
| 14 | `/dashboard/transactions` | 交易与财务 | `GET /merchant/transactions`（`TransactionLedgerView`） | reference/type/amount_minor/currency/status/ledger_status | — | Phase33 已修；桌面表格/移动卡片双布局；状态文字化。 |
| 15 | `/dashboard/settlement` | 收款结算 | `GET /merchant/settlement/center`、`GET /merchant/settlement/applications` | 服务端结算事实 | PAYOUT / FEE_RULES `BLOCKED` | 无提现按钮；OBSERVATION_ONLY/NOT_LIVE 标注。 |
| 16 | `/dashboard/reports` | 经营报表 | `GET /merchant/reports/overview`、`GET /merchant/reports/ops/governance` | 服务端聚合字段 | ANALYTICS | 前端不二次计算。 |
| 17 | `/dashboard/notifications` | 通知中心 | `GET /merchant/ops/notifications`（REAL-MAP title=`通知中心`） | title/status/created_at | — | Phase33 已移除静态假通知。 |
| 18 | `/dashboard/files` | 数字文件 | `GET /files/`（REAL-MAP title=`数字文件`） | filename/purpose/status/scan_status/size_bytes | CLAMAV `BLOCKED` | 空扫描结果不得视为安全。 |
| 19 | `/dashboard/store` | 店铺设置 | `GET /store/`、`PATCH /store/:id` | 店铺字段 | WEB_BUILD | 真实接线。 |
| 20 | `/dashboard/settings` | 设置总览 | 无（导航聚合页） | — | — | 待 #11 复核是否为纯链接聚合、无假写按钮。 |
| 21 | `/dashboard/settings/profile` | 商户资料 | `GET/PATCH /merchant/profile` | 服务端 profile 字段 | — | 真实接线。 |
| 22 | `/dashboard/settings/identity` | 身份认证 | `GET /merchant/kyb/status`、`GET /merchant/kyb/history` | status/source/updated_at；event/status/source/created_at | KYC_KYB `SOURCE_EXTRACTED` | **CR-18：`:19` Badge `Provider authoritative` 误导文案，需改 `INTERNAL_SIMULATION / NOT_PERFORMED`（后端 `identity.types.ts:40-42` 事实为 INTERNAL_SIMULATION / NOT_PERFORMED / PLATFORM_INTERNAL_SIMULATION）**。 |
| 23 | `/dashboard/settings/provider` | Provider 账户 | `GET /merchant/provider-account/`、`…/binding`、`…/capabilities`、`POST …/binding/activate` | 能力/绑定状态 | PROVIDER `BLOCKED` | 真实 Provider 未授权，LIVE 一律 DISABLED。 |
| 24 | `/dashboard/settings/team` | 团队权限 | `GET /merchant/team/members`、`GET/POST /merchant/team/invitations`、`PATCH .../role`、`.../remove` | 成员/角色/邀请状态 | TEAM `SOURCE_EXTRACTED` | 真实接线；邮件投递未授权。 |
| 25 | `/dashboard/settings/account` | 账户安全 | `GET /auth/me`、MFA enroll/confirm/unbind、`POST /auth/sessions/revoke-all` | 会话/MFA 事实 | MFA | 真实接线。 |
| 26 | `/dashboard/settings/subscription` | 订阅与权益 | `GET /merchant/subscription`、`…/entitlement`、`…/events`、`POST …/transitions`、`…/renewals`、`…/plan-change`、`POST /merchant/subscription` | 订阅状态/plan 快照/事件 | ENTITLEMENT + PLAN_CATALOG/BILLING_HISTORY `BLOCKED` | INTERNAL_SIMULATION/NOT_LIVE 标注齐备；套餐目录仅 plan 快照、账单历史空态。 |

---

## 2. 平台端路由清单（`/platform/*`，console 27 + login 1）

| # | 路由 | 页面 | 真实端点（契约路径） | 数据来源 | 能力状态 | 备注 |
|---|---|---|---|---|---|---|
| 1 | `/platform` | 平台总览 | `GET /platform/dashboard`（未接） | **静态 mock-data**（`platformMerchants`/`trustCases`）+ 硬编码 Stat（148/$1,284,930/$64,246） | ANALYTICS `SOURCE_EXTRACTED` | **问题 P-1：统计卡与漏斗为静态数字；运营快照含死链接 `/platform/trust`（:110）**。仅"演示数据"徽标出现在漏斗卡，Stat 无标注。 |
| 2 | `/platform/login` | 平台登录 | `POST /platform/auth/login` | 登录表单 | — | 真实接线。 |
| 3 | `/platform/merchants` | 商户管理 | `GET /platform/merchants`、`GET /platform/merchant-reviews` | 服务端字段 | MERCHANT_REVIEW | 真实接线。 |
| 4 | `/platform/merchants/[id]` | 商户详情 | `GET /platform/merchants/:id`、`POST …/:id/status` | 服务端字段 | MERCHANT_REVIEW | 真实接线。 |
| 5 | `/platform/identity/cases` | 身份审核 | `GET /platform/identity/cases`（REAL-MAP title=`身份合规`） | id/subject/status/created_at | KYC_KYB | 真实列表。 |
| 6 | `/platform/stores` | 店铺监管 | `GET /platform/stores`（REAL-MAP title=`店铺监管`） | name/slug/status | — | 真实列表。 |
| 7 | `/platform/products` | 商品观察 | `GET /platform/products`（REAL-MAP title=`商品监管`） | name/status/pricing_currency | — | 真实列表。 |
| 8 | `/platform/users` | 用户管理 | `GET /platform/ops/users`（REAL-MAP title=`用户管理`） | email/role/status | BUYER_IDENTITY `BLOCKED` | 真实列表。 |
| 9 | `/platform/orders` | 订单观察 | `GET /platform/orders`（REAL-MAP title=`交易管理`） | order_no/amount_minor/pricing_currency/status/created_at | — | 真实列表。 |
| 10 | `/platform/orders/[orderNo]` | 订单详情 | `GET /platform/orders/:orderNo/detail` | 服务端字段 | — | 真实接线。 |
| 11 | `/platform/refunds` | 退款审批 | `GET /platform/refunds/`、`POST …/:id/{review,decision,submit,resolve-unknown}` | 服务端字段 + step-up 输入 | REFUND `BLOCKED` | 真实写端点需二次验证；不伪造审批成功。 |
| 12 | `/platform/disputes` | 争议与 T&S | `GET /platform/ops/disputes` | 服务端字段 | DISPUTE `UNVERIFIED` | 真实接线。 |
| 13 | `/platform/disputes/[id]` | 争议详情 | `GET /platform/ops/disputes/:id` + close/resolve/under-review POST | 服务端字段 | DISPUTE | 真实接线。 |
| 14 | `/platform/tickets` | 工单处理 | `GET /platform/ops/tickets`（REAL-MAP title=`工单处理`） | subject/status/created_at | OPS_TICKET `UNVERIFIED` | 真实列表。 |
| 15 | `/platform/tickets/[id]` | 工单详情 | `GET /platform/ops/tickets/:id` + assign/start/reply/resolve/close/reopen POST | 服务端字段 | OPS_TICKET | 真实接线。 |
| 16 | `/platform/risk` | 风险与 SLA | `GET /platform/risk`（REAL-MAP title=`风险中心`） | subject/severity/status | RISK_SLA `BLOCKED` | 无可用评分≠无风险，banner 明确。 |
| 17 | `/platform/ledger` | 财务账本 | `GET /platform/ledger`、`…/projection`、`GET /platform/financial-observation` | id/amount_minor/currency/status | LEDGER | 真实列表。 |
| 18 | `/platform/reconciliation` | 对账观察 | `GET /platform/reconciliation`（REAL-MAP title=`财务账本`→`/platform/ledger`） | 服务端账本字段 | RECONCILIATION | **CR-19：三方差异端点 `GET /platform/reconciliation/differences` 后端已存在（`reconciliation-differences.controller.ts:27`，operationId `platformReconciliationDifferences`，需 `tenantId` + `platform:ledger:read`），前端未登记白名单、未接线；页面仍写 BLOCKED** 。 |
| 19 | `/platform/audit` | 审计查询 | `GET /platform/audit`（REAL-MAP title=`权限审计`） | action/target/result/created_at | AUDIT | 真实列表。 |
| 20 | `/platform/roles` | 角色权限 | `GET /platform/ops/users`（REAL-MAP title=`角色权限`） | email/role/status | RBAC | 真实列表（复用用户端点）。 |
| 21 | `/platform/reports` | 运营报表 | `GET /platform/dashboard`（REAL-MAP title=`运营报表`） | 服务端字段 | ANALYTICS | 真实列表。 |
| 22 | `/platform/notifications` | 通知管理 | `GET /platform/ops/notifications`（REAL-MAP title=`通知管理`） | title/status/created_at | — | 真实列表。 |
| 23 | `/platform/incidents` | 事故中心 | `GET /platform/ops/incidents`、`POST …` | 服务端字段 | OPS | 真实接线。 |
| 24 | `/platform/incidents/[id]` | 事故详情 | `GET /platform/ops/incidents/:id`、`POST …/:id/transitions` | 服务端字段 | OPS | 真实接线。 |
| 25 | `/platform/ops/tasks` | 运维任务 | `GET /platform/ops/outbox`（真实）+ `/platform/ops/tasks` 不存在 | outbox 字段 | OPS `BLOCKED` | 明确披露 BLOCKED，不渲染假任务；提供真实替代入口。 |
| 26 | `/platform/system` | 系统运维 | 无 | **静态 NOOP 展示**（API 5xx 0.3%、队列积压 24、DB 健康、CI 通过） | OPS/RUNTIME `NOOP` | **问题 P-2：Stat 为内部模拟数字，虽有 banner 声明 NOOP，但 4 个 Stat 无逐项标注，易被当作真实状态**。 |
| 27 | `/platform/settings` | 平台设置 | `GET/PUT /platform/ops/settings`、`GET/PUT …/:key` | 服务端键值 | COMMERCIAL `BLOCKED` | 系统配置 Tab 真实；Provider/费用规则/订阅管理三 Tab 为能力横幅面板。 |
| 28 | `/platform/settings/feature-flags` | 功能开关 | `GET/PUT /platform/ops/settings`、`…/:key` | 服务端键值 | OPS | **问题 P-3：对所有配置键渲染「设为 true/false」按钮，可能把非布尔键写成布尔串（后端敏感键拒绝，但需 #11 复核键类型约束）**。 |

---

## 3. Phase33 遗留缺口当前事实（CR-18/19/20）

| 遗留项 | Phase33 结论 | 当前源码事实（本次复核） | 是否可接线 |
|---|---|---|---|
| CR-18 身份页 `Provider authoritative` | FIX_IN_PHASE34 | `dashboard/settings/identity/page.tsx:19` 仍为 `Provider authoritative`；后端 `identity.types.ts:40-42` 为 `INTERNAL_SIMULATION`/`NOT_PERFORMED` | 可（纯文案修正，#11） |
| CR-19 三方对账差异端点 | 后端 Controller 存在、前端未接 | `reconciliation-differences.controller.ts:27` 已注册 `GET /platform/reconciliation/differences`（operationId `platformReconciliationDifferences`）；前端 `api-endpoints.ts` 无 operationId、页面仍写 BLOCKED | 可（加白名单 + 只读接线，需 tenantId 输入，#11） |
| CR-20 PLAN_CATALOG | BLOCKED | 后端仅 `POST /merchant/subscription/plan-preview`（变更预览，非目录）；无目录只读端点 | 不可，保持横幅 |
| CR-20 BILLING_HISTORY | BLOCKED | 后端有 `GET /merchant/usage/bill`（`usage.controller.ts:58`，operationId `merchantUsageBill`，**unpriced usage statement，无货币效果**）；非"账单/发票/扣费记录" | 部分：可作为"用量对账单"只读展示并明确"不收费不开票"，不得冒充账单历史（#11 评估） |
| CR-20 FEE_RULES | BLOCKED | `apps/api/src/fees/*` 仅内部 policy/snapshot 服务，无 HTTP controller；`platform/category-policies` 是商品类目准入，非费用规则 | 不可，保持横幅 |
| CR-20 PLATFORM_PROVIDER | BLOCKED/NOT_LIVE | 无 `/platform/providers` 类端点 | 不可，保持横幅 |
| CR-20 PLATFORM_SUBSCRIPTION | BLOCKED | 无平台跨租户订阅只读端点 | 不可，保持横幅 |

---

## 4. 假按钮 / 死链接 / 静态冒充 审计汇总

| ID | 位置 | 类型 | 事实 | 建议（#11 实施） |
|---|---|---|---|---|
| D-01 | `platform/(console)/page.tsx:110` | 死链接 | `href="/platform/trust"` 无对应 `page.tsx`（已全仓 href 扫描确认） | 移除或改指真实存在的争议/身份案件页 |
| D-02 | `platform/(console)/page.tsx:14-30` | 静态冒充 | 活跃商户 148 / GMV $1,284,930 / 收入 $64,246 / 待处理风险 5 为硬编码 Stat；漏斗为示例数组 | 接 `GET /platform/dashboard`；无端点前逐项标"示例/未连接" |
| D-03 | `platform/(console)/system/page.tsx:19-22` | 静态冒充 | API 5xx 0.3% / 队列 24 / DB 健康 / CI 通过为内部模拟，仅总 banner 声明 NOOP | 逐项加 NOOP 标注或接真实探针 |
| D-04 | `platform/(console)/settings/feature-flags/page.tsx:36` | 潜在假按钮 | 所有设置键都渲染 true/false 写按钮 | 后端拒绝敏感键，但需按值类型约束按钮 |
| D-05 | `dashboard/settings/identity/page.tsx:19` | 误导文案 | `Provider authoritative` | 改 `INTERNAL_SIMULATION / NOT_PERFORMED` |
| D-06 | `dashboard/page.tsx:69` | 硬编码身份 | 欢迎语 "Koto Studio" 固定 | 接 `/auth/me` 展示真实商户名（若可得）或改中性文案 |
| D-07 | `SimpleTablePageView.tsx:195-204` | 静态统计兜底 | DEMO_MODE 外、无 spec 时 stat 仍显示 `cfg.rows` 对应值；当前所有 D 组 title 均命中 spec，风险为潜在 | 保持 spec 全覆盖校验 |
| — | `platform/(console)/ops/tasks/page.tsx` | 合规披露样例 | BLOCKED 页无假任务、无模拟按钮、给真实替代入口 | 作为其他 BLOCKED 页的参考模式 |

---

## 5. 统一状态与响应式现状

- **状态四态**：`ResourceState`（loading/empty/error/permission denied 通过 `error.code`）、`AsyncButton`（写操作 pending/success/error）、`ApiTable`/`useApiList` 请求失败带 `requestId` + `onRetry`。能力横幅由 `CapabilityBadge`/`CapabilityBanner`（`components/ui/Capability.tsx`）统一。D 组页面基本复用该集合，风格统一。
- **状态文字化**：`describeStatus()`（`lib/phase33-facts.ts:101`）五类（成功/处理中/待确认/失败/未知），`SimpleTablePageView.cell:142-149` 对 `status` 字段统一文字化；颜色非唯一语义。
- **金额**：`displayMinorAmount()`（`phase33-facts.ts:123`）整数 minor + 显式币种；前端不计算最终金额。
- **响应式**：`ConsoleShell` 侧栏折叠移动适配；交易页 `hidden overflow-x-auto md:block` + `grid md:hidden` 双布局；`Stat` 卡 `sm:grid-cols-2 xl:grid-cols-4`；表格统一 `overflow-x-auto`。**浏览器实测待 #11 采集**。

---

## 6. 未决事项与下一动作

1. Task #5 本清单与页面—PRD/API 对照表（`02_PAGE_PRD_API_MATRIX.md`）已完成，**未修改任何源码**（遵守"先调查、后实施"）。
2. Task #11「Phase36前后端真实接线与UI收敛」仍被 #1 阻塞。收到 team-lead 放行后按 §3/§4 逐项实施，并为每页采集浏览器证据与 SHA-256。
3. 需跨组协调：CR-19 差异端点接线前确认 `tenantId` 来源与 `platform:ledger:read` 权限边界（backend-lead）；BILLING_HISTORY 若接 `merchant/usage/bill` 需确认"不收费不开票"口径（team-lead 决策）。
4. 本清单不得作为 UI 已完成/PASS 的证据；所有能力状态以 `lib/capability.ts` 为准，不存在 LIVE。
