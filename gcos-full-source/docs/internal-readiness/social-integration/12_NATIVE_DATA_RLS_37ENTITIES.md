# 12 — 原生板块数据 / RLS / 37 实体补充盘点

> 任务：GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001 产品约束修正补充核查（任务书第 7 项重点）
> 性质：**READ_ONLY**。未改源码/Migration/DB/配置；未执行任何 DB 写入或 Migration；未连生产/真实 Provider/资金/中间件；未跑测试；未触碰 phase36-37 目录。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（源码，非 GitHub 副本）。
> 产品约束（本轮修正）：**GCOS Social 是 GCOS 原生业务板块，非独立应用/SaaS；独立仓库仅用于开发隔离。**
> 状态分类：`IMPLEMENTED_AND_VERIFIED` / `IMPLEMENTED_NOT_VERIFIED` / `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH` / `UNKNOWN`；本轮另用 `PROPOSED` 标注架构建议（非既成事实）。

---

## 0) 结论摘要（先读）

1. **37 个 Social 实体：源码中 NOT_IMPLEMENTED。** 全仓权威源码/Migration 中**不存在任何社交业务表或实体类**；`CREATE TABLE ... social`、`class Social*`、`social_post/comment/reaction/follow/friend` 等命中均为 0，唯一 `social` 命中是 W3 网站区块 `SocialLink`/`SocialLinkDto`。设计文档中仅出现 5 个**命名建议**（`social_post`/`social_comment`/`social_reaction`/`social_follow`/`social_friend`，04 文档:42-43 明示"命名建议，非既定"）。**权威源中未找到任何"37 实体"的枚举清单**；"37" 在 social 文档中的出现均与 Phase37 阶段号相关，与实体无关。故：37 实体只存在于设计/PRD（且清单本身不在权威源中），**源码无对应表/Migration**——见 §1 全仓搜索证据。
2. **SOCIAL_WEBHOOK_EVENT：不存在。** 全仓 `SOCIAL_WEBHOOK_EVENT`/`social_webhook_event` 零命中（源码、Migration、docs、契约 YAML 均无）。其 RLS 风险只能以 Core 的两个真实近邻作**风险登记（Gap，不修复）**：`provider_webhook_event`（tenant_id NOT NULL + FORCE RLS）与 `provider_webhook_audit`（允许 tenant_id NULL 的 fail-closed 平台 dual-GUC 例外）、`ops_outbox_entry`（无 tenant_id、无 RLS，仅 SECURITY DEFINER 内部访问）——见 §2。
3. **Core 原生租户隔离底座真实存在**（CHAR(26) ULID + `gcos_tenant_id()` + `withTenant()` + 双 GUC + FORCE RLS + `gcos_app NOBYPASSRLS`），Social 数据表可按统一规范挂载——见 §3（PROPOSED）。
4. **数据归属**：身份文件（`identity_encrypted_object`）与普通媒体（`file_object`）物理与权限双隔离；订阅/额度表存在但未注册权威账本、默认 memory——见 §4。
5. **迁移账本**：V2 registry 实际 INSERT 止于 **0022**（48 行 UP/DOWN），磁盘 UP 止于 **0055**；注意 0044 文件头注释称账本"governs 0001-0026"，与 registry 真实内容（止于 0022）**不一致**，以 registry 实体为准——见 §5。

---

## 1) 37 个 Social 实体的租户隔离核查（任务书第 7 项，最高优先）

### 1.1 全仓搜索证据（计数与零命中）

| 搜索式 | 范围（排除 node_modules/dist/dist_pre） | 命中 | 结论 |
|---|---|---|---|
| `CREATE TABLE ... social` | `infrastructure/**/*.sql`、`apps/**/*.sql` | **0** | 无 social_* 业务表 |
| `class Social*` / `interface Social*` / `@Entity(social` | `apps/api/src`、`packages/*/src` *.ts | 仅 `SocialLink`(`website/site-settings.ts:18`)、`SocialLinkDto`(`website/website.dto.ts:184`) | 均为 W3 网站外链，非社交域实体 |
| `social_post\|social_comment\|social_reaction\|social_follow\|social_friend\|social_media\|social_account` | `apps/api/src`、`infrastructure/db`、`packages/*/src` *.ts/*.sql | **0** | 社交业务表/字段零存在 |
| `SOCIAL_WEBHOOK_EVENT\|social_webhook_event` | 全仓 docs/*.md、契约 *.yaml、src *.ts/*.sql | **0** | 该表不存在 |
| `\b37\b` 与实体/清单共现 | `docs/internal-readiness/social-integration/*.md` | 0（"37" 仅见 Phase37 阶段号，如 01 文档:29、09:14） | 无 37 实体枚举清单 |
| 现有全部表名清单 | `infrastructure/db/0*.sql` 的 `CREATE TABLE` | 约 135 张表，**无一为社交域** | 见 D_DATABASE_FILES.md §1.1 |

### 1.2 逐项隔离状态表（37 行）

**判定口径**：因源码与权威文档中均不存在 37 实体清单，下表**不虚构表名/字段**。
- 第 1–5 行：设计文档能确认的**命名建议**（04 文档:42-43），明确标注其为 PROPOSED 名称。
- 第 6–37 行：权威源中**无任何可确认名称**，标 `UNKNOWN（名称不在权威源）`。
- 所有行的"源实现状态"均为 `NOT_IMPLEMENTED`（因为无对应表/Migration）；`tenant_id`/`FORCE RLS`/`RLS 策略`/`索引` 四列因对象不存在，均为 `N/A（无对象可核）`。

| # | 实体（来源） | 源实现状态 | tenant_id | FORCE RLS | RLS 策略 | 索引 | 备注 |
|---|---|---|---|---|---|---|---|
| 1 | `social_post`（命名建议 04:42） | NOT_IMPLEMENTED | N/A | N/A | N/A | N/A | 设计建议，源码无表 |
| 2 | `social_comment`（命名建议 04:42） | NOT_IMPLEMENTED | N/A | N/A | N/A | N/A | 同上 |
| 3 | `social_reaction`（命名建议 04:42） | NOT_IMPLEMENTED | N/A | N/A | N/A | N/A | 同上 |
| 4 | `social_follow`（命名建议 04:43） | NOT_IMPLEMENTED | N/A | N/A | N/A | N/A | 同上 |
| 5 | `social_friend`（命名建议 04:43） | NOT_IMPLEMENTED | N/A | N/A | N/A | N/A | 同上 |
| 6–37 | 其余 32 个：权威源无可确认名称（UNKNOWN） | NOT_IMPLEMENTED | N/A | N/A | N/A | N/A | "37" 清单不在权威源；须由任务书/PRD 提供，本盘点不得虚构 |

> 若 team-lead 的任务书/PRD 中确有 37 实体具名清单，本表第 6–37 行须在拿到该清单后逐行补齐；在此之前任何"已实现/有 RLS"的判断均无证据。**这不是 32 个具体表名，而是 32 个待定义槽位**。

### 1.3 判定结论

**Social 实体当前 NOT_IMPLEMENTED，37 实体只存在于设计/PRD（且具名清单未出现在权威源），源码无对应表/Migration。** 因此不存在可核实的"每实体 tenant_id / FORCE RLS / RLS 策略 / 索引"真实状态——全部为 N/A。Social 上线时必须自行新建这些表，并按 §3 的统一隔离规范实现。

---

## 2) SOCIAL_WEBHOOK_EVENT 的关联与 RLS 风险（任务书第 7 项）

### 2.1 现状

| 核查项 | 结果 | 证据 |
|---|---|---|
| 表名/实体是否存在 | **NOT_IMPLEMENTED（不存在）** | 全仓 grep `SOCIAL_WEBHOOK_EVENT\|social_webhook_event` = 0（docs、yaml、src *.ts/*.sql 均无） |
| 字段 / tenant_id 关联 | 无对象，UNKNOWN | — |
| RLS / FORCE RLS | 无对象，N/A | — |
| 与 Core webhook 事件关系 | Core 有 `provider_webhook_event`（0036）、`provider_webhook_audit`（0054），均非 Social | `0036:148-169`、`0054:44-65` |

### 2.2 风险登记（Gap，只登记不修复）

以 Core 三个真实近邻作风险基线，Social 未来实现 webhook 事件表时的风险点：

| 近邻表 | tenant_id | RLS | 平台意图例外 / 风险 | 证据 |
|---|---|---|---|---|
| `provider_webhook_event`（业务事件/去重权威） | `CHAR(26) NOT NULL` | ENABLE + **FORCE**；`tenant_id=gcos_tenant_id()` | 无平台例外：未解析租户的 webhook **无法入库**（fail-closed）；append-only 触发器 | `0036:148-169,224-228`、`0036:210-219` |
| `provider_webhook_audit`（每次 intake 审计） | `CHAR(26)` **可 NULL** | ENABLE + **FORCE**；租户分支 `tenant_id IS NOT NULL AND =gcos_tenant_id()` **OR** 平台 dual-GUC 分支 | **平台例外**（签名拒绝/租户未解析时 tenant_id=NULL，仅 dual-GUC 平台可见）；`authoritative=FALSE` CHECK、只存 payload SHA-256、append-only | `0054:44-65,80-113` |
| `ops_outbox_entry`（内部通知 outbox） | **无 tenant_id**（用 `scope`+`principal_id`） | **无 RLS**（ENABLE/FORCE/POLICY 全仓零命中）；仅 `SECURITY DEFINER` 函数 + `GRANT SELECT,INSERT` | 非租户隔离表，靠内部函数与最小权限隔离；`scope∈{BUYER,MERCHANT,PLATFORM}` 承载平台意图 | `0031:21-46`（无 RLS 语句）、`0031` claim/mark DEFINER 函数 |

**SOCIAL_WEBHOOK_EVENT 风险结论（PROPOSED，未实现）**：
- **Gap-A（最高）**：若照搬 `provider_webhook_audit` 的"tenant_id 可 NULL + 平台 dual-GUC 例外"，社交平台级事件（如跨租户公告/系统账号）会落在租户隔离之外；必须复用 0054 的**fail-closed 双 GUC**（`app.platform_ops_scope='1'` **且** `app.platform_actor_id` 非空），不得用单一 GUC 后门（0055 已明确将 0032 单 GUC `app.platform_context` 收敛为双 GUC）。
- **Gap-B**：若照搬 `ops_outbox_entry` 的无 tenant_id + 无 RLS 设计，社交事件表将成为跨租户可读的裸表；社交 webhook 事件**必须**有 tenant_id（NOT NULL，除非有明确平台意图例外）并 ENABLE+FORCE RLS。
- **Gap-C**：append-only 事件表须配 `gcos_phase1_append_only_guard` 触发器 + `gcos_app` 仅 SELECT/INSERT；去重唯一键语义须明确（0036 事件级 `(provider_id,provider_event_id)` 唯一 vs 0054 审计级**故意非唯一**）。
- **Gap-D**：0054/0055 的 dual-GUC 迁移均 **BLOCKED_AUTH**（不在权威 V2 账本、生产未执行），平台例外分支依赖的 GUC 设置代码在 Core 中也仅租户路径有（`database.module.ts:56-105`），平台分支 setter 生产可用性 `UNKNOWN`。

---

## 3) Core 原生复用底座（Social 数据表如何挂到统一租户隔离 — PROPOSED）

| 能力 | 状态分类 | 源码/迁移位置 | 事实 |
|---|---|---|---|
| tenant_id 规范 CHAR(26) ULID | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:54-69`；全量迁移 tenant_id 均 `CHAR(26)` | tenant.id 主键、membership.tenant_id 均 CHAR(26) |
| `gcos_tenant_id()` / `gcos_user_id()` | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:82-90` | `NULLIF(current_setting('app.tenant_id',true),'')::character(26)`，不截断 |
| `withTenant()` 事务 GUC | IMPLEMENTED_AND_VERIFIED | `apps/api/src/db/database.module.ts:56-85` | `BEGIN`→`set_config('app.tenant_id'/'app.user_id',true)`→`fn`→`COMMIT`/`ROLLBACK`，SET LOCAL 事务级不泄漏 |
| `withAuthenticatedTenant()` 强制 principal | IMPLEMENTED_AND_VERIFIED | `database.module.ts:93-105` | 缺/非 ULID principal 即拒绝 |
| 双 GUC fail-closed 平台分支 | IMPLEMENTED_AND_VERIFIED（**BLOCKED_AUTH** 生产执行） | `0055:36-75`、`0054:16-21,90-113` | `platform_ops_scope='1'` **且** `platform_actor_id` 非空；单 GUC 后门已被 0055 收敛 |
| FORCE RLS | IMPLEMENTED_AND_VERIFIED | 15 个迁移，如 `0001:95-100`、`0043:61-81`、`0036:210-228`、`0054:87-88` | 对 owner 也强制；策略 USING/WITH CHECK 同谓词 |
| `gcos_app NOBYPASSRLS` | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:11-19`（`NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`） | 运行时唯一应用角色 |
| `isUlid()` 入参校验 | IMPLEMENTED_AND_VERIFIED | `database.module.ts:61-65,98-102` | set_config 前校验 |

**PROPOSED（Social 原生板块挂载方案，非实施授权）**：
- Social 表在同一 API 进程/同源下新建时，沿用 `gcos_app` 角色与 `withAuthenticatedTenant(pool, req.auth, fn)` 取统一 `gcos_session` 的 `tenantId`（见 11 文档:12/27），无需第二套身份（原生板块约束）。
- 每张 Social 业务表：`tenant_id CHAR(26) NOT NULL REFERENCES tenant(id)`；`ENABLE + FORCE ROW LEVEL SECURITY`；`CREATE POLICY ... USING(tenant_id=gcos_tenant_id()) WITH CHECK(同)`；复合唯一 `(id,tenant_id)` 与 `(tenant_id,…)` 索引；审计字段 `created_at/updated_at`；软删除 `deleted_at`（如需要）。
- 平台级 Social 操作：复用 0054 的双 GUC fail-closed 谓词，**禁止**自建单 GUC 后门；生产可用性待 Core 授权闭合。
- 若采用独立库/schema：跨库无法用 FK 关联 tenant 根，tenant 一致性只能靠约定+同步（机制 `UNKNOWN`，见 D_DATABASE_FILES.md §3-Q7）。

---

## 4) 文件存储 / 订阅 / 额度数据归属（PROPOSED 边界）

| 数据 | 真实状态 | 证据 | Social 边界（PROPOSED） |
|---|---|---|---|
| 身份文件 `identity_encrypted_object` | ENABLE+FORCE RLS；AES-256-GCM 密文存 DB；`object_ref LIKE 'identity-db://%'`；purpose KYB/KYC/RISK_REVIEW；`gcos_app` 仅 SELECT/INSERT/UPDATE；迁移 0028 未注册/BLOCKED_AUTH | `0028_identity_persistence.sql:215-250,381-384,443,450-451` | Core 独占；与媒体物理隔离；Social 引入身份文档须走身份域，不被媒体 step-up 自动覆盖 |
| 普通商品文件 `file_object`/`scan_result` | ENABLE+FORCE RLS；purpose 仅 `product_cover`/`digital_delivery`；下载授权强绑 product 关联；50MiB 上限 | `0003:13-46`、`0005:52-85`、`file.service.ts:334-368` | Core 独占基础设施；Social 可受控复用上传/扫描，下载授权自持或评审后扩展；无视频/转码/缩略图/分片 |
| 订阅 `merchant_subscription`/`merchant_subscription_event` | 表存在（0044，ISOLATED PG16 only）；`tenant_id CHAR(26)`；**未注册 V2 账本**（0044 头明示）；运行默认 memory | `0044_subscription_usage_and_incident.sql:1-18,23-60` | Core 独占；Social 只读订阅状态，不建计费/资金体系 |
| 用量/额度 `usage_event`（0044） | 同上；`(tenant_id,event_id)` 幂等；运行默认 memory | `0044:5-6,1-18`；`postgres-unified.repository.ts:272-285`（D 笔记） | Social 可上报用量（eventId 幂等）；不自建额度账 |
| 订阅生命周期（0053） | FILE CREATION ONLY/NOT EXECUTED；双表 FORCE RLS；未注册账本 | `0053:4,17-24,180-186` | 同上，不可依赖为既成事实 |

> 归属总原则（对齐 04 文档:11-17）：身份/租户/成员/角色、订阅/权益/用量/费用、文件元数据/扫描 = **Core 独占**；社交业务数据（帖子/评论/点赞/关注/排期/审核）= **Social 独占**（Core 当前完全不存在）；`tenant_id` 语义 = Core 定义、Social 沿用 CHAR(26) ULID。

---

## 5) 迁移账本与编号建议

### 5.1 核实事实

| 项 | 结论 | 证据 |
|---|---|---|
| 权威来源 | V2 为唯一权威，legacy 仅历史，禁止双权威 | `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:9-64` |
| V2 registry 实际登记范围 | **0001–0022**（UP 24 条 + DOWN 24 条，共 48 行 INSERT） | `postgres_migration_ledger_control_v2.sql:665-712` |
| 磁盘迁移上限 | UP 止于 **0055**；`infrastructure/db/*.sql` 共 **119** 个文件 | 文件清单（D 笔记 §1.1） |
| 未登记缺口 | 0023–0055（含 0043/0044/0054/0055）不在权威账本；文件头 `NOT registered / BLOCKED_AUTH / NO production execution` | `0054:2-5`、`0055:2-5`、`0043:1-3`、`0044:15-18`、01 文档:72 |
| **注释与实体不一致** | 0044 文件头称账本 "governs 0001-0026"，但 registry 实体 INSERT 止于 0022 | `0044:16-17` vs `postgres_migration_ledger_control_v2.sql:665-712` |
| 编号冲突模式（已存在） | 0013 有 `0013_quote_fee` + `0013_quote_access_write.patch`；0014 有 `0014_cart` + `0014a_cart_guard_fix` | 文件清单；registry:677-680 |

### 5.2 Social 未来 Migration 编号建议（PROPOSED，风险标 UNKNOWN）

- 使用**独立编号空间**（如 `S0001_social_tenant_scoped_core.sql` / `S0001_...down.sql`），与 Core `0001–0055` 数字段**不重叠**，物理上可放 Social 自有仓库/目录；不改写任何冻结 Core 迁移。
- 若最终决定**共用同一数据库/同一账本**：必须先将 Core 0023–0055 缺口在权威 V2 账本中补齐（Phase B 授权，当前 `BLOCKED_AUTH`），否则 Social 编号无权威锚点，冲突风险 **UNKNOWN（高）**。
- 每张 Social 表 Migration 必须自带 `tenant_id CHAR(26)` + `ENABLE/FORCE ROW LEVEL SECURITY` + 策略 + 索引，作为强制模板（§3）。
- UNKNOWN：共用库还是独立库的最终拓扑（源码不强制，任务约束修正为"原生板块"但未定库拓扑）；账本缺口修复时间表。

---

## 6) 证据覆盖与局限

- **已覆盖（真实源码/迁移）**：全仓 social 命中计数；Core 租户隔离底座（0001:11-19,54-119；database.module.ts:56-105）；webhook 近邻表（0036、0054、0031）；订阅/额度/文件表（0044、0053、0028、0003、0005）；账本（权威状态文档 + v2 SQL registry + 磁盘文件清单）。
- **局限**：
  1. 未连接任何数据库/生产，所有表存在性均为**源码定义层**判断，生产库实际表/RLS 状态 `UNKNOWN`。
  2. "37 实体"具名清单不在权威源；无法逐项给出真实字段/RLS — 已按 §1.2 明确标 N/A + UNKNOWN，未虚构。
  3. SOCIAL_WEBHOOK_EVENT 不存在，风险为基于 Core 近邻的 **PROPOSED Gap 登记**，非实证漏洞。
  4. 未实跑任何测试；测试文件存在 ≠ 通过 ≠ 生产就绪。
  5. 未触碰 phase36-37 目录内容。

## 7) UNKNOWN 清单

1. "37 个 Social 实体"的**具名清单**（权威源无）→ 须由任务书/PRD 提供。
2. Social 最终库/schema 拓扑（独立库 / 独立 schema / 共用库）→ 源码不强制，架构未决。
3. SOCIAL_WEBHOOK_EVENT 真实字段、tenant_id 关联、是否有平台意图例外 → 表不存在。
4. 生产库中订阅/额度/webhook/身份文件的实际模式与 RLS 状态 → 未连生产。
5. 平台 dual-GUC 分支 setter 在生产是否可用 → 相关迁移 0054/0055 BLOCKED_AUTH。
6. 账本缺口（0023–0055）修复时间表与 Phase B 授权状态。
7. Social 独立进程场景的服务间会话验证（无 M2M/无 Token 验证端点，见 11/13 文档）→ 与本文库隔离相邻的集成面，NOT_IMPLEMENTED。

---

**一句话结论**：权威源码中 37 个 Social 实体与 SOCIAL_WEBHOOK_EVENT 均不存在（全仓零命中、仅 5 个命名建议），故无真实 tenant_id/RLS 可核；Core 原生租户隔离底座（CHAR(26) ULID + gcos_tenant_id() + withTenant() 双 GUC + FORCE RLS + gcos_app NOBYPASSRLS）真实可复用，Social 表应按同款谓词自建并采用独立迁移编号空间，webhook 平台例外须用 0054 的 fail-closed 双 GUC 而非裸表或单 GUC 后门。
