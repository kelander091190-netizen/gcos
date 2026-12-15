# 三端 UI 真实接线与一致性映射（GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001 · §8）

- 负责人：frontend-lead（Task #79）；基线 HEAD `1ca62e7aebbdae7261c71a1fb2af68eb08621251`（`delivery/full-source-20261214`）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`；GitHub 副本不得反向覆盖；本阶段不改 `apps/api/src`。
- 文档目的：逐页列出「路由 → 组件 → API → 请求/响应字段 → 权限 → 状态」与「页面→API→服务端事实→DB/审计」对照；未落地接口按任务书契约标「待接线 / NOT_IMPLEMENTED」，不自造字段。
- 本文随实现同步更新；「已接线」只表示前端调用真实契约端点，不代表业务验收 PASS。

## 0. 通用约定

- 金额：只展示服务端返回的整数 minor + 显式币种，经 `@gcos/shared presentMoney` 渲染；禁止前端计算退款金额/费率/成功结论；`amount_status !== 'OK'` 时不显示数字。
- 状态：加载 / 空 / 错误（含 code + request_id + 重试）/ 成功反馈 / 权限不足（不伪装为空）五态；移动端单列；所有交互用原生 `<button>` / `<a>`，可键盘聚焦并有可见焦点与文字标签。
- 写操作：买家侧写接口需 `buyerCsrfHeaders()`（`gcos_buyer_csrf` 双提交）与部分端点的 `Idempotency-Key`；平台侧需 `PlatformGuard` + `RequirePlatform` 权限与 `csrfHeaders()`；商户侧需 `SessionGuard` + 租户/角色守卫。
- 敏感数据：订单/退款/争议详情需 accessToken 的，只从 sessionStorage 读取（键含 orderNo），不入 URL/日志/localStorage。

---

## 1. 买家端

| 页面 / 路由 | 组件文件 | 所需 API（key → endpoint） | 请求 / 响应字段 | 权限与状态 | 服务端事实 → DB / 审计 |
|---|---|---|---|---|---|
| 退款列表与进度 `/refunds` | `app/(buyer)/refunds/page.tsx` | `refund.buyer_refunds_get` → `GET /buyer/refunds`（新增契约键）；`refund.buyer_refunds_refundId_get` → `GET /buyer/refunds/:refundId` | 列表响应 `{factMode:'MOCK_ONLY', monetaryEffect:'NONE', refunds: RefundView[]}`；详情 `RefundView`：`refundId/status/providerStatus/ledgerStatus/amountMinor/refundIncrementMinor/cumulativeRefundMinor/currency/isFullRefund/isMockRefund/entitlementRevoked/authoritativeEvidenceAvailable/evidenceDigest/generation/statusHistory/createdAt/updatedAt` | `BuyerSessionGuard`；401→登录引导；空列表→`EmptyHint`；错误→code+request_id；金额不可用时隐藏数字 | `refund.service.listForBuyer / get` 以 buyerRef 过滤；状态/审计来自 `refund_audit` 与 provider/ledger 投影；MOCK_ONLY，不代表资金划拨 |
| 退款申请（同页表单） | `app/(buyer)/refunds/page.tsx` | `refund.buyer_orders_orderNo_refund_requests_post` → `POST /buyer/orders/:orderNo/refund-requests` | body `{reason, amount:{amount_minor, currency}}`；headers `buyerCsrfHeaders()` + `idempotency-key`；响应 `RefundView`（202） | 需买家会话；金额从 `GET /buyer/orders` 真实订单行取得/由用户按币种小数位输入，经 `decimalStringToMinor` 转 minor；冻结态 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` 原样展示，不显示「已受理」 | `refund.service.requestRefund` 写 `refund_request`（生成式与幂等键），审计入 `refund_audit`；不触发真实 Provider |
| 退款结果/取消 | `app/(buyer)/refunds/page.tsx` | `refund.buyer_refunds_refundId_cancel_post` → `POST /buyer/refunds/:refundId/cancel` | `buyerCsrfHeaders()`；响应 `RefundView` | 仅非终态可取消；服务端拒绝时展示 code+request_id | 状态机 `refund.state-machine.ts`；取消写审计 |
| 争议创建 `/pay/[orderNo]/dispute`（保留）及 `/disputes/new` | `components/buyer/DisputeForm.tsx`、新增 `/disputes/new/page.tsx` | `ops.buyer_ops_disputes_post` → `POST /buyer/ops/disputes` | body `{orderNo, reason, idempotencyKey?}`；响应 `DisputeView` | `BuyerSessionGuard + BuyerCsrfGuard`；失败显示 code+request_id；成功反馈并跳列表/详情 | `ops.dispute.service.create` 写 `ops_dispute` 与 append-only 审计/通知 |
| 争议列表 `/disputes` | 新增 `app/(buyer)/disputes/page.tsx` | `ops.buyer_ops_disputes_get` → `GET /buyer/ops/disputes` | `DisputeView[]`：`id/orderNo/status/reason/evidence[]/resolutionReason/createdAt/updatedAt` | 买家身份隔离；空/错/权限态齐全；关联订单链接 `/order/{orderNo}` | `getForOwnerRead(buyerRef)`；证据链 `ops_dispute_evidence`，哈希 `sha256` 原样展示 |
| 争议详情/补充材料/结果 `/disputes/[id]` | 新增 `app/(buyer)/disputes/[id]/page.tsx` | `ops.buyer_ops_disputes_id_get`、`ops.buyer_ops_disputes_id_evidence_post`、`ops.buyer_ops_disputes_id_cancel_post` | `POST .../evidence` body `{content}`（3–4000 字符）；`POST .../cancel` body `{}` + CSRF | 仅 `OPEN`/`EVIDENCE_REQUESTED` 可举证（`ops.dispute.service` 状态机），终态禁用并显示原因；补充材料要求由服务端 `status=EVIDENCE_REQUESTED` + 证据记录体现，不前端臆造 | `appendEvidence` 写 append-only evidence + audit；`resolutionReason` 为平台裁决结果 |
| 关联订单查看 | 既有 `app/(buyer)/order/[orderNo]/page.tsx` | `order.public_orders_orderNo_query_post` → POST query（body `{accessToken}`） | `BuyerOrderView`：`order_no/status/product_name/amount_minor/pricing_currency/can_download/entitlement_status/refund_state/…` | token 从 sessionStorage 读；无凭据→输入态；权限拒绝态；金额按 presentMoney | `order.service.buyerView` 经 definer reader 投影 refund/entitlement/binding |

**待接线**：买家侧「争议结果通知」依赖通知读端点（`ops.buyer_ops_notifications_get` 已登记，可后续接入）；SLA 超时字段服务端 `DisputeView` 未提供，前端标 `NOT_IMPLEMENTED`，不自行计算。

---

## 2. 商户端

| 页面 / 路由 | 组件文件 | 所需 API | 请求 / 响应字段 | 权限与状态 | 服务端事实 → DB / 审计 |
|---|---|---|---|---|---|
| 退款队列 `/dashboard/refunds` | `app/dashboard/refunds/page.tsx` | `ApiTable` → `GET /merchant/refunds`（`merchant_refunds_get`） | 服务端列表字段原样列示；金额 minor + currency | `SessionGuard` + 商户权限；加载/空/错/权限态由 `ApiTable`/`ResourceState` 提供 | 租户 RLS 过滤；不前端聚合金额 |
| 退款详情 `/dashboard/refunds/[refundId]` | 新增 `app/dashboard/refunds/[refundId]/page.tsx` | `refund.merchant_refunds_refundId_get` → `GET /merchant/refunds/:refundId` | `RefundView`，含 `statusHistory`（审计条目）、`authoritativeEvidenceAvailable`、`evidenceMode`、`generation`、`providerStatus`、`ledgerStatus` | 只读观察；**审核动作 NOT_IMPLEMENTED**：当前无商户侧退款决策端点（只有平台 `/platform/refunds/:id/{review,decision,submit,resolve-unknown}`），不得伪造按钮 | 详情来自服务端；`statusHistory` 即审计事实；金额与状态均不前端推算 |
| 争议列表 `/dashboard/disputes` | `app/dashboard/disputes/page.tsx` | `SimpleTablePageView` realMode → `GET /merchant/ops/disputes` | `DisputeView[]`；`cfg.stats` 只显示「以服务端返回为准」 | `SessionGuard`；示例行仅在 DEMO_MODE | `getForMerchant`，按 actor tenant 过滤 |
| 争议详情/举证/回复/SLA/历史 `/dashboard/disputes/[id]` | 新增 `app/dashboard/disputes/[id]/page.tsx` | `ops.merchant_ops_disputes_id_get` → GET detail；`ops.merchant_ops_disputes_id_respond_post` → POST `{content}` | `DisputeView`（status、evidence[]、resolutionReason、createdAt/updatedAt）；`content` 3–4000 字符 | `EVIDENCE_REQUESTED` 时开放回复；其它状态禁用并显示服务端状态；SLA 状态字段服务端未提供 → `NOT_IMPLEMENTED` 文字；证据列表即历史记录 | `appendEvidence` 写 evidence + audit；回复不直接裁决，裁决属平台权限 |
| 工单/任务（商户） `/dashboard/tickets` | 既有 `SimpleTablePageView` | `GET /merchant/ops/tickets` | `TicketView` | 真实列表；写操作在详情/回复页 | 租户隔离 + audit |

**待接线**：商户退款审核/决策端点未登记（backend-lead 实现后再接）；商户争议 SLA 倒计时字段未登记，当前只展示服务端 `status` 与 `updatedAt`，不自算超时。

---

## 3. 平台端

| 页面 / 路由 | 组件文件 | 所需 API | 请求 / 响应字段 | 权限与状态 | 服务端事实 → DB / 审计 |
|---|---|---|---|---|---|
| 退款管理 `/platform/refunds` | `app/platform/(console)/refunds/page.tsx` | `refund.platform_refunds_get`、`.../:refundId/{result,review,decision,submit,resolve-unknown}` | `PlatformRefundReviewDto{confirmPassword}`；`DecisionDto{decision,reasonCode,confirmPassword,expectedGeneration?}`；`SubmitDto{channel:'MOCK',scenario,confirmPassword,expectedGeneration?}`；`UnknownResolutionDto{resolution,evidenceSha256,reasonCode,confirmPassword}` | `PlatformGuard + CommercialPlatformGuard`；step-up 二次验证；`authoritativeEvidenceAvailable=false` 时禁用执行；失败 code+request_id | 服务端状态机 + append-only `refund_audit`；MOCK channel 不产生真实资金 |
| 争议管理 `/platform/disputes`、`/[id]` | `app/platform/(console)/disputes/{page,[id]/page}.tsx` | `ops.platform_ops_disputes_get`、`.../:id/{get,link-tenant,request-evidence,under-review,resolve,close}` | `DisputeLinkTenantDto{tenantId,reason}`；`OpsReasonDto{reason}`；`DisputeResolveDto{decision,reason}` | 平台权限；终态不可变，非法流转由服务端拒绝；证据审核=查看 evidence + `request-evidence` 要求补充；平台决策=`resolve`/`close` | 状态流转与证据写入均 append-only audit；`resolvedBy/resolutionReason` 为服务端裁决事实 |
| 运营任务中心 `/platform/tickets`（导航别名「运营任务中心」） | 既有 `platform/(console)/tickets/{page,[id]/page}.tsx` | `ops.platform_ops_tickets_get`、`.../:id/{get,assign,start,reply,resolve,close,reopen}` | `TicketAssignDto`、`TicketReplyDto`、`OpsReasonDto`；`TicketView` | 平台权限；任务分配/状态流转/回复均走真实端点；空/错/权限态 | 任务与回复 append-only；审计见 `GET /platform/ops/audit` |
| 任务中心 `/platform/ops/tasks`、`/platform/ops/tasks/[id]` | `app/platform/(console)/ops/tasks/page.tsx`、`[id]/page.tsx` | `ops.platform_ops_tasks_get`、`.../:id/get`、`.../:id/{assign,start,complete,cancel}` | 列表 `state/priority/assigneeRef/limit/offset`；分派 `assigneeRef`（26 位 ULID）；响应 `OpsTaskView`（含服务端派生 `slaOverdue`） | 列表/详情需 DISPUTE_READ，动作需 PLATFORM_DECIDE；筛选/分页/空错权限态齐全 | 0048 `ops_task` + append-only `ops_task_event` 审计；前端不计算 SLA |
| SLA 超时列表 `/platform/sla` | 新增 `app/platform/(console)/sla/page.tsx` | **无真实端点**（`ops.platform_ops_*` 中未登记 SLA 查询） | — | `NOT_IMPLEMENTED`；不渲染示例超时工单、不前端按 `updatedAt` 自算 SLA | 待后端提供权威 SLA 投影后接线 |
| 证据审核 | 平台争议详情内 | `ops.platform_ops_disputes_id_request_evidence_post` + 详情 `evidence[]` | `{reason}`；展示每条 evidence 的 `authorScope/sha256/content/createdAt` | 平台权限；不可伪造证据内容或哈希 | evidence append-only；要求补充写审计 |
| 平台决策 | 平台争议/退款详情内 | `.../resolve`、`.../decision`、`.../submit` | 见上 | step-up + 状态机约束；结果只显示服务端返回 | 决策写审计与状态事实 |
| 任务分配 | 平台任务详情内 | `ops.platform_ops_tickets_id_assign_post` | `TicketAssignDto{assigneeId?, reason?}`（以 DTO 为准） | 平台权限；成功后 `reload()` | 分配写 Ticket 状态与审计 |
| 操作审计 `/platform/operations-audit` | 新增 `app/platform/(console)/operations-audit/page.tsx` | `ops.platform_ops_audit_get` → `GET /platform/ops/audit` | `OpsAuditEntry`（append-only） | `RequirePlatform(OPS_PERMISSIONS.AUDIT_READ)`；无权限→权限态；空→EmptyHint；错→code+request_id | 直接展示 append-only 审计条目，不排序/聚合伪造 |

---

## 4. 静态示例数据清理范围（承接 security-lead 清单）

- 本阶段只清理被正式页面消费的示例数据；已确认 `components/domain/SimpleTablePageView.tsx` realMode 下表格行取服务端、`cfg.stats` 显示「以服务端返回为准」，非 realMode 才用 `cfg.rows`。
- 新实现页面不得引入新的静态数组；退款/争议/任务/审计列表一律由 API 提供。
- security-lead 的正式清单到达后，逐项对照 `lib/console-pages.ts` / `lib/admin-pages.ts` / `lib/merchant-pages.ts` / `lib/mock-data.ts` 中被页面实际消费的条目再清理；未被消费的死配置按 E-7 已标 `UNUSED_STATIC_EXAMPLE`。

## 5. 浏览器操作路径（供 qa-lead 独立 E2E）

1. 买家退款：下单并支付（MOCK）→ `/orders` → `/refunds` → 选订单、填理由与金额 → 提交 → 列表/详情查看 `statusHistory` → 非终态取消。
2. 买家争议：`/disputes/new` 选订单填理由 → `/disputes` → `/disputes/{id}` 查看证据要求、补充 `content` → 平台裁决后查看 `resolutionReason`。
3. 商户争议：`/dashboard/disputes` → `/dashboard/disputes/{id}` → `EVIDENCE_REQUESTED` 时回复证据 → 查看历史；非该状态时按钮禁用并显示原因。
4. 平台：`/platform/disputes/{id}` 要求补充证据/裁决；`/platform/tickets/{id}` 分配与回复；`/platform/operations-audit` 查看审计；`/platform/sla` 应显示 NOT_IMPLEMENTED。

## 6. 限制

- backend-lead 正在实现退款/争议/ops tasks 接口；若本文列出的字段与最终 DTO 不一致，以最终服务端 DTO 为准并同步更新本文与前端，不允许前端私自转换/填充。
- 本阶段不修改 `apps/api/src`、不改 phase36-37 与 core-commerce-transaction 历史文档、不改官方公共首页与 UI Bundle。

## 7. E3 静态假数据清单逐项回应（security-lead §2）

| 清单页面 | 处理结论 | 证据 |
|---|---|---|
| `dashboard/orders/page.tsx` | 已处理：`orders`/`statusLabel`/`statusTone` 从 `lib/mock-data` 移除，改为本地类型与状态映射；`DEMO_MODE` 时 `useApiList` 不发请求且显示「不请求真实订单接口」空态 | `app/dashboard/orders/page.tsx`（grep `from "@/lib/mock-data"` = 0） |
| `dashboard/page.tsx` | 已处理：`merchantStats`/`orders` 移除；删除静态 `TrendChart`（假月份柱图）；统计在演示态显示 `—` + 「未连接报表」 | `app/dashboard/page.tsx` |
| `dashboard/products/page.tsx` | 已处理：`products` 移除，本地 `ProductRow` 类型；演示态不展示示例商品、统计显示 `—` | `app/dashboard/products/page.tsx` |
| `dashboard/fulfillment/page.tsx` | 已处理：`serviceStates` 静态状态机与 `i===2` 假当前阶段移除，改为 `NOT_IMPLEMENTED` + `BLOCKED_MIGRATION_0043` 明确态 | `app/dashboard/fulfillment/page.tsx` |
| `platform/(console)/merchants/page.tsx` | 已处理：`platformMerchants` 移除，演示态不发请求且显示「不请求真实商户接口」空态 | `app/platform/(console)/merchants/page.tsx` |
| `dashboard/files/page.tsx`、`dashboard/tickets/page.tsx` | 无需改代码：`SimpleTablePageView` `realMode = !DEMO_MODE && Boolean(REAL_ENDPOINTS[cfg.title])`；`数字文件`→`/files`、`售后工单`→`/merchant/ops/tickets`，表格行取服务端；`cfg.stats` 在真实态显示「以服务端返回为准」，静态行仅 DEMO_MODE 使用 | `components/domain/SimpleTablePageView.tsx:160-200` |
| `platform/(console)/{audit,identity/cases,notifications,orders,products,risk,stores,users}/page.tsx` | 同上：各 `cfg.title` 均命中 `REAL_ENDPOINTS`（权限审计/身份合规/通知管理/交易管理/商品监管/风险中心/店铺监管/用户管理），真实态表格来自服务端；静态行仅 DEMO_MODE | 同上 `:63-112` |
| `platform/(console)/ledger/page.tsx`、`reports/page.tsx`、`roles/page.tsx`、`tickets/page.tsx` | 无需改代码：title 分别命中 `财务账本`/`运营报表`/`角色权限`/`工单处理`，均有真实端点 | `:93,123,124,129` |
| `admin-pages.ts financePage`、`console-pages.ts merchantTransactionsPage` | 已确认无正式页面消费（grep `app/**` = 0），且已标 `UNUSED_STATIC_EXAMPLE`、无金额 | `lib/admin-pages.ts:122`、`lib/console-pages.ts:91` |
| `(buyer)/w/[slug]`、`components/w3/*` 的 `lib/w3/demo.ts` | 保留：W3 演示会话，仅在 `source:'demo'` 与 DEMO 横幅下出现；不接真实交易，不属于假订单/假资金页面 | `06_W3_STORE_IDENTITY_BOUNDARY.md` |

**grep 结果**：正式页面与组件中 `from "@/lib/mock-data"` = 0 处（测试文件不含）；`financePage|merchantTransactionsPage` 在 `app/**` 中 0 处消费。

### 7.1 team-lead 三处精确缺口回应

1. `lib/console-pages.ts:226 platformReportsPage.apiDeps` 中 `GET /merchant/reports/ops/governance` 已改为 `GET /platform/ops/governance`，与 `reporting.controller.ts` 真实路由一致。
2. `SimpleTablePageView` 的 `REAL_ENDPOINTS` 当前版本已包含 `角色权限`（`:124`，`/platform/ops/users`）与 `工单处理`（`:129`，`/platform/ops/tickets`），两页 `realMode = true`，表格行由服务端返回，**不是示例数据**。另修正了 ops 视图字段命名：`created_at/updated_at/user_id/order_id` → `createdAt/updatedAt/userId/orderNo`（如 TicketView/PlatformUser/OpsAuditEntry 为 camelCase），避免真实态表格全列显示「—」。`/platform/orders` 与 `/platform/merchants` 仍为 snake_case，保持原映射。
3. `app/dashboard/disputes/page.tsx` 已重写为 `useApiList(API_PATHS.ops.merchant_ops_disputes_get)`，**不再消费** `merchantDisputesPage` cfg，也不再用 `SimpleTablePageView`；详情链接至 `/dashboard/disputes/[id]`。

### 7.2 仍为 NOT_IMPLEMENTED / 受权限阻塞

- 商户退款审核/决策：无商户侧写端点（平台端点不属商户权限）→ `dashboard/refunds/[refundId]` 明示 NOT_IMPLEMENTED。
- 商户/买家 SLA 超时字段：服务端 `DisputeView`/`TicketView` 未提供 SLA 投影 → 商户争议详情、`platform/sla` 明示 NOT_IMPLEMENTED，不前端按更新时间推算。
- `platform/ops/tasks` 已接线：后端新增 0048 `ops_task` 端点后，列表/详情/分派/开始/完成/取消全部走真实 API；`slaOverdue` 由服务端派生，不再标 BLOCKED。
- W3 演示数据与演示站点回落：保留但必须带 DEMO/演示标识，不接真实交易。

## 8. 任务中心补接线（backend-lead 新端点到位后）

- 契约键：`apps/web/src/lib/api-endpoints.ts` ops 组新增 `platform_ops_tasks_get`、`platform_ops_tasks_id_get`、`platform_ops_tasks_id_assign_post`、`platform_ops_tasks_id_start_post`、`platform_ops_tasks_id_complete_post`、`platform_ops_tasks_id_cancel_post`。
- 请求字段严格按 `apps/api/src/ops/dto/ops-task.dto.ts`：列表仅 `state/priority/assigneeRef(26 位 ULID)/limit/offset`，**不发送 client tenantId**；分派仅 `assigneeRef`。
- 响应字段按 `OpsTaskView`：`id/scope/taskType/title/state/priority/createdByRef/assigneeRef/source/relatedDisputeId/relatedRefundId/payload/dueAt/slaOverdue/createdAt/updatedAt`。
- 权限：列表/详情需要 `DISPUTE_READ`，状态动作需要 `PLATFORM_DECIDE`；权限不足显示 `PermissionDeniedState` 与服务端 code，不伪造成功。
- SLA：`slaOverdue` 直接展示服务端布尔值，前端不按 `dueAt` 自行计算、不展示静态超时工单。
- 导航 `config/navigation.ts` 中该入口已去除 BLOCKED 徽标，label 改为「任务中心」。

## 9. 登录跳转死循环修复（QA B08）

- 缺陷：matcher `/platform/:path*` 包含 `/platform/login`，未登录访问登录页会再次重定向到自己（`ERR_TOO_MANY_REDIRECTS`）。
- 修复：`apps/web/src/middleware.ts` 在决策前显式豁免 `/platform/login` 及其子路径，并预留商户 `/login` 豁免；其它 `/platform/*`、`/dashboard/*` 的跳转与 `next` 参数行为不变，任务页鉴权未跳过。
- 回归断言：`apps/web/src/__tests__/phaseH-middleware-login.test.ts` 覆盖登录页不重定向、子路径豁免、任务页仍跳 `/platform/login?next=...`、商户后台仍跳 `/login`、有平台 cookie 放行、matcher 未变。
