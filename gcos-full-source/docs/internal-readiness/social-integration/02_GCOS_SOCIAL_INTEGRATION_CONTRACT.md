# GCOS Core ↔ GCOS Social 系统集成契约（冻结基线 v1.0）

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：只读盘点产出，**集成契约草案**，供独立 Social 工作区冻结参考；任何实际接线需另行授权与评审。
- 状态词：`EXISTS_VERIFIED`（源码核实可复用）/ `NEEDS_BRIDGE`（需新增桥接）/ `PROPOSED`（建议、未实现）/ `UNKNOWN` / `BLOCKED_*`。
- 配套：`03_GCOS_SOCIAL_API_CONTRACT.yaml`（逐 operationId）、`04_GCOS_SOCIAL_DATA_OWNERSHIP.md`、`05_GCOS_SOCIAL_AUTH_TENANT_MAPPING.md`。

> 本契约只描述"当前 Core 真实提供什么"与"Social 应遵循什么约束"，不承诺未来实现。所有 PROPOSED 项在 Core 侧 0 实现，Social 不得据此假定接口存在。

---

## 1. 集成总原则

1. **单一权威身份源**：Core 是用户、租户、成员、角色的唯一权威；Social 不得建立并行用户体系或第二套登录。
2. **单一租户标识**：`tenant_id` 一律 `CHAR(26)` ULID，语义与 Core `gcos_tenant_id()` 一致；不假设 `merchant_id == tenant_id`（其权威 `UNKNOWN`）。
3. **单一支付/订阅权威**：Core 是支付状态机与订阅/费用的唯一权威（支付状态机冻结）；Social 不得建第二套支付状态机、钱包或资金清算。
4. **数据所有权分离**：Core 身份/租户/RBAC/订阅/文件基础表 Social 绝不重建；Social 社交域表在独立所有权边界内自建（见 04）。
5. **Migration 命名空间隔离**：Social 使用独立编号空间（建议 `S0001…`）与自有账本，不改写任何冻结 Core 迁移。
6. **诚实能力标注**：Mock/Sandbox/InMemory 标 `NOT_LIVE`/`authoritative:false`/`INTERNAL_SIMULATION`；PROPOSED 接口不得冒充已实现。

---

## 2. 身份与会话契约

| 契约点 | Core 现状 | Social 约束 |
|---|---|---|
| 会话载体 | httpOnly Cookie `gcos_session`（商户）、`gcos_platform_session`（平台），7 天 TTL，不透明令牌（非 JWT） | 同域同源下由网关注入/共享；Social 不自行签发会话 |
| 当前用户校验 | `SessionGuard.canActivate`（内联），`GET /auth/me` | 同进程/同域可复用；跨进程须 `NEEDS_BRIDGE` 新增受控验证端点 |
| 身份上下文 | HTTP `req.auth={userId,tenantId,role,sessionId}`；DB 事务 GUC `app.tenant_id/app.user_id` | Social 服务内沿用同形 `req.auth`；DB 操作沿用同款 `SET LOCAL` |
| 服务间认证 | 无 M2M/introspect/Token 验证 API | Social 独立服务调用 Core 须 `PROPOSED`（新增 M2M 或内部验证端点）；当前 `NOT_IMPLEMENTED` |
| 前端免二次登录 | 同源 `/api/v1` + `credentials:include` + middleware Cookie 守卫 | Social 菜单模块走同源；独立包跨域因 CORS 缺失不可行（`BLOCKED`） |

**桥接选项（均未实现，需授权）**：
- 选项 A（推荐，符合现有源码）：Social 作为同应用模块，请求经 Next rewrite → Core，复用 Cookie 与 Guard，**零新增认证**。
- 选项 B：Social 独立服务，新增 Core 侧 `POST /internal/auth/verify`（`'PROPOSED'`）+ 共享密钥或 M2M；须安全评审。

---

## 3. 租户与商户契约

- 识别商户字段：`tenant_id`（CHAR(26) ULID）。`tenant` 表为根（`0001`）；`merchant_profile.display_name` 为展示名。
- `merchant_id`：`UNKNOWN`，仅未执行 0036 的调用方传值；Social 不得假设存在稳定 merchant_id 主键。
- 多成员：`membership(tenant_id,user_id,role)` 为权威；Social 团队成员读写复用 `MerchantTeamService`（OWNER-only）。
- 上下文建立：事务内 `set_config('app.tenant_id'/'app.user_id', value, true)`；跨租户平台操作走 `app.platform_ops_scope='1'` + `app.platform_actor_id`（0055，未执行/`BLOCKED_AUTH`）或旧 `app.platform_context`。
- 跨租户切换：Core 无 API；Social 不提供切换（与 Core 对齐）。

---

## 4. 权限契约

- 生效路径：静态 `MerchantRoleGuard` + `merchant-permissions.ts` 能力矩阵；角色取 `membership.role` 三态。
- Social 细粒度权限：`PROPOSED` 域内映射表（Social permission → Core 静态能力 READ/CREATE/UPDATE/DELETE/MEMBER_MANAGE）。Core 路由只声明已有能力位；不得把 Social 权限映射到平台角色词表（`merchant-permissions.ts:1-9` 明禁）。
- 动态命名空间：`NOT_IMPLEMENTED`（0047 未执行）。若未来启用 0047，按 `merchant_permission.permission_key`（`^[a-z][a-z0-9_.:-]{1,63}$`，可含 `social:*`）扩展，不改 `membership.role`。

---

## 5. 数据与存储契约

- **共用 vs 独立**：源码不强制共用。推荐 Social 独立库或独立编号空间；若共用库，须先解决 Core 0023–0055 账本缺口（`BLOCKED_AUTH`）。
- 绝不重建：见 04 完整清单。
- tenant_id 一致性：`CHAR(26)` ULID + 同款 RLS 谓词 + 同款事务 GUC；分库时跨库 tenant 根一致性需事件同步（当前 `UNKNOWN`，须显式设计）。
- 审计字段：`created_at/updated_at TIMESTAMPTZ DEFAULT now()` 为主流；`deleted_at` 软删除非全表统一（11/约59）；Social 自定义并显式声明。

---

## 6. 基础设施适配契约

- **文件**：上传/扫描/元数据可受控复用；下载授权强绑 product（`EXISTS(product …)`），Social 无此关联 → Social 自持授权或经评审扩展 Core（`PROPOSED`）。身份文件（`identity_encrypted_object`）与媒体物理隔离，不混用。视频/转码/缩略图/分片均 `NOT_IMPLEMENTED`。
- **队列**：可复用 BullMQ 模式（确定性 jobId、attempts=3、指数退避）与 Outbox dedupe 模式；独立 `gcos-social-*` Queue 与 Worker 为 `PROPOSED`（当前无常驻 Worker、无通用队列工厂）。任务载荷带 tenantId；投递 sink 当前 NOOP。
- **计费**：只读订阅/用量端点可复用；`PLAN_CATALOG`/计费/账单/独立模块套餐 `NOT_IMPLEMENTED`。Social 若收费须经 PROPOSED 服务端套餐目录 + Payment Core，不得自建。

---

## 7. 前端嵌入契约

- 推荐：**同应用内独立业务模块**（仿 W3：`siteNav` + `ConsoleShell` 沉浸式 + `lib/w3/*`），静态菜单注册于 `config/navigation.ts`（字段 `label/href/icon/badge/cap`），路由挂 `/dashboard/social/**` 或平台侧。
- 复用：`components/ui/primitives`、`ResourceState`（四态）、`api-client`（同源 `/api/v1`）、`use-api-list`、`lib/errors`、`capability.ts`。
- 独立前端包：因 Core 无 CORS（0 命中）且 Cookie httpOnly  SameSite 限制，`BLOCKED`；除非网关层显式开放 CORS 并解决跨站 Cookie（当前 `PROPOSED`）。
- 能力标识：Social 模块使用 `cap` 字段声明能力；无权限时 `CapabilityBanner` 呈现，与 Core 一致。

---

## 8. 契约变更与版本

- 本契约版本 `1.0`，基于当前源码快照。Core 迁移账本、认证、CORS、订阅任一发生变化，须重新盘点并升版。
- 任何 Core 侧改动（如启用 0047、新增 M2M、补 CORS、注册 0023–0055 账本）都须单独授权，Social 不得假定其已发生。
- 契约冻结不等于实现冻结：PROPOSED 项在 Core 完成并验收前，Social 不得将其写入生产调用路径。
