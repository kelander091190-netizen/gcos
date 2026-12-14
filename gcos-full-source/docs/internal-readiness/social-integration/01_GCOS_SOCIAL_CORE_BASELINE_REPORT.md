# GCOS Core 技术基线报告（面向 GCOS Social 集成）

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：**只读技术盘点**。未修改任何业务源码、Migration、数据库、生产配置；未连接生产库、真实 Provider、真实资金、真实身份资料；未启动服务、未运行测试。
- 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（E 盘源码，非 GitHub 副本）。
- PRD 基线：`GCOS_Core_Product_Production_PRD_v2.2.docx`，SHA-256 `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`。
- 证据来源：四份只读调研笔记 `_research/A_IDENTITY_TENANT_RBAC.md`、`D_DATABASE_FILES.md`、`F_QUEUE_API_BILLING.md`、`I_FRONTEND_DEPLOY.md`（A–J 十领域全覆盖），并由 total-lead 对关键断言做源码交叉核验（见 §6）。
- 状态分类：`IMPLEMENTED_AND_VERIFIED` / `IMPLEMENTED_NOT_VERIFIED` / `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH` / `UNKNOWN`。

> 口径声明：`IMPLEMENTED_AND_VERIFIED` 表示"能力实现被真实源码行直接核实且内部自洽"，**不等于生产就绪**。测试通过 ≠ 生产可用；Mock / Sandbox / InMemory ≠ 真实生产能力；架构设计文档不作为完成依据；API 名称不推断实际安全性。凡无法从现有证据确认者一律 `UNKNOWN`。

## 产品形态约束（创始人修正，最高优先级）

**GCOS Social 是 GCOS 全球商业操作系统内部的原生业务板块，不是独立应用、独立 SaaS 产品或需要商户单独登录的外部系统。** 独立工作区与独立 GitHub 仓库**仅用于开发阶段的代码隔离、协作与审计**，不代表最终产品独立。最终产品形态唯一目标：商户从 GCOS 统一后台进入 Social 板块，**不需要独立注册、独立登录或维护第二套商户身份/租户/权限体系**。

据此，本次基线补充盘点（`10`–`13` 号专题报告）确认：
- 当前 GCOS 商户后台**不存在任何 Social 页面/路由/菜单**（`social_links` 仅为官网社交链接组件，非业务板块）；Social 功能当前 `NOT_IMPLEMENTED`，无虚报（见 `10` §5）。
- 源码中**无 Social 独立登录/注册/会话/第二套身份痕迹**（全仓 grep 0 命中，见 `11` §5）；统一会话 `gcos_session`、MerchantEntity/Tenant、RBAC、RLS、文件存储、队列、订阅均按原生板块方式复用（PROPOSED，见 `11`/`12`/`13`）。
- 集成方案以"同应用原生模块 + 同源 `/api/v1` + 统一后台菜单"为唯一目标（方案 A 形态），开发期的独立仓库仅是隔离手段（见 `09` 及 `10` §8）。

---

## 0. 执行摘要（15 问速答）

| # | 问题 | 结论 |
|---|---|---|
| 1 | Social 能否在完全独立工作区开发？ | **能**（当前 Core 中无任何 Social 业务实现；独立开发不触碰 Core），但最终集成方式受 § Tox 决策约束 |
| 2 | 是否需要与 Core 共用数据库？ | **不强制**。源码既不要求也不禁止；"可共用"≠"必须共用"，独立库技术可行但未验证 |
| 3 | 可否复用 Core 身份认证？ | **同域可复用（需桥接）**：共享 httpOnly `gcos_session` + `app_session`；无跨进程 Token 验证 API |
| 4 | 可否复用 Core 租户体系？ | **复用规范可，复用实例需约定**：权威标识 `tenant_id`(CHAR(26) ULID)，`withTenant` 双 GUC RLS |
| 5 | 可否复用 Core RBAC？ | **静态部分可**：`MerchantRoleGuard` + 静态能力矩阵；不支持动态 Social 命名空间（生效路径） |
| 6 | 可否复用 Core 文件服务？ | **上传/扫描/元数据可受控复用；下载授权不可直接复用**（强绑 product 关联） |
| 7 | 可否复用 Core 队列？ | **模式可复用**：BullMQ 确定性 jobId + Outbox dedupe；无通用队列工厂、无常驻 Worker、无 Social Queue |
| 8 | 可否复用 Core 订阅和额度？ | **只读 API 可复用**：订阅/权益/用量端点存在；但均为 INTERNAL_SIMULATION/NOT_PRICED，无服务端套餐目录、无计费 |
| 9 | Social 前端如何原生嵌入 Core？ | **同应用内独立业务模块**（仿 W3 范式）+ 静态菜单注册 + 同源 API/Cookie，最符合现有源码 |
| 10 | 哪些接口已经存在？ | 见 `03_GCOS_SOCIAL_API_CONTRACT.yaml`：约 12 个 operationId 为真实可复用 |
| 11 | 哪些接口需要新增？ | Social CRUD/信息流/审核/排期全部 `PROPOSED`；CORS、服务端套餐目录、M2M、Token 验证端点为 `PROPOSED`/不存在 |
| 12 | 哪些工作必须等 Core Phase36/37 完成？ | 全量备份镜像同步、D14 终验当前在途；本盘点不依赖其结论但集成冻结应在其完成后 |
| 13 | 哪些能力受外部平台审核限制？ | 真实 Provider 接入、真实资金、真实邮件/短信投递、MFA 真实因子、KYC/KYB、MinIO/ClamAV 真实实例 |
| 14 | 当前最大的五项集成风险 | 见 §5：账本缺口、无 M2M/Token 验证、无 CORS、动态 RBAC 未执行、订阅无计费/套餐目录 |
| 15 | 推荐最终系统架构 | 见 `09_GCOS_SOCIAL_CORE_COMPATIBILITY_DECISION.md`：同应用模块 + 独立 Social 工作区 + 独立编号空间 + 契约驱动集成 |

---

## 1. 身份认证体系（领域 A）

| 能力 | 状态 | 源码证据 | 限制 |
|---|---|---|---|
| 商户登录/登出 | IMPLEMENTED_AND_VERIFIED | `auth.service.ts:106-247` | 真实 PG 测试 `auth.service.test.ts` 7/7（PHASE25 日志） |
| 不透明会话令牌（非 JWT） | IMPLEMENTED_AND_VERIFIED | `crypto.ts:38-46`；TTL 7 天 `session.guard.ts` | 非 JWT，无自包含声明 |
| httpOnly Cookie `gcos_session` | IMPLEMENTED_AND_VERIFIED | `session.guard.ts:15`；`api-client.ts:74` credentials:include | 同源共享前提 |
| 身份 Guard 与上下文 | IMPLEMENTED_AND_VERIFIED | `SessionGuard.canActivate` `session.guard.ts:49-121`，注入 `req.auth={userId,tenantId,role,sessionId}` | 内联校验，无 HTTP 端点 |
| `GET /auth/me` | IMPLEMENTED_AND_VERIFIED | `auth.controller.ts:76-82` | — |
| 平台独立登录 | IMPLEMENTED_AND_VERIFIED | `platform.service.ts:33-76` + `platform.guard.ts` | 独立 cookie `gcos_platform_session` |
| MFA | PARTIAL / BLOCKED_AUTH | `account-security.service.ts` 有代码；0030 迁移 `FILE CREATION ONLY`；`mfa-real-flow` 7 skipped | 生产因子与投递 SUPPRESSED |
| Step-up 二次验证 | PARTIAL | `step-up.service.ts:56-58` 内存 Map；`high-risk-operation.registry.ts:137-148` | ticket 内存；唯一 ENFORCED 绑定 `identity_document_access` 实挂 `file.controller.ts:50-59` 的媒体下载，非身份文件 |
| 服务间认证（M2M） | NOT_IMPLEMENTED | 全仓 grep 无 introspect/client_credentials/内部 JWT | 无正式 Token 验证 API |
| 跨进程身份复用 | NOT_IMPLEMENTED | 校验逻辑内联 Guard，未暴露端点 | Social 跨进程须新增受控验证端点 |

**对 Social 的结论**：同域同源可共享登录态（读同一 Cookie、同一 `app_session` 校验），但"验证当前用户"的逻辑不可远程调用；跨进程/跨域复用必须新增受控身份桥接（本次不改 Core 代码，标 `PROPOSED`）。

---

## 2. 租户、商户与 RBAC（领域 B/C）

- **商户权威标识 = `tenant_id`（CHAR(26) ULID）**（`0001_auth_tenant.sql:54-77`）；商户名为 `merchant_profile.display_name`。`merchant_id` 权威 `UNKNOWN`——仅 `gcos_merchant_id` 出现于未执行的 0036，调用方传入，**不得假设 `merchant_id == tenant_id`**。
- `tenant_id` 服务端生成（register `auth.service.ts:34-36`）或从最早 `membership` 解析（`:177-188`），Guard 以 session 为准；客户端 header/body 从不采信。
- 用户可属多商户（`membership` PK(tenant_id,user_id)，0041 DEFINER helper）；**无跨租户切换 API**，取最早 membership。
- 租户上下文：`withTenant()/withAuthenticatedTenant()`（`database.module.ts:56-105`）在事务内 `set_config('app.tenant_id','app.user_id',…,true)`；`gcos_tenant_id()`（`0001:82-90`）空 GUC 返回 NULL → RLS 0 行（fail-closed）。
- RLS 已真实 PG 验证核心表；**后续表 0030/0043/0047/0055 多为 `FILE CREATION ONLY`/未注册权威账本/生产未执行**（`BLOCKED_AUTH`）。
- RBAC：`membership.role` 三态枚举 `MERCHANT_OWNER/MERCHANT_STAFF/MERCHANT_FINANCE`（`0001:51`）；`MerchantRoleGuard` + 静态矩阵 `merchant-permissions.ts:10-84`（写 `merchant_permission_audit`，单测 14/14）。平台侧 `PlatformGuard + RequirePlatform('platform:*')`。
- **动态 RBAC 0047 未执行**，故当前生效路径不支持动态 Social 权限命名空间；兼容建议：Social 域内维护"Soc ial 权限 → Core 静态能力"映射，Core 路由只声明已有能力位。

---

## 3. 数据库与文件媒体（领域 D/E）

### 3.1 数据库（节选，完整见 `_research/D_DATABASE_FILES.md`）
- PostgreSQL 16.6-alpine（compose 定义）；单一 `public` schema，无 `CREATE SCHEMA` 先例；`gcos_app` 为 `NOSUPERUSER NOBYPASSRLS` 运行时角色（`0001:11-19`）。
- 事务级 GUC：`BEGIN → set_config(app.tenant_id/app.user_id,true) → fn → COMMIT/ROLLBACK`，池复用不泄漏。
- **最高风险**：权威迁移账本 V2（`postgres_migration_ledger_control_v2.sql:665-712`）仅登记 **0001–0022**（UP 24 / DOWN 24 条），而磁盘 UP 到 **0055**（119 个 sql）；0043/0054/0055 文件头明示 `FILE CREATION ONLY / ISOLATED PG16 VERIFIED / NOT registered / BLOCKED_AUTH / NO production execution`。已由 team-lead 交叉核验属实。
- 绝不可由 Social 重建的表：`tenant/app_user/app_session/membership/merchant_profile`(0001)、`merchant_entity_binding`(0043)、`identity_*`(0028)、`merchant_role/merchant_permission`(0037/0047)、`merchant_subscription*/usage_event`(0044/0053)、`file_object/scan_result`(0003/0005)。

### 3.2 文件与媒体（节选）
- 上传/扫描/元数据基础设施完整：预签名 PUT + ClamAV（`packages/scan-core`）+ 私有桶 + RLS；MIME 白名单 `image/*,pdf,zip,txt,csv,json`，50MiB 上限（`file.dto.ts:14-25`）。
- 下载授权强绑 product：`getDownloadUrl()` 要求 `status` 可用、扫描通过、`EXISTS(product.cover_file_id/digital_file_id)`（`file.service.ts:334-368`）。**fileId 不是下载凭证**。
- 身份文件走 `identity_encrypted_object`（0028，DB 内 AES-256-GCM BYTEA，`identity-db://`），与 MinIO 媒体物理与权限隔离，**不得混用**。
- 缺口全为 `NOT_IMPLEMENTED`：分片上传、`video/*`、ffmpeg 转码、缩略图/resize、商户媒体集合、Social 媒体读取授权。MinIO/ClamAV 源码完整但隔离环境无真实实例（`IMPLEMENTED_NOT_VERIFIED + BLOCKED_EXTERNAL`）。

---

## 4. 队列/API/订阅/前端/部署（领域 F/G/H/I/J 摘要）

- **F 队列**：唯一成型为文件扫描 BullMQ（`files/scan-queue.ts`，确定性 jobId、attempts=3、指数退避）；Outbox PG 函数 `gcos_ops_outbox_claim/mark`(0031) 与 webhook 审计(0054) 有 Migration 证据；投递 sink 为 NOOP；无常驻 Worker（仅 run-once HTTP）；所有 mode env 默认 memory。三态判定：源码齐备、测试文件存在（本次未实跑）、实际运行 UNKNOWN。
- **G API**：前缀 `api/v1`（`config.ts:24`）、`ok/err` 信封、`x-request-id` + `Idempotency-Key` 分离、`AllExceptionsFilter` 错误码、Swagger operationId。**CORS 全 src 0 命中（`NOT_IMPLEMENTED`）**；OpenAPI 生成物 `merchantSubscription*` 命中 0，疑滞后（已核验）。
- **H 订阅/额度**：5→8 态状态机、13 事件、双层续费幂等、用量 eventId 幂等（PG `UNIQUE(tenant_id,event_id)`）；但全程 `INTERNAL_SIMULATION/NOT_PRICED/monetaryEffect=NONE`，费用引擎 OBSERVATION_ONLY。`PLAN_CATALOG`/`BILLING_HISTORY` 全仓 0 命中（已核验）；`limit` 由请求方传入，无原子扣减。
- **I 前端**：Next.js App Router；菜单唯一源 `config/navigation.ts`（`merchantNav/platformNav/siteNav`，字段 `label/href/icon/badge/cap`），`ConsoleShell.tsx` 静态渲染无角色过滤；同源 `/api/v1` + `credentials:include` + `next.config.mjs` rewrite → `API_UPSTREAM`；middleware 靠 httpOnly Cookie 守卫 `/dashboard|/platform`。W3 即"同应用独立业务模块"现成范式。
- **J 部署**：无应用 Dockerfile（0 命中，已核验）、无 k8s/nginx/pm2；仅基础设施 compose；health ready 依赖 `skipped`；无监控指标；备份为源码镜像 `I:/GCOS`（retention=1），不含生产数据、未做全量恢复演练。环境变量漂移：`NEXT_PUBLIC_API_BASE_URL` 源码未读取、`API_UPSTREAM` 默认 3102 与 `.env.example API_PORT=3001` 不一致。

---

## 5. 当前最大的五项集成风险

1. **迁移账本缺口（高）**：权威 V2 账本仅登记 0001–0022，磁盘到 0055；Social 若与 Core 共用库，须先解决 0023–0055 未登记问题（Phase B `BLOCKED_AUTH`）。见 `07` GF-SOC-001。
2. **无服务间认证 / Token 验证 API（高）**：Social 独立进程无法验证 Core 用户；须新增受控验证端点或 M2M（当前 `NOT_IMPLEMENTED`）。
3. **CORS 缺失（中高）**：独立前端包跨域方案不可行（0 命中）；只支持同域嵌入或网关层 CORS。
4. **动态 RBAC 未执行（中）**：0047 未执行，Social 细粒度权限需域内映射；不得把 Social 权限映射到平台角色词表。
5. **订阅无计费/套餐目录（中）**：无法验证"商户是否购买 Social"，无法提交可计价用量；须 PROPOSED 服务端套餐目录，且不得自建冲突支付体系。

---

## 6. team-lead 交叉核验记录（关键断言非单源采信）

| 断言 | 核验命令/方式 | 结果 |
|---|---|---|
| CORS 缺失 | `grep -rn "enableCors|cors(" apps/api/src` | 0 命中，属实 |
| `PLAN_CATALOG`/`BILLING_HISTORY` 不存在 | `grep -rln` 于 api/src、db、packages | 0 文件，属实 |
| OpenAPI 生成物滞后 | `grep -o "merchantSubscription" openapi.json` | 0，属实 |
| 权威账本止于 0022 | 读 `postgres_migration_ledger_control_v2.sql:665-712` | UP 24 条至 0022，属实 |
| 0054/0055 未注册 | 读文件头 | `FILE CREATION ONLY / NOT registered / BLOCKED_AUTH`，属实 |
| `gcos_merchant_id` 仅在未执行 0036 | `grep -rln` + 读头 | 0036 `FILE CREATION ONLY / NOT EXECUTED`，属实 |
| `membership.role` 三态 | `grep` 0001:51 | `MERCHANT_OWNER/STAFF/FINANCE`，属实 |
| 菜单静态注册 | `grep` navigation.ts | `cap` 字段 + 静态数组，属实 |
| 同源传输 + Cookie 守卫 | `grep` api-client/middleware | `credentials:include` + httpOnly Cookie，属实 |
| 应用无容器化 | `find -iname Dockerfile*` | 0 个，属实 |
| "social" 命中辨析 | `grep -rln social` | 命中为 `social_links`/`socialLinks`（W3 区块与站点设置），非 Social 业务实现 |

---

## 7. 结论边界

本报告为只读盘点，**不构成任何实施授权**，不修改 GCOS 业务代码。GCOS Phase36/37 继续执行。Social 项目据本套文件冻结其 Integration Contract，两个项目未来通过标准化接口集成。凡标记 `UNKNOWN`/`BLOCKED_*`/`PROPOSED` 者，Social 工作区不得当作既成事实。
