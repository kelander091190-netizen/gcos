# D 组 · 页面—PRD/API 对照表（Task #5 交付物）

- TASK_ID：Phase36+Phase37 统一实施 / D 组 frontend-lead / TaskList #5
- 生成时间：2026-12-13（UTC 15:18）
- PRD 需求 ID 来源：`docs/internal-readiness/phase32/reports/PRD_136_TRACEABILITY_PHASE32.csv`（136 条）、`docs/unified-completion-input/PRD_IMPLEMENTATION_MAPPING.md`
- API 端点来源：`apps/web/src/lib/api-endpoints.ts` 白名单 + `apps/api/src/**/*.controller.ts` 实际路由
- 证据等级：**SOURCE_EXTRACTED**（未采集浏览器运行态）

## 1. 商户端页面 → PRD 需求 / API 对照

| 路由 | PRD 需求 ID | 需求说明 | 页面调用的 API（operationId/path） | 接线状态 | 能力/事实标注 |
|---|---|---|---|---|---|
| `/dashboard` | AN-002, ORD-004 | 商户经营报表/工作队列 | `GET /orders`、`GET /products`、`GET /merchant/reports/overview` | WIRED | ANALYTICS；服务费卡「以服务端为准」 |
| `/dashboard/products` | CAT-001/002/003/009 | 商品类型/草稿/价格/版本 | `GET/POST /products`、`PATCH /products/:id/status` | WIRED | — |
| `/dashboard/products/new` | CAT-002/004/005 | 商品草稿/文件关联/委托表单 | `GET /store`、`POST /products` | WIRED | — |
| `/dashboard/products/[id]` | CAT-004/009 | 数字商品文件关联/版本审计 | `GET /products/:id`、`GET /files` | WIRED | — |
| `/dashboard/products/[id]/edit` | CAT-002/009 | 草稿编辑/版本 | `GET/PATCH /products/:id` | WIRED | — |
| `/dashboard/orders` | ORD-001/003/004 | 订单主数据/状态机/工作队列 | `GET /orders`、`GET /orders/page` | WIRED | — |
| `/dashboard/orders/[orderNo]` | ORD-001/002/009 | 订单快照/付款分离/退款入口 | `GET /orders/:orderNo` | WIRED | DIGITAL_FULFILLMENT (详情块) |
| `/dashboard/fulfillment` | ORD-005/006/007 | 委托履约/数字交付/验收 | `GET /merchant/fulfillment/orders` | WIRED | DIGITAL_FULFILLMENT BLOCKED(0043) |
| `/dashboard/fulfillment/[orderNo]` | ORD-005/006 | 履约事件/交付 | `GET …/orders/:orderNo`、`…/events` | WIRED | CLAMAV BLOCKED |
| `/dashboard/customers` | BUY-002, TEN-006 | 买家归属/租户隔离 | `GET /merchant/customers` | WIRED (REAL-MAP) | BUYER_IDENTITY BLOCKED(401) |
| `/dashboard/refunds` | ORD-009, PAY-008, FEE-006 | 退款申请/部分全额/冲回 | `GET /merchant/refunds` | WIRED | REFUND BLOCKED(422 冻结) |
| `/dashboard/tickets` | SUP-001/003 | 支持工单/SLA | `GET /merchant/ops/tickets` | WIRED (REAL-MAP) | OPS_TICKET UNVERIFIED |
| `/dashboard/disputes` | ORD-010, PAY-009 | 订单争议/拒付 | `GET /merchant/ops/disputes` | WIRED (REAL-MAP) | DISPUTE UNVERIFIED |
| `/dashboard/transactions` | FIN-001, PAY-010 | 不可变账本/Provider settlement | `GET /merchant/transactions` | WIRED (Phase33) | 状态文字化、minor+币种 |
| `/dashboard/settlement` | PAY-010, FIN-002, FEE-003 | settlement 展示/收入确认/抽成 | `GET /merchant/settlement/center`、`…/applications` | WIRED | PAYOUT/FEE_RULES BLOCKED；OBSERVATION_ONLY |
| `/dashboard/reports` | AN-002 | 商户经营报表 | `GET /merchant/reports/overview`、`…/ops/governance` | WIRED | 服务端聚合，不二次计算 |
| `/dashboard/notifications` | NOT-001/002 | 通知模板/送达日志 | `GET /merchant/ops/notifications` | WIRED (Phase33 去假通知) | — |
| `/dashboard/files` | CAT-004, FILE-003 | 数字文件/恶意软件扫描 | `GET /files`、`POST /files/:id/rescan` | WIRED (REAL-MAP) | CLAMAV BLOCKED |
| `/dashboard/store` | STORE-001/008 | 店铺创建/暂停 | `GET /store`、`PATCH /store/:id` | WIRED | — |
| `/dashboard/settings` | — | 设置导航聚合 | 无 | N/A | 待 #11 复核 |
| `/dashboard/settings/profile` | ONB-001, AUTH-006 | 商户资料/联系方式 | `GET/PATCH /merchant/profile` | WIRED | — |
| `/dashboard/settings/identity` | ONB-003, SEC-006 | Provider onboarding 状态/隐私 | `GET /merchant/kyb/status`、`…/history` | WIRED | **CR-18：Provider authoritative 文案错误，需改 INTERNAL_SIMULATION/NOT_PERFORMED** |
| `/dashboard/settings/provider` | PAY-001/013, ONB-003 | Provider Adapter/上线审批 | `GET /merchant/provider-account/*`、`POST …/binding/activate` | WIRED | PROVIDER BLOCKED；LIVE DISABLED |
| `/dashboard/settings/team` | TEN-003/004 | 团队邀请/角色分配 | `GET/POST /merchant/team/invitations`、`GET /merchant/team/members`、`PATCH …/role` | WIRED | TEAM SOURCE_EXTRACTED；邮件未授权 |
| `/dashboard/settings/account` | AUTH-003/004/007 | 登录会话/MFA/账号限制 | `GET /auth/me`、MFA enroll/confirm/unbind、`POST /auth/sessions/revoke-all` | WIRED | MFA SOURCE_EXTRACTED |
| `/dashboard/settings/subscription` | SUB-001/002/003/004 | 套餐 entitlement/生命周期/升降级/执行 | `GET /merchant/subscription`、`…/entitlement`、`…/events`；`POST …/transitions/renewals/plan-change` | WIRED | INTERNAL_SIMULATION/NOT_LIVE；**PLAN_CATALOG/BILLING_HISTORY BLOCKED** |

## 2. 平台端页面 → PRD 需求 / API 对照

| 路由 | PRD 需求 ID | 需求说明 | 页面调用的 API（operationId/path） | 接线状态 | 能力/事实标注 |
|---|---|---|---|---|---|
| `/platform` | ADM-005, AN-003 | 运营看板/风险队列/平台报表 | `GET /platform/dashboard`（未接） | **NOT WIRED（静态）** | **D-02：Stat 硬编码；漏斗示例；死链 `/platform/trust`** |
| `/platform/login` | AUTH-003 | 登录会话 | `POST /platform/auth/login` | WIRED | — |
| `/platform/merchants` | ADM-002, ONB-002 | 商户/账户管理/审核 | `GET /platform/merchants`、`GET /platform/merchant-reviews` | WIRED | MERCHANT_REVIEW |
| `/platform/merchants/[id]` | ADM-002 | 商户详情/状态变更 | `GET /platform/merchants/:id`、`POST …/:id/status` | WIRED | step-up 由服务端执行 |
| `/platform/identity/cases` | ONB-005, SEC-004 | 身份审核/申诉/敏感资料 | `GET /platform/identity/cases` | WIRED (REAL-MAP) | KYC_KYB |
| `/platform/stores` | STORE-008, ADM-005 | 店铺暂停/监管 | `GET /platform/stores` | WIRED (REAL-MAP) | — |
| `/platform/products` | CAT-001, ADM-005 | 商品观察 | `GET /platform/products` | WIRED (REAL-MAP) | — |
| `/platform/users` | ADM-002, AUTH-007 | 用户管理/账号限制 | `GET /platform/ops/users` | WIRED (REAL-MAP) | BUYER_IDENTITY BLOCKED |
| `/platform/orders` | ORD-004, ADM-005 | 订单观察 | `GET /platform/orders` | WIRED (REAL-MAP) | — |
| `/platform/orders/[orderNo]` | ORD-001 | 订单详情 | `GET /platform/orders/:orderNo/detail` | WIRED | — |
| `/platform/refunds` | PAY-008, FIN-004 | 退款审批/职责分离 | `GET /platform/refunds`、`POST …/:id/{review,decision,submit,resolve-unknown}` | WIRED | REFUND BLOCKED；step-up |
| `/platform/disputes` | PAY-009, ORD-010 | 争议/拒付 | `GET /platform/ops/disputes` | WIRED | DISPUTE UNVERIFIED |
| `/platform/disputes/[id]` | PAY-009 | 争议处理 | `GET /platform/ops/disputes/:id` + close/resolve/under-review POST | WIRED | DISPUTE |
| `/platform/tickets` | SUP-001/002 | 工单处理/受控访问 | `GET /platform/ops/tickets` | WIRED (REAL-MAP) | OPS_TICKET UNVERIFIED |
| `/platform/tickets/[id]` | SUP-001 | 工单流转 | `GET /platform/ops/tickets/:id` + assign/start/reply/resolve/close/reopen POST | WIRED | OPS_TICKET |
| `/platform/risk` | SEC-007, ADM-005 | 风险管理/风险队列 | `GET /platform/risk` | WIRED (REAL-MAP) | RISK_SLA BLOCKED；无评分≠无风险 |
| `/platform/ledger` | FIN-001/002 | 不可变账本/收入确认 | `GET /platform/ledger`、`…/projection` | WIRED (REAL-MAP) | LEDGER |
| `/platform/reconciliation` | FIN-003/006 | 三方对账/差异工单 | `GET /platform/reconciliation`→`/platform/ledger` | PARTIAL | **CR-19：`GET /platform/reconciliation/differences`（operationId `platformReconciliationDifferences`，需 tenantId）后端已存在，前端未登记/未接线** |
| `/platform/audit` | ADM-007, SEC-005 | 审计搜索 | `GET /platform/audit` | WIRED (REAL-MAP) | AUDIT |
| `/platform/roles` | ADM-001, TEN-004 | 平台权限/角色分配 | `GET /platform/ops/users` | WIRED (REAL-MAP) | RBAC |
| `/platform/reports` | AN-003, ADM-005 | 平台运营报表 | `GET /platform/dashboard` | WIRED (REAL-MAP) | ANALYTICS |
| `/platform/notifications` | NOT-001/002 | 通知管理/送达日志 | `GET /platform/ops/notifications` | WIRED (REAL-MAP) | — |
| `/platform/incidents` | OPS-003 | 事故管理 | `GET/POST /platform/ops/incidents` | WIRED | OPS |
| `/platform/incidents/[id]` | OPS-003 | 事故流转 | `GET …/:id`、`POST …/:id/transitions` | WIRED | OPS |
| `/platform/ops/tasks` | OPS-002 | 关键业务告警/任务 | `GET /platform/ops/outbox` | BLOCKED (明示) | 无 `/platform/ops/tasks` 端点；提供真实替代入口 |
| `/platform/system` | OPS-001/006 | 应用监控/容量成本 | 无 | NOT WIRED (NOOP) | **D-03：Stat 内部模拟，需逐项标注** |
| `/platform/settings` | ADM-003/004/006, FEE-005 | 费率政策/Provider Capability/功能开关 | `GET/PUT /platform/ops/settings`、`…/:key` | PARTIAL | 系统配置 Tab WIRED；Provider/费用/订阅三 Tab 为能力横幅（**CR-20**） |
| `/platform/settings/feature-flags` | ADM-006 | 功能开关/紧急关闭 | `GET/PUT /platform/ops/settings`、`…/:key` | WIRED | **D-04：所有键渲染 true/false 写按钮，需按值类型约束** |

## 3. 未接线 / 缺口对照（按 PRD 需求）

| PRD ID | 需求 | 前端现状 | 后端事实 | 判定 |
|---|---|---|---|---|
| SUB-002 | 订阅生命周期与账单 | 账单历史 Tab 空态横幅 | 无账单历史端点；`GET /merchant/usage/bill` 存在但为 unpriced statement | BLOCKED，可评估接"用量对账单"（不收费不开票） |
| SUB-003 | 套餐升级/降级 | 套餐目录 Tab 仅 plan 快照 | 仅 `POST /plan-preview`（变更预览） | BLOCKED，保持横幅 |
| FEE-005/007 | 费率优先级/模拟审计 | 费用规则 Tab 能力横幅 | `apps/api/src/fees/*` 仅内部服务，无 HTTP 端点 | BLOCKED |
| ADM-004 | Provider Capability 管理 | Provider 能力 Tab 能力横幅 | 无 `/platform/providers` 类端点 | BLOCKED / NOT_LIVE |
| SUB / 平台订阅 | 平台跨租户订阅管理 | 订阅管理 Tab 能力横幅 | 无平台订阅只读端点 | BLOCKED |
| FIN-003 | 三方对账 | 对账观察页标 BLOCKED | `GET /platform/reconciliation/differences` 后端已注册 | **可接线（CR-19）** |
| ONB-003 | Provider onboarding 状态 | 身份页写 `Provider authoritative` | 后端 INTERNAL_SIMULATION / NOT_PERFORMED | **文案需修正（CR-18）** |
| ADM-005 / AN-003 | 平台看板/报表 | 平台总览静态 Stat + 死链 | `GET /platform/dashboard` 存在（运营报表页已用） | **可接线（D-01/D-02）** |

## 4. 说明

- 「WIRED (REAL-MAP)」表示页面由 `SimpleTablePageView` 渲染，`REAL_ENDPOINTS[cfg.title]` 命中真实端点（已逐页核对 title，见 `01_ROUTE_INVENTORY.md` §1/§2）。
- 所有能力状态以 `apps/web/src/lib/capability.ts` 为唯一来源；**当前无任何 LIVE 能力**。
- 本表为 Task #5 现状基线，不含任何实施动作；Task #11 放行后按表中「可接线/文案需修正」项逐项落地并补浏览器证据。
