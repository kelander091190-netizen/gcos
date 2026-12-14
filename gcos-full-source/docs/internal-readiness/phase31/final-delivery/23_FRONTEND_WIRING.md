# Phase31 前端真实页面接线交付（23_FRONTEND_WIRING）

范围：`apps/web/src`（商户端 / 平台端 / 地基组件 / API 传输层）。所有页面数据均来自同源 `/api/v1/**` 真实后端；不新增 memory repository 假数据，不把演示数据当作真实能力。

## 1. 地基组件

| 组件 / hook | 位置 | 说明 |
| --- | --- | --- |
| 鉴权跳转 | `apps/web/src/middleware.ts` | 商户 `gcos_session` / 平台 `gcos_platform_session` Cookie 判定；未登录跳转 `/login` 或 `/platform/login`；仅显式 `NEXT_PUBLIC_DEMO_MODE=true` 时跳过 |
| ResourceState | `apps/web/src/components/ui/ResourceState.tsx` | 统一 loading / error / empty / ready 四态，错误展示 code、可读文案、request_id 与重试按钮 |
| AsyncButton | `apps/web/src/components/ui/AsyncButton.tsx` | 写操作统一 busy、错误与 `ApiResult` 判定，不模拟成功 |
| Tabs / Modal | `apps/web/src/components/ui/Tabs.tsx`、`Modal.tsx` | 替换各页面重复 tab / 浮层实现 |
| useApiList / useApiDetail | `apps/web/src/lib/use-api-list.ts` | 列表/详情真实数据 hook，四态 + 重试 + request_id + reload；`use-real-list.ts` 已降级为兼容层 |
| ApiTable | `apps/web/src/components/domain/ApiTable.tsx` | 服务端字段直出的通用四态表格 |

## 2. 统一 API 错误映射（api-client.ts）

- `DEMO_MODE` 由 `!== 'false'` 改为 `=== 'true'`：默认与生产环境一律走真实 API；演示数据仅在显式启用时出现并带「示例数据」标识。
- 4xx（含服务端误标 `retryable` 的信封）强制 `retryable=false`，`describeError` 输出中文可读文案；5xx / `UPSTREAM_UNAVAILABLE` / 429 / fetch 失败最多重试 3 次（`MAX_API_RETRIES=3`），其余业务码 fail-closed 不重试。
- fetch 失败文案改为「当前离线或无法连接服务…请检查网络后重试」。
- 新增 `apiPut` 与 `csrfHeaders()`（双提交 `gcos_csrf` → `x-csrf-token`），供真实写端点使用；写操作不自动重试。

## 3. 商户端接线

| 页面 | 接线前 | 接线后（真实端点） | 四态 |
| --- | --- | --- | --- |
| `/dashboard` | 默认走演示订单/商品与示例趋势图 | `GET /orders`、`/products`、`/merchant/reports/overview`；统计只计服务端行 | ResourceState × 2 |
| `/dashboard/orders` | 默认演示订单 | `GET /orders`，服务端 status 原样显示 | ResourceState |
| `/dashboard/orders/[orderNo]` | mock 数组 + `notFound()` | `GET /orders/:orderNo`；未知单号进空态 | ResourceState |
| `/dashboard/products` | 默认演示商品、编辑链到不存在的 `/edit` | `GET /products`；编辑链到 `/products/:id` | ResourceState |
| `/dashboard/products/[id]` | mock 详情与写死版本时间线 | `GET /products/:id` + `GET /files` | ResourceState + ApiTable |
| `/dashboard/fulfillment` | 写死交付列表 | `GET /merchant/fulfillment/orders`；状态机图仅作契约示意 | ApiTable |
| `/dashboard/refunds` | 3 条写死退款 | `GET /merchant/refunds`；写操作仍按 REFUND 冻结语义 BLOCKED | ApiTable + Modal |
| `/dashboard/settlement` | 写死金额与结算历史 | `GET /merchant/settlement/center`、`/merchant/settlement/applications` | ResourceState + ApiTable |
| `/dashboard/reports` | 写死 GMV/转化率 | `GET /merchant/reports/overview`、`/merchant/reports/ops/governance` | ResourceState + ApiTable |
| `/dashboard/customers`、`disputes`、`files`、`tickets`、`transactions`、`notifications` | `SimpleTablePageView` 在默认 demo 下出示例行 | 默认走真实端点：`/merchant/customers`、`/merchant/ops/disputes`、`/files`、`/merchant/ops/tickets`、`/merchant/transactions`、`/merchant/ops/notifications` | SimpleTablePageView 四态 |
| `/dashboard/settings/team` | `teamPage` 示例表 | `GET /merchant/team/members`、`/invitations`；`POST /invitations`、`POST /invitations/:id/resend`、`PATCH /invitations/:id/cancel`、`PATCH /members/:userId/role`、`PATCH /members/:userId/remove` | ResourceState + Tabs + Modal + AsyncButton |
| `/dashboard/settings/profile` | 只读示例表 | `GET /merchant/profile` + `PATCH /merchant/profile` 真实保存 | ResourceState |
| `/dashboard/settings/provider` | 只读示例表 | `GET /merchant/provider-account/`、`/binding`、`/capabilities`；`POST /binding/activate` | ResourceState + ApiTable |
| `/dashboard/settings/identity` | 只读示例表 | `GET /merchant/kyb/status`、`/merchant/kyb/history` | ResourceState + ApiTable |
| `/dashboard/settings/account` | 写死 MFA 状态与假表单 | `GET /auth/me`；`POST /auth/mfa/enroll|confirm|unbind`、`/auth/sessions/revoke-all`；邮箱换绑/Owner 交接明确 BLOCKED | ResourceState + Tabs |
| `/dashboard/store` | 写死店铺字段与假保存 | `GET /store/`、`PATCH /store/:id`；域名/政策页 BLOCKED | ResourceState + Tabs |
| `/dashboard/website/quick`、`template` | 写死模板卡片与「站点已生成」假完成 | 统一内核 `templateGallery()`（`GET /website/templates/gallery`）加载真实模板并跳转模板中心 | ResourceState |
| `/dashboard/website/editor`、`templates` | 已接 W3 内核 | **未改动**，保持单一引擎 | 原有四态 |

## 4. 平台端接线

| 页面 | 接线前 | 接线后（真实端点） | 四态 |
| --- | --- | --- | --- |
| `/platform/merchants` | 默认演示商户，写死 onboarding 状态 | `GET /platform/merchants`，仅服务端字段 | ResourceState |
| `/platform/merchants/[id]` | mock 详情 | `GET /platform/merchants/:id`；`POST /platform/merchants/:id/status`（reason + confirmPassword） | ResourceState |
| `/platform/orders` | demo 表 | `GET /platform/orders` | SimpleTablePageView |
| `/platform/orders/[orderNo]` | mock 详情 | `GET /platform/orders/:orderNo/detail`，平台不代改单 | ResourceState |
| `/platform/refunds` | 4 条写死退款 | `GET /platform/refunds/`；`POST /:refundId/review|decision|resolve-unknown` | ApiTable + AsyncButton |
| `/platform/disputes`、`/[id]` | 写死 13 态与假案件 | `GET /platform/ops/disputes`、`/:id`；`POST /:id/under-review|resolve|close` | ApiTable / ResourceState |
| `/platform/tickets`、`/[id]` | demo 表 / 写死会话 | `GET /platform/ops/tickets`、`/:id`；`POST /:id/reply|assign|start|resolve|close|reopen` | SimpleTablePageView / ResourceState |
| `/platform/audit`、`/ledger` | demo 表 | `GET /platform/audit`、`/platform/ledger` | SimpleTablePageView |
| `/platform/settings` | 假「保存配置」按钮 | `GET/PUT /platform/ops/settings`，写入需理由与 OWNER | ResourceState + AsyncButton |
| `/platform/settings/feature-flags` | 不存在 | `GET/PUT /platform/ops/settings/:key`（新增页面） | ResourceState + AsyncButton |
| `/platform/ops/tasks` | 不存在 | **BLOCKED**：后端无 tasks 路由；只展示已核实的 `GET /platform/ops/outbox` | ApiTable（outbox） |

## 5. 订阅 / 事故（白名单按真实后端补入）

- `apps/web/src/lib/api-endpoints.ts` 新增 `subscription` 与 `incident` 两组 `API_PATHS` 及 10 条 `API_OPERATIONS`，路径与 operationId 逐条对齐 `apps/api/src/unified/subscription.controller.ts`、`incident.controller.ts`：
  - `GET /merchant/subscription`（`merchantSubscriptionCurrent`）、`POST /merchant/subscription`、`/transitions`、`GET /entitlement`、`POST /plan-preview`、`GET /events`
  - `GET /platform/ops/incidents`、`GET /:id`、`POST /incidents`、`POST /:id/transitions`（`platformIncidentList/Get/Create/Transition`）
  - **说明**：这些端点此前不在契约白名单；按后端真实 controller 路由补入（不是绕过校验）。无独立 `plans` 目录端点，订阅页只展示当前订阅的 plan 快照并标注目录 BLOCKED。
- `/dashboard/settings/subscription`：当前订阅 / 套餐快照 / 权益判定 / 事件流水四 Tab，写操作带 CSRF 头。
- `/platform/incidents`、`/platform/incidents/[id]`：列表、详情、创建与 7 态流转，全部真实端点 + CSRF 头。

## 6. 仍 BLOCKED 清单

1. `/platform/ops/tasks`：后端无对应 API，页面明确 BLOCKED，无静态假任务。
2. 订阅套餐目录 `GET /merchant/subscription/plans`：后端不存在，仅展示当前订阅快照。
3. 退款放行 / 履约写操作：`REFUND` 权威证据链与 Migration 0043 未解除，页面只读；未伪造写成功。
4. 邮箱换绑 / Owner 交接 / 自定义域名绑定 / 政策页保存：无对应后端端点，页面明确 BLOCKED。
5. Provider 沙盒激活需 OWNER + step-up + 审批证据，前端只提交真实端点，不模拟激活。

## 7. W3 单一引擎声明

本次**未修改** `apps/web/src/lib/w3/**`、`apps/web/src/components/w3/**` 与 Phase30 三个入口 / 八个商品 Block 的渲染逻辑；未新增任何页面级 blocks 渲染器。W2 快速建站与模板页统一调用 `templateGallery()`；W3 编辑器与模板中心仍走 `lib/w3/api` 的同一内核。`baseUpdatedAt` CAS 逻辑未触碰。

## 8. 验证

- `pnpm --filter @gcos/web typecheck`：通过。
- `pnpm --filter @gcos/web test`：10 个测试文件 / 103 个用例全部通过（新增 `phase31-real-wiring.test.ts` 20 例）。
- `NEXT_DIST_DIR=.next-phase31-frontend pnpm --filter @gcos/web build`：通过，新增路由均已生成（含 middleware 34.4 kB）。
