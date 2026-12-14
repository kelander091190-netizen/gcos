# GCOS Core ↔ Social 数据所有权边界

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：只读盘点产出，所有权**建议与约束**，非实施授权。
- 权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`。

---

## 1. 所有权总原则

| 域 | 所有者 | 原则 |
|---|---|---|
| 身份/租户/成员/角色 | **Core 独占** | Social 只读引用 `tenant_id`/用户身份，绝不重建 |
| 订阅/权益/用量/费用 | **Core 独占** | Social 只读订阅、上报用量；不建计费/资金体系 |
| 文件元数据/扫描 | **Core 独占基础设施** | Social 可受控使用上传/扫描/元数据；下载授权 Social 自持或评审后扩展 |
| 社交业务数据（帖子/评论/点赞/关注/排期/审核） | **Social 独占** | Core 中当前完全不存在；Social 在独立边界内新建 |
| tenant_id 语义 | **Core 定义规范** | 全链路 `CHAR(26)` ULID；Social 沿用 |

---

## 2. Social 绝不可重建的表（Core 权威根）

以下表在权威源码中真实存在，承载 GUC/RLS 约定、FK 根与不可变设计；Social 重复创建将破坏租户隔离与审计链。来源：D 笔记 §3-Q4，迁移编号经核验。

| 类别 | 表 | Migration | 根因 |
|---|---|---|---|
| 租户/身份根 | `tenant`、`app_user`、`app_session`、`membership`、`merchant_profile` | 0001 | RLS GUC 约定根；`gcos_tenant_id()` 依赖 |
| 商户实体绑定 | `merchant_entity_binding` | 0043（未执行/BLOCKED_AUTH） | 主体绑定权威 |
| 身份体系 | `identity_*`、`identity_encrypted_object` | 0028（未执行/BLOCKED_AUTH） | AES-256-GCM 密文，与媒体物理隔离 |
| 商户 RBAC | `merchant_role`、`merchant_permission`、`merchant_role_permission` | 0037/0047（0047 未执行） | 角色/能力权威；动态命名空间未生效 |
| 订阅/额度 | `merchant_subscription*`、订阅事件、`usage_event` | 0044/0053（未注册权威账本） | INTERNAL_SIMULATION 权威 |
| 费用 | `fee_snapshot` | 0052（未注册权威账本） | OBSERVATION_ONLY 权威 |
| 文件元数据/扫描 | `file_object`、`scan_result` | 0003/0005 | 扫描不可变 + 租户 RLS |
| Provider 绑定/审计 | provider binding、`provider_webhook_audit` | 0036（未执行）/0054（未注册） | 事件去重与 append-only 审计 |

> 注：标注"未执行/未注册/BLOCKED_AUTH"的迁移其表在隔离 PG16 验证，但不在权威 V2 账本、生产未执行。Social 同样不得自建替代表——应等待 Core 授权闭合，而非另起炉灶。

---

## 3. Social 应自持的业务表（当前 Core 中不存在）

- 社交内容：`social_post`、`social_comment`、`social_reaction` 等（命名建议，非既定）。
- 关系：`social_follow`、`social_friend` 等。
- 排期/审核：`social_schedule`、`social_moderation_case` 等。
- 媒体关联：`social_media_ref`（指向 Core 文件对象或 Social 自管对象，见 §5）。

证据：`grep -rln "social" apps/api/src apps/web/src` 命中仅为 `social_links`（W3 网站区块 `block-registry.ts:335`）与站点 `socialLinks`（`site-settings`），**无任何社交域业务表/路由/端点/capability**。team-lead 已核验（见 01 §6）。

Social 自持表必须使用 `CHAR(26)` ULID `tenant_id`，并采用与 Core 同款 RLS 谓词（`tenant_id = gcos_tenant_id()`）与事务 GUC。

---

## 4. tenant_id 一致性方案

1. **类型一致**：Core 全链路 `tenant_id CHAR(26)`（`0001:54-69`）；`gcos_tenant_id()` 用 `::character(26)` 不截断（`0001:82-90`）；服务端 `set_config` 前 `isUlid()` 校验（`database.module.ts:61-65`）。Social 必须使用同类型。
2. **上下文一致**：Social DB 操作沿用 `BEGIN → set_config('app.tenant_id','app.user_id',true) → fn → COMMIT/ROLLBACK`（`database.module.ts:56-105`）。
3. **RLS 一致**：`USING/WITH CHECK tenant_id = gcos_tenant_id()`；空 GUC 返回 0 行（fail-closed）。
4. **分库一致性缺口**：`UNKNOWN`。跨不同数据库无法用 FK 关联 tenant 根；若分库，tenant 存在性与生命周期须靠事件同步或共享目录，机制当前不存在，必须显式设计。这是分库方案的最大未决项。

---

## 5. 文件与媒体所有权边界

- Core 基础设施（上传/预签名 PUT/ClamAV 扫描/元数据/RLS）可作为**受控依赖**复用。
- 下载授权：Core `getDownloadUrl()` 要求 `EXISTS(product.cover_file_id/digital_file_id)` 且扫描通过（`file.service.ts:334-368`），purpose 仅两类。**Social 媒体无 product 归属 → 不可直接复用下载授权**。两条路径（需评审，本文不擅定）：
  - 路径 A：Social 自持媒体存储与授权，不经过 Core 文件服务（简单，但失去统一扫描）。
  - 路径 B：经评审后扩展 Core purpose 枚举与授权链（侵入 Core，须单独授权）。
- 身份文件 vs 媒体：身份文件走 `identity_encrypted_object`（0028，DB 内密文，`identity-db://`），与 `file_object`/MinIO 媒体**物理与权限双隔离，绝不混用**。Step-up 绑定 `identity_document_access` 实际挂在媒体下载（`file.controller.ts:50-59`），名字含"identity document"但不覆盖身份文件——Social 引入身份文档不会被其自动保护（见 05）。

---

## 6. Migration 冲突避免（强制约束）

1. 权威账本 V2（`postgres_migration_ledger_control_v2.sql:665-712`）仅登记 **0001–0022**（UP 24/DOWN 24），磁盘实际到 **0055**（119 sql）；0023–0055（含 0043/0054/0055）文件头明示 `NOT registered / BLOCKED_AUTH`（已核验）。
2. Social 必须使用**独立编号空间**（建议 `S0001…`）与自有账本；绝不占用 Core 0001–0055，绝不改写冻结迁移。
3. 若最终选择共用库，前置条件：Core 0023–0055 账本缺口闭合（Phase B 当前 `BLOCKED_AUTH`）。此条件未满足前，共用库方案不可冻结。
4. Social 账本应记录每个迁移的 SHA-256 与执行状态，遵循 Core V2 的"单一权威账本、禁止双权威"原则（`MIGRATION_LEDGER_AUTHORITY_STATUS.md:9-64`）。

---

## 7. 数据所有权决策矩阵（供兼容性决策引用）

| 决策点 | 推荐 | 依据 | 风险 |
|---|---|---|---|
| 库拓扑 | Social 独立库或独立编号空间；暂不共用 | 源码不强制共用；共用有账本缺口前置 | 分库 tenant 一致性需额外设计（UNKNOWN） |
| 身份表 | 复用 Core， Social 0 表 | tenant/app_user/membership 为权威根 | 无 |
| 社交表 | Social 独占新建 | Core 无社交域实现 | 需自建 RLS/tenant 约定 |
| 文件 | 上传扫描复用、授权自持 | 下载授权强绑 product | 需评审；视频/缩略图缺失 |
| 计费 | 只读复用 Core 订阅/用量 | 无服务端目录/计费 | "是否购买 Social"无法权威判定（PROPOSED） |
