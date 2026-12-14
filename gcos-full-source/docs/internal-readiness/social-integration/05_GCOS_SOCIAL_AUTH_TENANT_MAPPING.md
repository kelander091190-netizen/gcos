# GCOS Core ↔ Social 身份·租户·成员·权限映射

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：只读盘点产出。所有映射以 E 盘权威源码为准，无法确认标 UNKNOWN。
- 配套：`02_GCOS_SOCIAL_INTEGRATION_CONTRACT.md` §2-4。

---

## 1. 用户身份映射

| Core 概念 | 真实实现 | Social 对应 | 状态 |
|---|---|---|---|
| 用户行 | `app_user`（0001），唯一身份 | Social 不建用户表，引用 Core userId | EXISTS_VERIFIED |
| 会话 | httpOnly `gcos_session`；不透明令牌 hash 存 `app_session`；TTL 7 天 | 同域同源共享；Social 不自行签发 | EXISTS_VERIFIED（同域）/ NEEDS_BRIDGE（跨进程） |
| 当前用户 | `SessionGuard.canActivate` → `req.auth={userId,tenantId,role,sessionId}`；`GET /auth/me` | Social 服务内沿用同形 `req.auth` | EXISTS_VERIFIED（同域） |
| 身份上下文传递 | HTTP Cookie；服务内 `req.auth`；DB 事务 GUC `app.tenant_id/app.user_id` | 同款三段传递 | EXISTS_VERIFIED |
| 平台身份 | 独立 `gcos_platform_session` + `PlatformGuard`，`req.platform` | 平台侧 Social 治理功能复用 | EXISTS_VERIFIED |
| 买家身份 | 独立 `buyer-session.guard.ts`，显式 `req.auth=undefined` | Social 不混用买家路径 | EXISTS_VERIFIED |

**关键限制**：无服务间认证（M2M/client_credentials/内部 JWT 全仓 0 命中），无正式 Token 验证 API（校验内联 Guard）。Social 若为独立进程，必须新增 `PROPOSED POST /internal/auth/verify` 或 M2M——当前 `NOT_IMPLEMENTED`。

---

## 2. 租户与商户映射

| Core 概念 | 真实实现 | 判定 | Social 约束 |
|---|---|---|---|
| 商户权威标识 | `tenant_id CHAR(26) ULID`，`tenant` 表为根（0001:54-77） | EXISTS_VERIFIED | 用 `tenant_id` 识别商户 |
| 商户展示名 | `merchant_profile.display_name` | EXISTS_VERIFIED | 只读引用 |
| `merchant_id` | 仅 `gcos_merchant_id` 出现于未执行 0036，调用方传入 | **UNKNOWN** | **不得假设 == tenant_id**；不得依赖其存在 |
| tenant_id 来源 | 服务端生成（register `auth.service.ts:34-36`）或最早 membership 解析（`:177-188`）；Guard 以 session 为准；客户端输入从不采信 | EXISTS_VERIFIED | Social 不接收客户端 tenant_id |
| 多成员 | `membership` PK(tenant_id,user_id)；0041 DEFINER helper 支持一 owner 多 membership | EXISTS_VERIFIED | 复用 membership |
| 跨租户切换 | 无 API，取最早 membership | NOT_IMPLEMENTED | Social 不提供切换 |

---

## 3. 团队成员映射

- 权威表：`membership(tenant_id, user_id, role)`（`0001:63-69`）。
- 服务：`MerchantTeamService`（OWNER-only），负责邀请/变更/移除（`merchant-team.service.test.ts` 14/14）。
- 邀请令牌：`deliverOneTimeToken`（`token-delivery.ts:41-59`）——生产环境 `SUPPRESSED`（无真实邮件/短信 transport）。故"邀请自然人"在生产为 `BLOCKED_AUTH`，Social 不得假定可发邀请。
- Social 处理：复用 membership 为成员权威；Social 内团队角色若需细分，走 §4 域内权限映射，不改 `membership.role`。

---

## 4. 权限（RBAC）映射

### 4.1 生效路径（Core 真实）
- 角色枚举 `membership.role ∈ {MERCHANT_OWNER, MERCHANT_STAFF, MERCHANT_FINANCE}`（`0001:51`，已核验）。
- 静态能力矩阵 `apps/api/src/auth/merchant-permissions.ts:10-84`；`MerchantRoleGuard` + `@RequireMerchantPermission(...)`（`merchant-role.guard.ts:43-172`，写 `merchant_permission_audit`，单测 14/14）。
- 平台：`PlatformGuard + RequirePlatform('platform:*')`（`0007:88-108`）；`platform.guard.ts`（冻结哈希 `1f2cf6c2…`）。
- `merchant-permissions.ts:1-9` 明确**禁止**把新权限映射到平台角色词表。

### 4.2 动态命名空间
- `0047_phase31_merchant_rbac.sql` 定义 `merchant_role/merchant_permission/merchant_role_permission`，`permission_key` 正则 `^[a-z][a-z0-9_.:-]{1,63}$`（可含 `social:*`）。
- **但 0047 未执行**（`FILE CREATION ONLY` / 隔离用途），当前生效路径不支持动态 Social 命名空间 → `NOT_IMPLEMENTED`。

### 4.3 Social 兼容映射方案（不改 Core 代码，PROPOSED）
Social 服务内维护映射表：

| Social 权限 | Core 静态能力位 | 校验位置 |
|---|---|---|
| `social:post:read` | Core 只读能力（如 ANALYTICS/无） | Social 域内 |
| `social:post:create/update/delete` | Core CREATE/UPDATE/DELETE 能力位 | Social 域内 + Core 路由声明已有能力位 |
| `social:member:manage` | MEMBER_MANAGE（复用团队服务） | Core MerchantTeamService |
| `social:moderation:*` | 平台侧 `platform:*`（平台治理功能） | PlatformGuard |
| 更细粒度 | 无对应 Core 能力位 | Social 域内自检；若未来启用 0047 再按 `social:*` 扩展 |

规则：Core 路由只声明已存在的静态能力位；Social 细粒度权限在 Social 服务内校验；不触碰 `membership.role`，不改 `merchant-permissions.ts`。

---

## 5. 高风险二次验证（Step-up）映射——术语陷阱

- Core 高风险操作注册表 `high-risk-operation.registry.ts:137-148` 中，**唯一 ENFORCED 的 Step-up 绑定是 `identity_document_access`**。
- 该绑定实际挂在 `apps/api/src/files/file.controller.ts:50-59` 的 `downloadUrl`（服务 `file_object` 媒体预签名下载，强绑 product 关联）——**不是身份文件读取**。
- 身份文件走 `identity_encrypted_object`（0028，DB 内 AES-256-GCM BYTEA，`object_ref='identity-db://'`），与 `file_object`/MinIO 媒体分表分通道，物理与权限隔离。
- Step-up ticket 存于内存 Map（`step-up.service.ts:56-58`），非持久化。
- **结论**：Social 若引入身份文档，不会被 `identity_document_access` 装饰器自动覆盖；必须为自己的身份文档操作单独设计 Step-up 与存储隔离（`PROPOSED`），且不得与媒体混用。

---

## 6. RLS 上下文建立（Worker / 后台任务）

- 无中央 Worker 租户上下文构造器；由被调用 store 在事务内 `set_config('app.tenant_id','app.user_id',true)`（`database.module.ts:56-105`、`postgres-account-lifecycle.store.ts:55-56`）。
- 平台跨租户新标准：Dual-GUC `app.platform_ops_scope='1'` + 非空 `app.platform_actor_id`（0055，`FILE CREATION ONLY`/未注册账本/生产未执行，`BLOCKED_AUTH`）；旧路径 `app.platform_context`（单值，已收敛关闭）。
- 队列任务（文件扫描）通过载荷携带 `tenantId`（`packages/shared/src/file-scan.ts:14`），非框架级隔离。
- Social Worker：必须自行在事务内建立同款 GUC；独立 Queue/Worker 为 `PROPOSED`（当前无常驻 Worker）。

---

## 7. 映射状态汇总

| 映射项 | 状态 |
|---|---|
| 用户/会话同域复用 | EXISTS_VERIFIED（需同域同源） |
| 跨进程身份校验 / M2M | NOT_IMPLEMENTED / PROPOSED |
| tenant_id 识别商户 | EXISTS_VERIFIED |
| merchant_id 权威 | UNKNOWN |
| membership 团队成员 | EXISTS_VERIFIED（邀请投递 BLOCKED_AUTH） |
| 静态 RBAC 能力位 | EXISTS_VERIFIED |
| 动态 Social 权限命名空间 | NOT_IMPLEMENTED（0047 未执行） |
| Step-up 覆盖身份文档 | NOT_IMPLEMENTED（术语陷阱见 §5） |
| Worker 租户上下文构造器 | PARTIAL / UNKNOWN（依赖各 store SET LOCAL） |
