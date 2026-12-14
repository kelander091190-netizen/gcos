# 认证、RBAC、RLS 与安全矩阵

当前源码核验：2026-12-09 重新读取 Guard、权限矩阵、`contracts/rbac-api-matrix.csv`（276 行）。

权威输入：PRD v2.2 安全章节与附录、当前源码守卫/权限矩阵、Phase24 冻结与敏感扫描日志、Phase24 RLS 租户隔离报告、前端交接包 06/07 文档。本任务只读，不连接生产、不关闭 RLS、不放大权限、不修改冻结文件。

## 1. 冻结边界与敏感扫描（当前只读重算值与 Phase24 日志一致）

```text
Phase24 frozen hash and sensitive scan (final)
=== FROZEN HASHES ===
apps/api/src/auth/session.guard.ts ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de
apps/api/src/platform/platform.guard.ts 1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81
packages/contracts/src/payment-state-machine.ts b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9
docs/prd-audit/matrix_136.json 0a5257998e946a86a915699e7a4ed7c1c3f0ac0fbec9778de28ced2a51c4cd97
infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac
=== SENSITIVE SCAN ===
SCOPE apps/api/src, apps/web/src, packages, infrastructure/db, docs/internal-readiness/phase24
RULE private-key/AWS-key/live-provider URL: all files; fictional-email/token-literal: production files only; allow example.* and gcos.local placeholders
SCANNED_FILES 840
HIT_COUNT 0
RESULT PASS
```

## 2. 认证与 RBAC

## 1. 会话与凭据

| 通道 | 凭据 | 来源 | 前端要求 |
| --- | --- | --- | --- |
| 商户后台 | HttpOnly cookie `gcos_session` | `auth.controller.ts` / `SessionGuard` | `credentials: include`；不可自存 tenant/role |
| 平台后台 | HttpOnly cookie `gcos_platform_session` | `platform-auth.controller.ts` / `PlatformGuard` | 与商户 cookie 不互通 |
| 买家/GUEST | buyer session + CSRF cookie | `buyer.controller.ts` / `BuyerSessionGuard` | 写请求带 `x-csrf-token` |
| Quote 历史 | `Authorization: Bearer <opaque>` | `quote.controller.ts` | 单次凭据，不进 URL/localStorage |

`GET /auth/me` 返回当前商户身份；平台侧由平台会话解析；买家侧 `GET /buyer/session` / `GET /buyer/identity-links`。

## 2. 商户角色与权限

权威矩阵：`apps/api/src/auth/merchant-permissions.ts`

| 角色 | 权限 |
| --- | --- |
| `MERCHANT_OWNER` | READ / CREATE / UPDATE / DELETE / PUBLISH / REVIEW / REFUND / SETTLEMENT_READ / SETTLEMENT_REQUEST / MEMBER_MANAGE / SETTINGS_MANAGE |
| `MERCHANT_STAFF` | READ / CREATE / UPDATE / PUBLISH / REVIEW |
| `MERCHANT_FINANCE` | READ / SETTLEMENT_READ / SETTLEMENT_REQUEST |

注意：DB enum 中还存在 `MERCHANT_STAFF`、`MERCHANT_FINANCE`；团队邀请可邀请的角色由 `TEAM_INVITED_ROLES` 约束。SUPPORT/VIEWER 等描述属于平台角色或历史文案，前端不得据此给商户成员赋权。

## 3. 平台角色与权限

权威矩阵：`infrastructure/db/0026_commercial_v1_operations.sql` 的 `gcos_platform_role_permissions()`。

| 角色 | 关键权限 |
| --- | --- |
| `PLATFORM_OWNER` | 全部 14 位，含 `platform:role:manage`、`platform:refund:resolve` |
| `PLATFORM_ADMIN` | 除 `role:manage` 外全部业务位，含 `refund:resolve` |
| `PLATFORM_SUPPORT` | 读写/商户暂停/refund read/decide/submit/risk；**无** `refund:resolve`、无 ledger read |
| `PLATFORM_VIEWER` | dashboard/merchant/store/product/order/refund:read/risk:read；只读 |

`CommercialPlatformGuard` 对 `refund:read|decide|submit`、`ledger:read`、`risk:read` 有 legacy alias 兼容；`refund:resolve` 没有 alias，必须真实拥有该位。

## 4. 页面访问（前端只做 UI 收敛）

- `/dashboard/**`：`gcos_session` + `SessionGuard`；进入页面先 `me()`，失败跳 `/login?next=...`。
- `/platform/**`：`gcos_platform_session`；失败跳 `/platform/login`。
- `/cart/**`、`/checkout/**`、`/pay/**`、`/support/**`：buyer session / one-time access token；写操作需 CSRF。
- `/s/**`、`/w/**`、`/{locale}/**`：公开匿名安全投影。
- 详细逐页角色见 `evidence/RBAC_PAGE_MATRIX.csv`。

## 5. 高风险操作与 Step-up

- 高风险动作在 `apps/api/src/auth/high-risk-operation.registry.ts` 与 `mfa-policy.ts` 中登记。
- Step-up 挑战：`POST /auth/mfa/step-up/challenge`，接受 6 位 TOTP 或 recovery code。
- 前端不得在客户端自行判断“已 Step-up”；必须以服务端响应与请求上下文为准。

## 6. MFA 当前状态

- `MFA_ENFORCEMENT_MODE`：`off | shadow | enforce`。
- 未显式设置时，production/preproduction 默认 `enforce`，其他环境默认 `shadow`。
- Phase24 隔离 API 使用 `shadow`；商业 enforce 未授权。
- MFA enroll/confirm/unbind/recovery 路由存在，但真实外部投递未授权。

## 7. 租户隔离

- 所有商户数据读取必须经服务端派生的 tenant context；`withTenant()` 设置 `SET LOCAL app.tenant_id`。
- `gcos_app` 无 superuser / bypass RLS。
- 公开端点只返回安全投影，不暴露内部 tenant/store ID。
- 前端传来的 `tenantId`、`buyerId`、内部 `orderId` 一律不得作为权限依据。

## 8. 失败处理约定

| 情况 | 后端行为 | 前端建议 |
| --- | --- | --- |
| 未认证 | 401 `AUTH_UNAUTHENTICATED` / `PLATFORM_UNAUTHENTICATED` / `BUYER_SESSION_INVALID` | 清本地视图态，跳对应登录页 |
| 无权限 | 403 `PLATFORM_FORBIDDEN` / `TENANT_ACCESS_DENIED` / `ORDER_INVALID_ACCESS` | 显示权限不足，不重试 |
| 会话过期 | 401 + 清 cookie（平台守卫） | 提示重新登录 |
| 跨租户 | 404 `NOT_FOUND` / 资源类错误 | 不得泄露资源存在性 |
| CSRF 失败 | `BUYER_CSRF_INVALID` / `CSRF_INVALID` | 重新获取 session/CSRF 后重试一次 |

## 9. 强制规则

**前端隐藏按钮不等于安全授权。** 所有权限必须由后端 Guard / 权限位 / RLS 再次执行。前端只负责呈现与交互收敛。

## 3. RLS 与租户隔离

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第十节

## 结果

`RLS_TENANT_ISOLATION: PASS_WITH_GAPS`

## 应用角色证明

继承 Phase23 只读证据 `runtime/P23_RLS_APP_ROLE_PROOF.log`：

```text
gcos_app  rolsuper=f  rolbypassrls=f
product          relrowsecurity=t  relforcerowsecurity=t
customer_order   relrowsecurity=t  relforcerowsecurity=t
buyer_identity_link relrowsecurity=f relforcerowsecurity=f
```

- 正确租户上下文可读虚构商品与订单。
- 另一租户上下文与空租户上下文均 0 行。
- 未在 Phase24 关闭 RLS 或 FORCE RLS。

## 本阶段新增隔离路径

- B-02：信任锚点返回权威 `tenantId` 后，订单读取在 `withTenant()` 事务内完成；客户端不能提供 `tenantId`。
- B-03：订单、权益、履约桥、退款事实全部在 `withTenant()` 中读取；退款走受控 DEFINER reader，不扩大 `gcos_app` 权限。
- 团队邀请复用 `ops_idempotency_request`，事件查询限定 scope / principal / tenant；OWNER-only 的 resend/cancel 保持。
- 财务治理 append-only 事件 scope 为 `PLATFORM`，审批人来自已认证 session，不信任请求体身份。

## API 层负向证据

继承 Phase23 与 Phase24 E2E：

- 未授权团队路由 401。
- 未授权平台审计 401。
- 虚构商户读取其他租户/不存在商品 404。
- 错误订单访问 token 403。
- B-02 非法订单号 422；session 无邮箱 fail-closed。

## GAPS

- `buyer_identity_link` 仍非 FORCE RLS，不能列为完整租户隔离保障。
- `gcos_test_admin` 可绕过 RLS，只用于只读治理证据，不作为应用隔离证据。
- 未对三端所有表逐表重跑 RLS 矩阵。
- 财务治理使用 PLATFORM scope 通用表，未做跨租户负向浏览器 E2E。

## 证据

- `runtime/P23_RLS_APP_ROLE_PROOF.log`
- `runtime/P23_MIGRATION_RLS_READONLY.log`
- `runtime/P24_E2E_RESULTS.json`
- `PHASE24_SECURITY_REGRESSION_REPORT.md`

补充静态证据：`docs/audit/full-platform-function-asset-audit/01_EXECUTIVE_SUMMARY.md` 记录 74 个 RLS Policy / 74 个 FORCE RLS 语句；该数量为静态提取，不等同于三端所有表逐表运行态矩阵。当前审计仍未把 `buyer_identity_link` 列为 FORCE RLS 保障。

## 4. 持久化真实性与安全语义

证据来源：源码中的 `*persistence-mode.ts` / adapter，Phase24 E2E 与重启证据 `docs/internal-readiness/phase24/runtime/`，以及 Phase23 数据库只读证据。

## 1. 分级定义

- `POSTGRES_PERSISTED_VERIFIED`：真实 PG16 读写并有重启后读取证据。
- `PG16_RUNTIME_PASS`：真实 PG16 读写，但重启逐字段证据不完整。
- `REPOSITORY_IMPLEMENTED_UNVERIFIED`：Repository/Adapter 源码存在，未做运行态验证。
- `MEMORY_DEFAULT`：默认模式为内存，源码存在不代表持久化。
- `MOCK_ONLY` / `NOOP`：隔离模拟或未执行。
- `BLOCKED_MIGRATION_0043`：被未授权 Migration 阻塞。
- `BLOCKED_EXTERNAL`：外部服务/合同/环境缺失。
- `NOT_IMPLEMENTED`：源码或路径不存在。

## 2. 模块矩阵

| 模块 | 当前默认 | Phase24 隔离运行态 | 证据等级 | 前端可见约束 |
| --- | --- | --- | --- | --- |
| Merchant / Store / Product | PostgreSQL | 店铺、商品、公开目录真实读写 | `PG16_RUNTIME_PASS` | 公开状态取服务端投影 |
| Order / OrderItem / OrderAccess | PostgreSQL | 订单创建、Mock 支付、查询 201/200 | `PG16_RUNTIME_PASS` | 不显示内部 order id |
| Payment Intake | PostgreSQL | Mock payment fact；无真实 Provider | `MOCK_ONLY` | 不得称为真实资金 |
| Refund | PostgreSQL | 创建请求 422（权威证据缺失） | `PG16_RUNTIME_PASS`（读）/ `BLOCKED`（申请链） | 冻结语义，不放宽 |
| Delivery Entitlement / Download | PostgreSQL | entitlement active、download URL 可读 | `PG16_RUNTIME_PASS` | 下载凭据有时效 |
| Fulfillment（服务订单） | `FULFILLMENT_PERSISTENCE_MODE=memory` | 买家视图返回 `BLOCKED_MIGRATION_0043` | `BLOCKED_MIGRATION_0043` | 空数组不等于完成 |
| MerchantEntityBinding | `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE=memory` | 未 cutover | `MEMORY_DEFAULT` / `BLOCKED_MIGRATION_0043` | 不显示真实主体绑定 |
| Ops Ticket | `OPS_PERSISTENCE_MODE=memory` | create/list 200；重启读取链路 200 但返回空 | `MEMORY_DEFAULT`（Phase24） | 完整状态机未验证 |
| Dispute | `OPS_PERSISTENCE_MODE=memory` | create/list 200；重启读取链路 200 但返回空 | `MEMORY_DEFAULT`（Phase24） | 完整状态机未验证 |
| Outbox | `OPS_OUTBOX_MODE=memory`（源码默认） | Phase24 隔离 API 设置 `postgres` | `PG16_RUNTIME_PASS`（隔离）/ `MEMORY_DEFAULT`（默认） | 投递多为 NOOP，不当成真实送达 |
| AccountLifecycle | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory` | 未 cutover | `MEMORY_DEFAULT` | 导出/关闭不是真实全量数据删除 |
| TeamInvitation | 新增事件持久化 | CREATE/ACCEPT 后重启 invitations/members 200 | `POSTGRES_PERSISTED_VERIFIED` | 通知 `SUPPRESSED`，非真实邮件 |
| FinanceApproval / PeriodLock | 新增事件持久化 | create/decide/lock/read + 重启 approval/period_state 200 | `POSTGRES_PERSISTED_VERIFIED` | 无 Ledger 写入、无资金移动 |
| W3 Template Center | PostgreSQL `website_template` | gallery/detail/public page 200 | `PG16_RUNTIME_PASS` | 公开投影不含内部 ID |
| Website / Page / Block / Release | PostgreSQL | Phase23 保存草稿/发布/公开访问 PASS，Phase24 读取 200 | `PG16_RUNTIME_PASS` | 只用统一内核 |
| Notification | Outbox + ops_notification | 隔离投递多为 NOOP | `NOOP` / `MOCK_ONLY` | 不显示真实送达成功 |
| ClamAV / File Scan | 表结构存在 | 无 clamdscan/clamscan/mc、无 Worker | `BLOCKED_EXTERNAL` | 不得把 Mock 扫描显示为 clean |
| Provider / ProviderTransaction | 适配器与表存在 | 无真实 Provider 合同/Sandbox | `BLOCKED_EXTERNAL` | 不显示真实支付/结算能力 |
| RiskEvent / SLA | 领域函数存在 | 无公开 API 持久化路径 | `NOT_IMPLEMENTED`（持久化） | 只展示 API 返回事实 |

## 3. 关键默认常量

```text
OPS_PERSISTENCE_MODE=memory|shadow|postgres        default memory
OPS_OUTBOX_MODE=memory|shadow|postgres             default memory
ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory|postgres default memory
FULFILLMENT_PERSISTENCE_MODE=memory|postgres       default memory
MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE=...       default memory
MFA_ENFORCEMENT_MODE=off|shadow|enforce            prod/preprod default enforce, else shadow
```

非法值一律 fail-closed，不静默回退 memory。禁止非原子双写冒充原子；在线 cutover 需单独授权。

## 4. Migration 依赖

- 0028 / 0042 / 0043 在 V2 Registry / Current / Attempt 均为 0 行。
- `public.identity_entity`、`gcos_buyer_order_resolve_internal`、`gcos_buyer_fulfillment_view` 缺失。
- 0043 文件哈希 `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`，未修改。
- 本交接任务未执行任何 Migration Up/Down。

## 5. 重启证据

`runtime/P24_RESTART_PERSISTENCE.json`：invitations / members / approval / period_state 均 200 且保留关键事实；tickets / disputes 读取链路 200 但空数组，不升级为 PASS。

## 5. 既有安全缺口（不得在统一开发中遗漏）

| 缺口 | 当前证据 | 统一设计约束 |
| --- | --- | --- |
| 真实 Provider/Webhook/资金 | BLOCKED_EXTERNAL；PAY-006/PAY-013 等 | 不得虚构验签或真实资金事实；合同/Sandbox/授权先决 |
| 生产 MFA enforce | MFA_ENFORCEMENT_MODE 隔离 shadow；商业 enforce 未授权 | 只能做 shadow/内部验证；不得切换生产 enforce |
| Step-up 真实 handler | 审计摘要记录 7 个真实 handler、4 项 NO_REAL_HANDLER | 高风险操作必须服务端判定，不得前端自称已 step-up |
| Health ready | 审计记录 DB/Redis 恒 skipped，F-20 假阳性 | ready 探针需真实依赖检查；当前不得标 PASS |
| 通知投递 | NOOP / 模拟令牌；AUTH_TOKEN_SIMULATION_DELIVERY 仅隔离 | 不得显示真实送达 |
| 账本语义 | Financial Ledger observation-only | 账本记录不等于真实资金到账 |
| buyer_identity_link | 非 FORCE RLS；身份链接 API 401 | 不得仅凭邮箱自动合并；需显式 Claim 与审计 |
| ClamAV | 无 clamdscan/clamscan/mc、无 MinIO/Worker 容器 | 不得用 Mock 冒充 clean |
| 财务治理 | append-only 事件重启可读；无 Ledger 写入 | 不得做真实资金移动或把审批当结算 |

## 6. 判定

```text
SECURITY_EVIDENCE: PHASE24_FROZEN_HASHES_MATCH + SENSITIVE_SCAN_0_HIT
RLS_TENANT_ISOLATION: PASS_WITH_GAPS
PRODUCTION_SECURITY_ACTIONS: NOT_PERFORMED
COMMERCIAL_MFA_ENFORCE: NOT_AUTHORIZED
```
