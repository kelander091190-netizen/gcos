# GCOS 商户后台 / 平台后台逐页完整性核验报告

> 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`（只读核验）
> 交付人：frontend-lead（D 组）
> 基线 HEAD：`cc74e17b`（本轮未做 Git 操作）
> 方法：静态源码核对（前端页面 → `API_PATHS`/字面路径 → controller 路由/DTO → 服务端服务），**未连接生产、未执行浏览器 E2E、未修改任何源码/Migration/配置**。状态为源码级证据结论，不等同于运行态验收。
> 状态定义：`IMPLEMENTED`（真实数据 + 必要写操作已接且服务端持久）、`PARTIALLY_IMPLEMENTED`（读真实但写缺失/静态字段/冻结/只覆盖部分能力）、`NOT_IMPLEMENTED`（无页面或无真实端点）、`BLOCKED_EXTERNAL`（依赖外部 Provider/真实交付能力）、`BLOCKED_AUTH`（权限/会话阻断，本轮未发现主表页面属于此类）。
> 证据列格式：`apps/web/src/...:行号` + `apps/api/src/...:行号`；路径前缀 `apps/web/src/`、`apps/api/src/` 在表中省略。

---

## 0. 通用判定口径与共享组件风险

1. `SimpleTablePageView`（`components/domain/SimpleTablePageView.tsx:160-253`）在所有非 DEMO 且 `REAL_ENDPOINTS` 命中标题时，用 `useApiList` 请求真实路径并**忽略配置中的静态 rows/columns/stats**（:161-178、:200）；`ResourceState` 提供 loading/error/empty + request_id + retry（:206-230）。
2. 但 `SimpleTablePageView` **没有任何写操作入口，也没有 `PermissionDeniedState`**：403 会落入通用 `ErrorState`（`components/ui/ResourceState.tsx:25-53`），不是明确的权限拒绝态。凡后端已有写端点而页面只渲染该组件的，本表一律标 `PARTIALLY_IMPLEMENTED`。
3. 平台后台由 `middleware.ts:25-34` 保护（无 `gcos_platform_session` → 307 `/platform/login`），商户后台同理（`gcos_session` → `/login`）。权限位在服务端由 `PlatformGuard`/`SessionGuard` 裁决；平台角色授权见 `infrastructure/db/0062_*.sql:48-83` 与 `0065_*.sql:48-96`。
4. `DEMO_MODE=true` 时多个页面显式不请求接口、也不展示示例数据（fail-closed），这不是缺口。
5. 本表「审计」列指源码中是否可核到显式审计写入/审计查询；未核到则写「未核到显式审计」，不推断。

---

## 1. 商户后台逐页核查（15 项）

| 页面 | 路径 | 数据来源 API（方法+路径） | 后端是否存在 | 前端是否有真实交互 | 加载/空/错误态 | 权限控制 | 写操作是否持久化 | 刷新后状态 | 审计 | 状态 | 证据文件:行号 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | `/dashboard` | GET `/merchant/overview`、`/orders/`、`/products`、`/auth/me` | 是 | 只读（卡片/趋势/订单列表、跳转） | `ResourceState` + `EmptyHint`，请求失败显示 request_id | 商户 SessionGuard | 无写操作 | 重新请求服务端 | 不适用 | IMPLEMENTED | `app/dashboard/page.tsx:41,59,72-75,136,211`；`merchant/merchant.controller.ts:17`；`auth/auth.controller.ts` |
| Store | `/dashboard/store` | GET `/store`；PATCH `/store/:id` | 是 | 有：名称/slug/描述保存（`AsyncButton`） | `useApiDetail` 四态 | 商户会话 | PATCH 服务端持久化（域名/policy 写端点缺失，页面明确 BLOCKED） | reload 后读回权威值 | 未核到显式审计 | PARTIALLY_IMPLEMENTED | `app/dashboard/store/page.tsx:17,50,62,69`；`store/store.controller.ts:12` |
| Product | `/dashboard/products`、`/products/new`、`/products/[id]`、`/products/[id]/edit` | GET `/products`、`GET /products/:id`；POST `/products`；PATCH `/products/:id`；PATCH `/products/:id/status` | 是 | 有：新建/编辑/状态（表单 + `AsyncButton`） | `useApiList/useApiDetail` + `ResourceState` | 商户会话 | POST/PATCH 持久化 | 保存后重新拉权威数据 | 未核到显式审计 | **PARTIALLY_IMPLEMENTED** | `app/dashboard/products/page.tsx:19-32,84-89`；`products/[id]/edit/page.tsx:45-46,52,124`；`product/product.controller.ts:32,48,57,66,75` |
| Orders | `/dashboard/orders`、`/orders/[orderNo]` | GET `/orders/`、`GET /orders/:orderNo` | 是 | 只读列表/详情 + 筛选 | `useApiList` 四态 + 空态 | 商户会话 | 无写操作 | 重新请求 | 不适用 | IMPLEMENTED | `app/dashboard/orders/page.tsx:38,148,187`；`orders/[orderNo]/page.tsx:14,25`；`order/order.controller.ts:16` |
| Refunds | `/dashboard/refunds`、`/refunds/[refundId]` | GET `/merchant/refunds`、`GET /merchant/refunds/:refundId` | 是 | 只读；写操作被冻结（服务端 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`） | `ApiTable`/`useApiDetail` + 弹窗说明 | 商户会话 | 不写入（安全冻结） | 重新请求 | 服务端退款领域有状态历史 | PARTIALLY_IMPLEMENTED | `app/dashboard/refunds/page.tsx:14,27-30,32-42,44-50`；`refunds/[refundId]/page.tsx:5,56,93`；`merchant/merchant-operations.controller.ts:28,39,56` |
| Transactions | `/dashboard/transactions` | GET `/merchant/transactions` | 是 | 只读（列表内详情、双布局） | `ApiTable`/`ResourceState` | 商户会话 | 无写操作 | 重新请求 | 不适用 | IMPLEMENTED | `app/dashboard/transactions/page.tsx:1-9`；`merchant/merchant-operations.controller.ts:67`；`components/domain/SimpleTablePageView.tsx:43-47` |
| Fulfillment | `/dashboard/fulfillment`、`/fulfillment/[orderNo]` | GET `/merchant/fulfillment/orders`（服务端返回 `BLOCKED_MIGRATION_0043`） | 端点存在但数据源 BLOCKED | 无真实交互；页面只展示 BLOCKED/NOT_IMPLEMENTED 事实 | `EmptyHint` + CapabilityBanner | 商户会话 | 无（写操作不可用） | 一直 BLOCKED 直到 0043 执行 | 不适用 | NOT_IMPLEMENTED | `app/dashboard/fulfillment/page.tsx:25,32-33,50`；`fulfillment/[orderNo]/page.tsx:11-12,34,81,99`；`fulfillment/fulfillment.controller.ts:19` |
| Customers | `/dashboard/customers` | GET `/merchant/customers` | 是 | 只读表格 | `SimpleTablePageView` → `ResourceState` | 商户会话 | 无写操作 | 重新请求 | 不适用 | IMPLEMENTED | `app/dashboard/customers/page.tsx:1-5`；`SimpleTablePageView.tsx:15-25,163`；`merchant/merchant.controller.ts:40` |
| Reports | `/dashboard/reports` | GET `/merchant/reports/overview`、`GET /merchant/reports/ops/governance` | 是 | 只读（时间区间筛选） | `useApiDetail` + 空/错态 | 商户会话 | 无写操作 | 重新请求 | 不适用（标注 REPORTING_MOCK_WARNING） | IMPLEMENTED | `app/dashboard/reports/page.tsx:12,23,26,35,60`；`reporting/reporting.controller.ts:13` |
| Settlement | `/dashboard/settlement` | GET `/merchant/settlement/center`、`GET /merchant/settlement/applications` | 是 | 只读；**7 个静态 NOT_VERIFIED 磁贴**；费用规则未接 | `ResourceState` + `ApiTable` | 商户会话 | 无写操作（明确不提供提现/放款按钮） | 重新请求 | 不适用 | PARTIALLY_IMPLEMENTED | `app/dashboard/settlement/page.tsx:34,63-78,107,117-122`；`settlement/settlement-center.controller.ts:22` |
| Website Builder | `/dashboard/website`、`/website/quick`、`/website/template`、`/website/templates`、`/website/editor/[pageId]`、`/publish`、`/versions` 等 | W3 API（经 `lib/w3/api-client`，含 `POST/PATCH /website/...`、`GET /website/pages/:pageId`、`publishSite/unpublishSite`） | 是 | 有：保存模板、发布/取消发布、页面编辑保存 | `ResourceState`/busy/error；后端不可达可进入 opt-in `local-demo` | 商户会话 | 服务端持久化（发布/模板/页面写端点真实） | 保存后重新拉取 | 未核到统一显式审计 | PARTIALLY_IMPLEMENTED | `app/dashboard/website/templates/page.tsx:117-130`；`website/editor/[pageId]/publish/page.tsx:61-76`；`website/editor/page.tsx:25`（陈旧「待后端」标签）；`website/website.controller.ts:47` |
| Notifications | `/dashboard/notifications` | GET `/merchant/ops/notifications` | 是 | 只读表格；后端有 `POST /notifications/:id/read` 但页面无按钮 | `SimpleTablePageView` → `ResourceState` | 商户会话 | 无写操作（服务端端点未用） | 重新请求 | 不适用 | PARTIALLY_IMPLEMENTED | `app/dashboard/notifications/page.tsx:1-5`；`SimpleTablePageView.tsx:58-62`；`ops/merchant-ops.controller.ts:268,296` |
| Tickets | `/dashboard/tickets` | GET `/merchant/ops/tickets[?/:id]`；POST `/merchant/ops/tickets`、`/tickets/:id/reply`、`/tickets/:id/reopen` | 是 | **已补真实写操作**：建单（idempotencyKey）、详情、回复、重开（reason ≥3，仅 RESOLVED/CLOSED） | `ResourceState` + `PermissionDeniedState` + 错误/request_id | 商户会话（本店 RLS）+ CSRF | POST 全部持久化 | 写后 reload 列表与详情 | 工单状态变更由 ops 审计 | IMPLEMENTED（本轮修复） | `app/dashboard/tickets/page.tsx:1-14,60-95,137-190`；`ops/merchant-ops.controller.ts:113,152,165,178,223`；`ops/dto/ops.dto.ts:80,98,46` |
| Team & Permissions | `/dashboard/settings/team` | GET `/merchant/team/members`、`/merchant/team/invitations`、`/merchant/team/permissions`；POST invitations；PATCH members/:userId/role、members/:userId/remove、`POST invitations/:id/resend`、`PATCH invitations/:id/cancel` | 是 | 有：邀请/重发/取消/改角色/移除 | `useApiList` + `AsyncButton` | 商户会话 + 服务端角色能力校验 | 全部 POST/PATCH 持久化 | `onSuccess` reload | 服务端团队领域有审计写入 | IMPLEMENTED | `app/dashboard/settings/team/page.tsx:19-20,54-59,84-85,107`；`merchant/merchant-team.controller.ts:28-120` |
| Identity / Verification | `/dashboard/settings/identity` | GET `/merchant/kyb/status`、`GET /merchant/kyb/history` | 读端点存在 | 只读；后端有 `POST /merchant/kyb/submissions|supplement|resubmit`，页面未接 | `useApiDetail` + `ApiTable` | 商户会话 | 无写操作 | 重新请求 | 未核到页面级审计 | PARTIALLY_IMPLEMENTED | `app/dashboard/settings/identity/page.tsx:22,57,61`；`identity/merchant-kyb.controller.ts:20,31,50,69,88` |

### 商户后台附加页（不计入 15 项主表）
- `/dashboard/settings/account`：`GET /auth/me` + MFA enroll/confirm/unbind + revoke-all，真实持久化，邮箱变更/Owner 交接明确 BLOCKED（`app/dashboard/settings/account/page.tsx:14,38-41,52`）→ IMPLEMENTED（部分能力 BLOCKED）。
- `/dashboard/settings/profile`：`GET/PATCH /merchant/profile` 真实（`settings/profile/page.tsx:15,40`）→ IMPLEMENTED。
- `/dashboard/settings/subscription`：`GET /merchant/subscription[?/events/entitlement]` + POST 订阅/流转真实；套餐目录 PLAN_CATALOG  BLOCKED（`settings/subscription/page.tsx:47-63,120,149,172-176`）→ PARTIALLY_IMPLEMENTED。
- `/dashboard/settings/provider`：`GET /merchant/provider-account[?/binding/capabilities]` + `POST .../binding/activate` 真实（`settings/provider/page.tsx:28-29,61,71`）→ IMPLEMENTED。
- `/dashboard/settings/fee-simulation`：`POST /merchant/fees/simulate` 真实（`settings/fee-simulation/page.tsx:69,134`）→ IMPLEMENTED（模拟无持久化）。
- `/dashboard/settings/notification-preferences`：`GET/PATCH /merchant/notification-preferences` + unsubscribe 真实，但页面如实标注内存态/未接投递路径（`settings/notification-preferences/page.tsx:62,79,94,113-137`）→ PARTIALLY_IMPLEMENTED。
- `/dashboard/settings/tenant-lifecycle`：`GET closure-eligibility`、POST export/closure 返回 `NOT_IMPLEMENTED / NO_APPROVED_PERSISTENCE_PATH`（`settings/tenant-lifecycle/page.tsx:11,62,168,182`）→ NOT_IMPLEMENTED。
- `/dashboard/disputes` + `/dashboard/disputes/[id]`：`GET /merchant/ops/disputes[?/:id]` + `POST /:id/respond` 真实，SLA 字段服务端未提供（`disputes/page.tsx:23,48`；`disputes/[id]/page.tsx:40,98`）→ PARTIALLY_IMPLEMENTED。
- `/dashboard/files`：`GET /files` 真实，后端另有 upload-intent/confirm/rescan 但页面无入口（`files/page.tsx:1-5`；`files/file.controller.ts:16,26,36,64`）→ PARTIALLY_IMPLEMENTED。

---

## 2. 平台后台逐页核查（18 项）

| 页面 | 路径 | 数据来源 API（方法+路径） | 后端是否存在 | 前端是否有真实交互 | 加载/空/错误态 | 权限控制 | 写操作是否持久化 | 刷新后状态 | 审计 | 状态 | 证据文件:行号 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | `/platform` | GET `/platform/dashboard` | 是 | 只读（KPI/队列/事件） | `useApiDetail` + `ResourceState` | `platform:dashboard:read` | 无 | 重新请求 | 不适用 | IMPLEMENTED | `app/platform/(console)/page.tsx:6-11,52`；`platform/platform.controller.ts:61` |
| Merchant Management | `/platform/merchants`、`/merchants/[id]` | GET `/platform/merchants[?/:id]`；POST `/platform/merchants/:id/status` | 是 | 有：暂停/启用（reason + step-up 密码） | `ResourceState` + 错误 alert | `platform:merchant:read` | POST 持久化 | `onDone` 后 reload | 服务端审计（controller 标注 audited） | IMPLEMENTED | `app/platform/(console)/merchants/page.tsx:31-46`；`merchants/[id]/page.tsx:13,35-42,61`；`platform/platform.controller.ts:71,78,88,90` |
| Merchant Review | `/platform/merchant-reviews` | GET `/platform/merchant-reviews`；POST `/platform/merchant-reviews/:tenantId/decide`（`{decision, reasonCode?, confirmPassword}`） | 是 | **本轮新增真实页面**：列待审租户/详情、按状态机给出 PENDING / APPROVED / REJECTED / NEEDS_INFO 决策，密码 step-up + reasonCode | `ResourceState` + `PermissionDeniedState`（身份/403）+ 错误/request_id | `platform:merchant:read`（读）、`platform:merchant:suspend`（写） | POST 持久化（DB DEFINER 状态机 + append-only 审计） | 写后 reload 权威列表 | `MERCHANT_REVIEW_DECIDE` 审计 | IMPLEMENTED（本轮修复） | `app/platform/(console)/merchant-reviews/page.tsx:1-18,61-78,112-160`；`config/navigation.ts:113`；`platform/platform-operations.controller.ts:87,103-130`；`infrastructure/db/0026_commercial_v1_operations.sql:154-258` |
| KYB Review | `/platform/identity/cases` | GET `/platform/identity/cases` | 是 | 只读表格；后端 `POST /platform/identity/cases/:caseId/decision` 无 UI | `SimpleTablePageView` → `ResourceState` | `platform:order:read` 等 | 无写操作 | 重新请求 | 服务端有决策端点显式审计 | PARTIALLY_IMPLEMENTED | `app/platform/(console)/identity/cases/page.tsx:1-5`；`SimpleTablePageView.tsx:63-67`；`identity/platform-identity.controller.ts:50,65,83` |
| User Management | `/platform/users` | GET `/platform/ops/users` | 是 | 只读表格；后端 `POST /ops/users/:id/status`、`POST /ops/users/:id/role` 无 UI | `SimpleTablePageView` → `ResourceState` | `platform:order:read` + PlatformGuard | 无写操作 | 重新请求 | ops 领域有审计 | PARTIALLY_IMPLEMENTED | `app/platform/(console)/users/page.tsx:1-5`；`SimpleTablePageView.tsx:98-102`；`ops/platform-ops.controller.ts:595,609,633` |
| RBAC | `/platform/roles` | GET `/platform/ops/roles` | 是 | 只读角色/权限矩阵 | `SimpleTablePageView` → `ResourceState` | `platform:role:manage`（查看） | 无写操作（服务端仅 GET roles） | 重新请求 | 不适用 | IMPLEMENTED | `app/platform/(console)/roles/page.tsx:1-5`；`SimpleTablePageView.tsx:124-128`；`ops/platform-ops.controller.ts:658` |
| Refund Operations | `/platform/refunds` | GET `/platform/refunds`；POST review/decide/resolve-unknown/submit/result | 是 | 有：全部按钮（需 reason/password/expectedGeneration） | `ApiTable` + 结果区 | `platform:refund:read|decide|resolve` | 决策/提交持久化；**submit 固定 `channel:"MOCK"`（MOCK_ONLY）** | 重新请求 | refund 领域有审计历史 | PARTIALLY_IMPLEMENTED | `app/platform/(console)/refunds/page.tsx:27,47-51,54`；`refund/platform-refund.controller.ts:26` |
| Risk | `/platform/risk` | GET `/platform/risk` | 是 | 只读表格（无可用评分时不显示「无风险」） | `SimpleTablePageView` → `ResourceState` | `platform:risk:read` | 无写操作 | 重新请求 | 不适用 | IMPLEMENTED | `app/platform/(console)/risk/page.tsx:1-5`；`SimpleTablePageView.tsx:88-92`；`platform/platform-operations.controller.ts:56` |
| Dispute | `/platform/disputes`、`/disputes/[id]` | GET `/platform/ops/disputes[?/:id]`；POST link-tenant/request-evidence/under-review/resolve/close | 是 | 有：全状态机动作（reason 必填） | `useApiList/useApiDetail` + `ResourceState` | `platform:order:read` / decide | 持久化 | `onSuccess` reload | ops 审计（`ops.audit.ts`） | IMPLEMENTED | `app/platform/(console)/disputes/page.tsx:16`；`disputes/[id]/page.tsx:14,50-69`；`ops/platform-ops.controller.ts:71-263` |
| Ledger | `/platform/ledger` | GET `/platform/ledger`、`GET /platform/ledger/projection` | 是 | 只读账本 | `SimpleTablePageView` → `ResourceState` | `platform:ledger:read` | 无 | 重新请求 | 不适用 | IMPLEMENTED | `app/platform/(console)/ledger/page.tsx:1-5`；`SimpleTablePageView.tsx:93-97`；`platform/platform-operations.controller.ts:46,64` |
| Audit Logs | `/platform/audit`、`/platform/operations-audit` | GET `/platform/audit`；GET `/platform/ops/audit` | 是 | 只读审计查询（后者按角色权限过滤） | `SimpleTablePageView`/`useApiList` + `ResourceState` | `platform:audit:read` | 无 | 重新请求 | 审计日志本身 | IMPLEMENTED | `app/platform/(console)/audit/page.tsx:1-5`；`operations-audit/page.tsx:15`；`platform/platform.controller.ts:126-150`；`ops/platform-ops.controller.ts:710` |
| Outbox | `/platform/outbox` | GET `/platform/ops/outbox[?status]`、`/outbox/health`、`/outbox/:id`；POST `/outbox/worker/run-once`、`/outbox/:id/replay`（`{reason}`） | 是 | 有：重放必须先填 reason（3–500）+ 确认，Worker 扫描 | `MediaState` + `PermissionDeniedState` + `request_id` | `platform:ops:outbox:read|manage` | replay/worker 持久化并写审计 | 成功后 `load()` | `OUTBOX_REPLAY` 审计 + 返回体 `audit` | IMPLEMENTED | `app/platform/(console)/outbox/page.tsx:50-70,98-108,137,401`；`ops/platform-automation.controller.ts:40,50,64,84`；`ops/outbox-worker.service.ts:513-523` |
| Feature Flags | `/platform/settings/feature-flags` | GET `/platform/ops/feature-flags`；POST `/platform/ops/feature-flags`；POST `/platform/ops/feature-flags/mutations`；GET `/platform/ops/feature-flags/:key/{events,evaluation}`；POST `/platform/auth/mfa/step-up/challenge` | 是 | **本轮改为真实 flag 生命周期**：列表/创建/状态变更（乐观锁 expectedVersion）/append-only 事件/五维评估；MFA step-up 令牌只存内存；原通用 settings 布尔切换保留为折叠区 | `ResourceState` + `PermissionDeniedState` + 各操作错误/request_id | `platform:dashboard:read`（读）、`platform:role:manage`（写）+ step-up | POST 持久化（服务端仓储未绑定时 fail-closed，错误如实展示） | 写后 reload 列表 | flag 事件 + 写入 reason 进服务端审计 | IMPLEMENTED（本轮修复） | `app/platform/(console)/settings/feature-flags/page.tsx:1-20,90-120,140-170`；`ops/feature-flag.controller.ts:41,72,101,115,130`；`ops/dto/feature-flag.dto.ts:58,95,126`；`auth/mfa-enforcement.interceptor.ts:152` |
| Platform Settings | `/platform/settings` | GET `/platform/ops/settings`；PUT `/platform/ops/settings/:key` | 是 | 有：写入需 reason（≥3） | `useApiList` + `ResourceState` | OWNER only | PUT 持久化 | reload | 服务端审计 | IMPLEMENTED | `app/platform/(console)/settings/page.tsx:3,23,78`；`ops/platform-ops.controller.ts:672,686` |
| Tickets | `/platform/tickets`、`/tickets/[id]` | GET `/platform/ops/tickets[?/:id]`；POST assign/start/reply/resolve/close/reopen | 列表页有；详情页写操作有 | **列表页只读**（`SimpleTablePageView`），详情页有 6 个真实写按钮 | 列表 `ResourceState`（无显式拒绝态）；详情 `useApiDetail` | `platform:order:read` + ops 角色 | 详情页写操作持久化；列表无入口 | 详情页 `onSuccess` reload | ops 审计 | PARTIALLY_IMPLEMENTED | `app/platform/(console)/tickets/page.tsx:1-5`；`tickets/[id]/page.tsx:14,40-45`；`ops/platform-ops.controller.ts:263-412` |
| Identity | （无独立主体/对象生命周期页面） | 后端 `GET /platform/identity/lifecycle/subjects`、`POST .../objects`、`POST .../cases/:id/kyc-submission|appeal` | 是 | 前端无页面消费；仅有上条 KYB cases 只读表 | 不适用 | 平台会话 + RBAC | 不适用 | 不适用 | 不适用 | NOT_IMPLEMENTED | `identity/identity-lifecycle.controller.ts:194,197,32,51,67,128,152`；web 无对应页面 |
| Media Operations | `/platform/media` | GET `/platform/media/{overview,channels,assets,distributions,analytics,growth,leads,attribution}` | 是 | 只读 8 子域（跨租户，每行 `tenant_id`；无写端点属设计） | 每卡 loading/error/empty/not_implemented + `PermissionDeniedState` | `platform:ops:media:read` | 无写操作（设计上平台只读） | 每次打开重新请求 | 每次读取写 `PLATFORM_MEDIA_READ` 审计 | IMPLEMENTED | `app/platform/(console)/media/page.tsx:69`；`lib/platform-media.ts:13-48`；`media/platform-media.controller.ts:70,83-249,46-53` |
| SLA / Operations | `/platform/sla`、`/platform/sla/automation`、`/platform/ops/tasks[?/:id]` | GET `/platform/ops/sla/{rules,summary,worker/health,instances[?/:id]}`；POST rules/enable/run-once/pause/resume/complete；GET `/platform/ops/tasks[?status,priority,assigneeRef,limit,offset]` 与 `:id`；POST assign/start/complete/cancel | 是 | 有：规则版本创建/启停、实例暂停/恢复/完成、任务分派/开始/完成/取消 | `MediaState`/`ResourceState` + `PermissionDeniedState` | `platform:ops:sla:read|manage`；任务中心沿用 ops 权限 | 全部写入持久化 | `onSuccess` reload | ops 审计 | IMPLEMENTED | `components/platform/SlaAutomation.tsx:15-18,26-28`；`ops/platform-automation.controller.ts:114-264`；`ops/tasks/page.tsx:65`；`ops/tasks/[id]/page.tsx:126-134`；`ops/platform-ops.controller.ts:731-819` |

### 平台后台附加页（不计入 18 项主表）
- `/platform/incidents`、`/incidents/[id]`：GET/POST `/platform/ops/incidents[?/:id]` + POST transitions，真实写入（`incidents/page.tsx:32,42`；`incidents/[id]/page.tsx:16,42`；`unified/incident.controller.ts:37-80`）→ IMPLEMENTED。
- `/platform/products`、`/stores`、`/orders/[orderNo]`：SimpleTable/详情读真实数据，无写端点或无写 UI（`products/page.tsx:1-5`；`stores/page.tsx:1-5`；`orders/[orderNo]/page.tsx:13`）→ IMPLEMENTED（只读）。
- `/platform/reconciliation`：账本 `GET /platform/ledger` + 显式 tenantId 的 `GET /platform/reconciliation/differences`，OBSERVATION_ONLY（`reconciliation/page.tsx:12-14,45`；`components/domain/ReconciliationDifferencesPanel.tsx:54,70,172`）→ IMPLEMENTED（只读观察）。
- `/platform/system`：**4 个静态示例指标**（API 5xx/队列/DB/CI 均标注 NOOP/示例，无真实探针）（`system/page.tsx:20-30`）→ PARTIALLY_IMPLEMENTED（旧 UI 面板）。
- `/platform/notifications`：SimpleTable GET `/platform/ops/notifications`（`notifications/page.tsx:1-5`；`SimpleTablePageView.tsx:108-112`）→ IMPLEMENTED（只读）。

---

## 3. 状态计数（主表）

| 后台 | IMPLEMENTED | PARTIALLY_IMPLEMENTED | NOT_IMPLEMENTED | BLOCKED_EXTERNAL | BLOCKED_AUTH | 合计 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 商户后台（§1 主表） | 7 | 7 | 1 | 0 | 0 | 15 |
| 平台后台（§2 主表） | 13 | 4 | 1 | 0 | 0 | 18 |
| 合计 | 20 | 11 | 2 | 0 | 0 | 33 |

> 说明：本轮授权修复了报告原 Top-3 缺口（平台 Merchant Review、Feature Flags、商户 Tickets 写操作），三项状态已由 NOT/PARTIAL 升为 IMPLEMENTED 并在表中标注「本轮修复」。外部依赖类阻塞（真实 Provider 资金/真实送达、0043 履约）仍按源码实际表现归类为 `PARTIALLY_IMPLEMENTED` 或 `NOT_IMPLEMENTED`，未把它们冒充 IMPLEMENTED。

---

## 4. 「旧 UI / 默认 UI / 空面板」清单（点名）

| 位置 | 现象 | 是否仍可见 | 证据 |
| --- | --- | --- | --- |
| `/platform/system` | 4 个写死的「示例 0.3% / 示例 24 / 示例 健康 / 示例 通过」NOOP 指标卡，未接探针 | **可见**（页面明确标注「设计示例值」） | `app/platform/(console)/system/page.tsx:20-30` |
| `/dashboard/website/editor` | 能力清单仍写「发布与版本 · 待后端」，但 `/editor/[pageId]/publish` 已真实接 `publishSite/unpublishSite` | **可见且陈旧** | `app/dashboard/website/editor/page.tsx:25` vs `editor/[pageId]/publish/page.tsx:61-76` |
| `/dashboard/products` | `version` 列硬编码 `"—"`，服务端未返回该字段 | **可见** | `app/dashboard/products/page.tsx:32,96,109` |
| `/dashboard/settlement` | 7 个固定「NOT_VERIFIED · 以服务端返回为准」磁贴，非服务端数据 | **可见**（已声明为占位） | `app/dashboard/settlement/page.tsx:63-78` |
| `lib/admin-pages.ts` | `disputesPage` 仍保留 DP-0481/DP-0479 等硬编码演示行与假统计 | 不可见（无页面消费；`SimpleTablePageView` 真实模式忽略 cfg.rows） | `lib/admin-pages.ts:85-102`；`SimpleTablePageView.tsx:174-178` |
| `lib/admin-pages.ts` | `plansPage` 保留 Starter/Growth/Scale/Enterprise 与 $28,400 月费收入假统计 | 不可见（无页面消费） | `lib/admin-pages.ts:159-174` |
| `lib/admin-pages.ts` | `financePage` 空面板（stats/columns/rows 均为空），标 UNUSED_STATIC_EXAMPLE | 不可见（无页面消费） | `lib/admin-pages.ts:122-138` |
| `lib/console-pages.ts` | `merchantTransactionsPage` 标 UNUSED_STATIC_EXAMPLE，不展示假金额 | 不可见（无页面消费） | `lib/console-pages.ts:93-108` |
| `SimpleTablePageView` | 403 落入通用 ErrorState，未使用 `PermissionDeniedState`；影响所有 SimpleTable 页面 | 可见（权限态不足） | `SimpleTablePageView.tsx:207-214`；`components/ui/ResourceState.tsx:25-53` |
| `/platform/refunds` | 提交按钮固定 `channel:"MOCK"`，页面已标 MOCK_ONLY | 可见（已声明） | `app/platform/(console)/refunds/page.tsx:50,54` |
| `/dashboard/website/editor/[pageId]` | `local-demo` 本地演示会话入口（opt-in，不是默认态） | 可见（用户主动点击才进入） | `app/dashboard/website/editor/[pageId]/page.tsx:9,14`；`editor/page.tsx:79,124-127` |
| `/dashboard/website/editor` | 后端不可达时提示「进入本地演示编辑器」，但页面同时声明不代表真实数据 | 可见（降级路径，已声明） | `app/dashboard/website/editor/page.tsx:120-135` |

---

## 5. Phase33 遗留项复核（是否真实接线，不重复改）

| 遗留项 | 结论 | 证据 |
| --- | --- | --- |
| 三方对账差异页 | **已接线**：`GET /platform/reconciliation/differences` 显式 tenantId 查询；未选租户不发请求；服务端仍按平台边界裁决；OBSERVATION_ONLY / NOT_LIVE，差异不代表资金划拨 | `app/platform/(console)/reconciliation/page.tsx:12-14,39-45`；`components/domain/ReconciliationDifferencesPanel.tsx:54,70,97,172`；`financial-ledger/observation/reconciliation-differences.controller.ts:22` |
| PLAN_CATALOG | 仍 BLOCKED：无独立套餐目录端点；订阅页只展示 `GET /merchant/subscription` 的 plan 快照，并渲染 BLOCKED banner；未硬编码套餐数组 | `lib/capability.ts:198-204`；`app/dashboard/settings/subscription/page.tsx:47,172-176`；`unified/subscription.controller.ts:37` |
| BILLING_HISTORY | 已接为 `GET /merchant/usage/bill` **未计价用量对账单**（NOT_PRICED / monetaryEffect NONE），不命名为账单/支付历史；能力本身仍 BLOCKED | `lib/capability.ts:205-211`；`components/domain/UsageStatementPanel.tsx:4-9,71,72,130-131`；`unified/usage.controller.ts:58`；`lib/api-endpoints.ts:175` |
| FEE_RULES | 版本化规则只读端点未落地 → BLOCKED，界面不硬编码费率；**费率模拟**已真实接 `POST /merchant/fees/simulate`（模拟无持久化） | `lib/capability.ts:212-217`；`app/dashboard/settlement/page.tsx:113-127`；`app/dashboard/settings/fee-simulation/page.tsx:69,134`；`unified/fee-simulation.controller.ts:52-55` |
| PLATFORM_PROVIDER | 仍 BLOCKED：无 `/platform/providers` 类端点，平台能力面板只渲染不可用的 BLOCKED 说明 | `lib/capability.ts:218-223`；`components/domain/PlatformCapabilityPanels.tsx:28-32` |
| PLATFORM_SUBSCRIPTION | 仍 BLOCKED：无平台订阅只读端点，面板只渲染 BLOCKED 说明 | `lib/capability.ts:224-229`；`components/domain/PlatformCapabilityPanels.tsx:74-78` |

---

## 6. 最严重的 5 个缺口（本轮修复 Top-3 后的剩余排名）

> 原 Top-3（平台 Merchant Review 无页面、商户 Tickets 只读、Feature Flags 接错端点）已按授权完成实现并升级为 IMPLEMENTED，证据见 §1/§2 对应行与 §8；以下为当前剩余缺口。

1. **平台 KYB / Identity 决策端点无 UI + 只读面板无拒绝态**：`/platform/identity/cases` 只能看列表，`POST /platform/identity/cases/:caseId/decision` 与主体/对象生命周期端点无页面；同时所有 `SimpleTablePageView` 页面把 403 显示成通用错误，而非明确权限拒绝（`identity/cases/page.tsx:1-5`；`identity/platform-identity.controller.ts:83`；`SimpleTablePageView.tsx:207-214`）。
2. **服务履约整体 BLOCKED_MIGRATION_0043**：`/dashboard/fulfillment` 与详情页只能诚实展示 BLOCKED/NOT_IMPLEMENTED，无权威事件流、无交付写操作（页面已清理原假时间线）；交易闭环的「服务交付」环节不可用（`fulfillment/page.tsx:25,32-33`；`fulfillment/[orderNo]/page.tsx:11-12,34`）。
3. **平台工单列表与用户管理仍只读**：后端已有 `POST /platform/ops/users/:id/{status,role}` 与工单 assign/reply/resolve 等端点，但列表页仍用 `SimpleTablePageView`，无写入口（`users/page.tsx:1-5`；`tickets/page.tsx:1-5`；`ops/platform-ops.controller.ts:609,633,291-412`）。
4. **商户退款写链冻结**：`POST /merchant/refunds` 在权威证据链闭合前返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`；页面只展示真实列表/详情与冻结说明（`refunds/page.tsx:27-30,44-50`；`merchant-operations.controller.ts:39`）。
5. **通知偏好为进程内且退订未接投递路径**：`PATCH /merchant/notification-preferences` 持久化 `persisted:false / volatile:true`， unsubscribe 不保证阻止真实发送，EMAIL/SMS 送达属 BLOCKED_EXTERNAL（`settings/notification-preferences/page.tsx:113-137`、`unified/notification-preferences.controller.ts:121,156,186`）。

---

## 7. 范围与说明

- 原始核验为**只读静态核对**（未连接生产、未运行浏览器/HTTP E2E）；后端是否存在等结论来自 controller 源码，运行态仍以 QA 实测为准。
- §8 记录本轮授权实现修复（仅 3 项）与验证命令；除新增/修改的前端文件与本报告外，未改 Migration/配置、未做 Git 操作、未写 I 盘；未触碰 `dashboard/media/**`、`lib/media-*.ts`、`public/official/**`、W3 内核；`apps/web/tsconfig.json` 仅移除构建自动追加项并恢复 1750 B 基线。
- 无法由静态源码确认的项（例如某页面在服务端的实际审计行、权限位在目标环境的最终授权）已在相应单元格标「未核到显式审计」或引用 migration 证据，未写 PASS。

---

## 8. 本轮授权修复（Top-3）与验证

| 缺口 | 前端改动 | 真实端点/契约 | 权限与状态 |
| --- | --- | --- | --- |
| 商户审核页缺失 | 新增 `app/platform/(console)/merchant-reviews/page.tsx` + 导航项 | GET `/platform/merchant-reviews`；POST `/platform/merchant-reviews/:tenantId/decide` `{decision, reasonCode?, confirmPassword}` + CSRF | `platform:merchant:read|suspend`；状态机仅展示合法 decision；终态无按钮；APPROVED 不自动启用商户 |
| Feature Flags 接错端点 | 重写 `app/platform/(console)/settings/feature-flags/page.tsx`，保留原 settings 布尔切换为折叠区（`LegacySettingsSection`） | GET/POST `/platform/ops/feature-flags`；POST `/mutations`；GET `/:key/events`、`/:key/evaluation`；POST `/platform/auth/mfa/step-up/challenge` + 头 `x-step-up-token` | `platform:dashboard:read`（读）、`platform:role:manage`（写）+ MFA step-up；令牌只存内存；服务端仓储未绑定时 fail-closed |
| 商户工单只读 | 重写 `app/dashboard/tickets/page.tsx`，加建单/详情/回复/重开 | GET `/merchant/ops/tickets[?/:id]`；POST `/tickets`（含 idempotencyKey）、`/tickets/:id/reply` `{body}`、`/tickets/:id/reopen` `{reason}` + CSRF | 商户会话 + 本店 RLS；重开仅 RESOLVED/CLOSED；错误/拒绝态/request_id 全展示 |

**验证（E 盘，原始退出码）**：
- `./node_modules/.bin/tsc --noEmit -p tsconfig.json` → **exit 0**，0 error。
- `./node_modules/.bin/vitest run` → **exit 0**，21 文件 / **320 测试通过**（新增 `src/__tests__/phaseJ-admin-completion.test.ts` 11 条，既有断言未放宽/删除；保留 phase31/phase36 对旧 settings 功能的断言）。
- `pnpm run lint` → **exit 0**，0 error / 9 warning（既有）。
- `NEXT_DIST_DIR=.next-admin-fix-final pnpm --filter @gcos/web build` → **exit 0**（`✓ Compiled successfully in 59s`）；路由清单确认 `/platform/merchant-reviews` 3.98 kB、`/platform/settings/feature-flags` 7.63 kB、`/dashboard/tickets` 4.1 kB。
- 构建后 `apps/web/tsconfig.json` 已恢复 **1750 bytes / sha256 前16 `375a7c3432de2606`**（仅移除 Next 自动追加的 distDir types 条目）。
