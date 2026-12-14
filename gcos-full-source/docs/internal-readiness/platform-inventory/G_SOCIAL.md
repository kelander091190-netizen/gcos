# G_SOCIAL — GCOS Social 原生板块现状与集成合同盘点

> 任务：`GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001` · G_SOCIAL
> 性质：**只读盘点**。未修改任何源码/Migration/DB/配置；未连真实平台/Provider；未执行 SOC-1 未授权实施。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（Core）+ 私有仓库本地镜像 `E:\AI智能\2026-12-14-02-08-27`（GCOS-Social-OS）。
> 指定基线 HEAD：`1d5b58cda4935b05a58b68177f8ff899f2429ff7`（核验结果见 §1.1，**无法对应到任何本地/远端 ref → 基线不可验证**）。
> 定位：GCOS Social 是 GCOS **原生业务模块**；独立工作区仅用于开发隔离，不代表独立 SaaS/门户/身份体系，不得建第二套登录/租户/商户后台。
> 状态词：`DOC_ONLY`（仅文档/契约）· `NOT_IMPLEMENTED` · `PARTIAL` · `UNKNOWN` · `PROPOSED`（建议，非现状）· `BLOCKED_AUTH`·`BLOCKED_EXTERNAL`。

---

## 0. 一句话结论

**GCOS Social 当前是纯文档/契约阶段（SOC-0.1 架构冻结 + SOC-0.2 独立审计完成），私有仓库内没有任何业务源码、页面、API 实现或产品功能测试；所有 12 项 Social 功能均为 `DOC_ONLY/NOT_IMPLEMENTED`，与 Core 的 14 项集成契约全部 `AWAITING_CORE_BASELINE`（草案未冻结），SOC-1 `NOT_AUTHORIZED`。** 本盘点同时核实：Core 侧权威事实（会话/租户/RBAC）真实存在（见我此前 A/B/C 报告），而 Social 仓库自评 Core 证据 `VERIFIED=0`——二者差异是"Core 原件未归档进 Social 工作区"造成的证据可得性问题，不是 Core 无能力。

---

## 1. 私有仓库与最新本地源码核查

### 1.1 仓库 / commit 核验

| 项 | 发现 | 证据 |
|---|---|---|
| 私有仓库 | `kelander091190-netizen/GCOS-Social-OS`，本地镜像 `E:/AI智能/2026-12-14-02-08-27`；origin 可达（只读 `git ls-remote` 成功） | `.git/config` remote；`git ls-remote origin HEAD`=`b9e01714...` |
| 本地 HEAD | `6d3e2f584a05d0ca4b98254b36bd5c8d3b337a38`，唯一 commit `feat(soc-0.1): deliver Social OS architecture freeze package`，分支 `soc-0.1/architecture-freeze` | `git log --oneline` |
| 远端分支 | `main=f99ee66c…`；`soc-0.1/architecture-freeze=b9e01714…`；`soc-0.2/independent-audit=8fb930ea…`；`soc-0.2/final-evidence-reconciliation=8b5a0e8f…`；`workbuddy-access-test=dbb82295…` | `git ls-remote --heads` |
| 指定基线 HEAD `1d5b58cd…` | **UNKNOWN/不匹配**：本地 `git cat-file` 无此对象；远端 refs 无此 hash；嵌套 Core 镜像 HEAD=`982c2b36…` 亦无。无法确认其对应版本 | 本次只读核验 |
| PR 状态（仓库自述） | PR #1（SOC-0.1，open/未合并）、PR #2（SOC-0.2，open，base=main）；main 仅 README 初始提交 | `README.md` §4、`SOC02_FINAL_ACCEPTANCE_REPORT.md` §4 |

> 局限：本地镜像落后于远端分支 HEAD（本地 soc-0.1 HEAD 与远端同名分支 HEAD 不同）；本次未 fetch/clone 远端内容（只读约束），远端各分支的实际文件差异标 `UNKNOWN`。

### 1.2 实际代码 / 页面 / API / 测试 / 提交

| 项 | 状态 | 证据 |
|---|---|---|
| 业务源码（ts/tsx/js/sql 业务实现） | **NOT_IMPLEMENTED** | 全仓 91 个文件，**无任何业务源文件**；仅 2 个 Python 验证脚本（`evidence/test-results/final-remediation/openapi_*_script.py`，仅用于校验 YAML） |
| 页面（UI） | **NOT_IMPLEMENTED** | `phases/SOC-1`…`SOC-6` 全部仅 `.gitkeep`（空目录） |
| API 实现 | **NOT_IMPLEMENTED** | 仅有 OpenAPI/YAML 契约：`06_OPENAPI.yaml`（41 路径/49 操作/29 写操作）、`GCOS_SOCIAL_API_CONTRACT.yaml`（14 路径）；无 controller/service/handler |
| 测试 | **DOC_ONLY（契约层，非产品功能）** | T1–T10 10/10 PASS，但内容为 OpenAPI 语法、`$ref` 完整性、文档追溯、正则扫描、git 范围——`SOC-0.1_FINAL_TEST_RESULTS.md` 明确"契约层文档/证据测试（非业务代码测试）" |
| 提交情况 | 文档提交已完成，业务提交为 0 | 单一 SOC-0.1 commit；PR #1/#2 open 未合并 |

---

## 2. SOC-0.1 现状：文档成果 vs 真实代码

| 分类 | 内容 | 状态 |
|---|---|---|
| **文档/架构成果（已落盘）** | 20 份架构文档（`02` 十二域规格、`03` 系统架构、`04` 数据所有权、`05` ERD(37 实体)、`06` OpenAPI(41 路径)、`07` 事件契约(~30 类)、`08` 平台能力矩阵、`09` 安全与身份、`10` 全球化、`11` AI、`12` 媒体、`13` 增长反馈、`14` Growth/Commerce/Ads、`15` 测试策略、`16` Gap Register(27 项)、`17` SOC-1 任务书、`18` ADR(29 条)、`19` RTM、`20` SHA256) + 交付/审计/安全/验收报告 | `DOC_ONLY`（文档确实存在且可校验） |
| **契约层测试成果** | T1–T10 PASS（OpenAPI 3.0.3 双验证器、389 `$ref` 0 未解析、12/49 追溯、git 范围、凭证扫描…） | `DOC_ONLY`——不是产品功能运行证据 |
| **SOC-0.2 独立审计** | 10 份审计报告；门禁：Core 集成 `NOT_READY`、平台 API `NOT_READY`(PRIMARY=0)、SOC-1 `NOT_AUTHORIZED` | `DOC_ONLY` |
| **真实代码/页面/API/生产测试** | 无 | `NOT_IMPLEMENTED` |

**严格区分**：`SOC0/SOC0.1/SOC0.2 文档交付 COMPLETE` ≠ 产品功能完成；`T1–T10 PASS` = 契约/文档一致性 PASS，不等于任何 Social 业务能力可运行。仓库 README 与 SOC-0.2 报告均自述 `SOC-1 NOT_AUTHORIZED`，"文档交付 COMPLETE ≠ SOC-1 授权"。

---

## 3. Social 功能盘点（逐项）

> 全部功能的真实代码状态为 `NOT_IMPLEMENTED`（无业务源码）；下表"设计/契约"列指 SOC-0.1 文档是否已定义该域，"状态"为**实现状态**。证据路径均相对私有仓库根目录 `E:/AI智能/2026-12-14-02-08-27`。

| # | 功能项 | 设计/契约证据 | 实现状态 | 当前限制 |
|---|---|---|---|---|
| 1 | 社交账号管理 | `02_PRODUCT_DOMAIN_SPECIFICATION.md:92` SOC-02 Social Connections；`06_OPENAPI.yaml:/accounts` | `NOT_IMPLEMENTED` | 平台 OAuth Runtime 全 `LIMITED/UNKNOWN`（未注册应用），`08_PLATFORM_CAPABILITY_MATRIX.md` |
| 2 | 授权 / Token 生命周期 | `02:92` SOC-02 + `09_SECURITY_AND_IDENTITY.md`（凭证/Webhook 安全） | `NOT_IMPLEMENTED` | Token 存储/加密/刷新仅设计；平台官方原文 PRIMARY=0；SOC2-GAP-030 |
| 3 | 内容管理 | `02:140` SOC-03 Content Studio；`06_OPENAPI.yaml:/contents` | `NOT_IMPLEMENTED` | 状态机/幂等仅契约（T1 验证的是 YAML，非运行） |
| 4 | 内容发布协同 | `02:186` SOC-04 AI Production、`02` SOC-06 Publishing Center；`06_OPENAPI.yaml:/publish-jobs` | `NOT_IMPLEMENTED` | 真实发布属 C 类闸门（等待外部审核），禁止 Mock 冒充；ADR-SOC-009 幂等设计 |
| 5 | 评论管理 | `02:328` SOC-07 Engagement Center；`06_OPENAPI.yaml:/comments` | `NOT_IMPLEMENTED` | 评论读取/回复平台 API 仅 SEARCH_RESULT_ONLY |
| 6 | 私讯管理 | `02:328` SOC-07；`06_OPENAPI.yaml:/conversations` | `NOT_IMPLEMENTED` | 多平台私信 API `UNAVAILABLE`（YouTube 未见公开 API），禁止非官方方式 |
| 7 | 互动管理 | `02:328` SOC-07（评论/私信/互动统一域） | `NOT_IMPLEMENTED` | 同上 |
| 8 | 表现分析 | `02:375` SOC-08 Analytics & Attribution；`06_OPENAPI.yaml:/analytics` | `NOT_IMPLEMENTED` | 分析 API 文档层存在、Runtime 无 SUPPORTED；财务指标需 YPP |
| 9 | 线索管理 | `02:516` SOC-10 CRM & Opportunities；`06_OPENAPI.yaml:/leads` | `NOT_IMPLEMENTED` | CRM 设计域，无代码 |
| 10 | 转化分析 | `02:375` SOC-08（归因）+ `13_CREATOR_FEEDBACK_AND_GROWTH_INTELLIGENCE.md`、`14_GROWTH_COMMERCE_AND_ADS.md` | `NOT_IMPLEMENTED` | 归因模型仅文档 |
| 11 | 通知任务 | `06_OPENAPI.yaml`（事件）；`17_SOC1_IMPLEMENTATION_TASKBOOK.md` M6（Outbox+BullMQ+Worker 骨架） | `NOT_IMPLEMENTED` | Outbox/Worker 是 SOC-1 M6 计划项，当前空目录 |
| 12 | 权限审计 | `17` M7（审计+用量）、M5（权限中间件）；`04`、`09`；`SOC02_GAP_CLOSURE_REGISTER.md` GAP-002 | `NOT_IMPLEMENTED` | `social.*` 权限命名空间为设计；动态 RBAC 待 Core（GAP-004） |

**补充功能域**（SOC-0.1 十二域全表，均 DOC_ONLY）：SOC-01 Workspace&Creator、SOC-05 Media Infrastructure、SOC-09 Creator Growth Page、SOC-11 Global Ads、SOC-12 Growth Intelligence。对应 ADR：Growth Page 复用 Core W1/W3（ADR-SOC-012）、Commerce/Payment 不重复建设（ADR-SOC-013/014）。

---

## 4. 与 Core 的集成合同核对表

> 两列核对：①Social 仓库侧合同现状（草案/未冻结）；②Core 权威源码真实状态（我此前 A/B/C 盘点，带源码路径）。"是否复用 Core"结论基于 Core 源码事实 + 原生板块约束（PROPOSED 建议）。

| 契约项 | Social 侧现状（私有仓库） | Core 真实状态（权威源码） | 复用判定 / 建议 |
|---|---|---|---|
| User 身份 | `C-01 AWAITING_CORE_BASELINE`；Social 无验证能力、用 `MockIdentityAdapter`（`GCOS_SOCIAL_INTEGRATION_CONTRACT.md` C-01） | `app_user`（`0001_auth_tenant.sql:24-30`）；`SessionGuard`→`req.auth.userId`（`session.guard.ts:17-22,102-115`）；`GET /auth/me` | **应复用 Core**；原生板块同源直接读 `gcos_session`（EXISTS_VERIFIED 同域）。跨进程需 `PROPOSED /internal/auth/verify`（GAP-002 CRITICAL） |
| Session | `C-01` 草案，`gcos_session` 仅输入参考，禁止解码/假定 JWT | httpOnly `gcos_session`（`session.guard.ts:15`），不透明令牌 SHA-256 hash（`crypto.ts:38-46`），TTL 7d（`auth.service.ts:16`） | **应复用**；Social 不得自建第二套会话（原生板块约束） |
| MerchantEntity | `C-02 AWAITING_CORE_BASELINE`；`owner_merchant_id` 须来自可信上下文 | 权威 `tenant`（`0001:54-61`）+ `merchant_profile`（`:71-77`）；KYB 法人 `identity_entity`（`0028_identity_persistence.sql:53-68`）；**无独立权威 merchant_id**（仅未执行 0036 有调用方传入 `gcos_merchant_id`） | **应复用 tenant_id**；merchant_id 权威 `UNKNOWN`，不得 ==tenant_id。注意 Social 设计里的 `workspace_id`≠`core_tenant_id`（`02:42` SOC-01） |
| Tenant | `C-03 AWAITING_CORE_BASELINE`；强制"不信任客户端 tenant_id" | `tenant_id CHAR(26)` ULID；`withTenant`/`withAuthenticatedTenant`（`db/database.module.ts:56-105`）SET LOCAL `app.tenant_id`/`app.user_id`；`gcos_tenant_id()`（`0001:82-90`） | **应复用**；Social 表需带 core_tenant_id 并在事务内 SET LOCAL（PROPOSED 对齐 `withTenant` 模式） |
| RBAC | `C-04 AWAITING_CORE_BASELINE`；只消费判定结果；`social.*` 命名空间设计（`02:17`）；GAP-004 | 静态 `membership.role`(3 值 `0001:50-52`)+代码矩阵（`merchant-permissions.ts:10-84`）+`MerchantRoleGuard`（`merchant-role.guard.ts:23-172`）；动态 RBAC 0047 `FILE CREATION ONLY 未执行` | **应复用静态能力位**；动态 `social:*` `NOT_IMPLEMENTED`；Social 细粒度=Social权限→Core能力映射（PROPOSED，见我 11 号报告） |
| API 认证 | `C-05 AWAITING_CORE_BASELINE`；禁 Token 入 URL；`/api/v1/social/*` 草案 | SessionGuard（Cookie）为商户认证；无 M2M/无 Token 验证端点（全仓 0 命中）；买家/平台独立凭证路径 | **同源复用 Cookie**；跨进程 M2M `PROPOSED`（GAP-002）；当前 `NOT_IMPLEMENTED` |
| 文件服务 | `C-07 AWAITING_CORE_BASELINE`；禁绕过权限生成公开 URL | `file_object`（`0003`）+MinIO 私有桶+预签名下载（`files/file.service.ts`）；强绑 product 关联；身份文件另走 `identity_encrypted_object`（`0028:215-250`） | **应复用但有限制**：Core 下载强绑商品关系，不适配 Social 媒体（SOC2 B-6）；媒体授权模型待设计（GAP-006）；Social 身份文档≠媒体 |
| 事件 | `C-08 AWAITING_CORE_BASELINE`；草案事件信封+Outbox 优先复用 | Core 有 Outbox/BullMQ 模式（`ops/outbox`、`files/scan-queue`）；无确认的统一事件总线给 Social | **建议复用 Outbox 模式**（PROPOSED）；Core 复用能力 `NOT_VERIFIED`（SOC2 B-7）；Social 自建 Outbox 属 M6 计划 |
| 通知 | 未单列（并入事件/M7）；通知任务空 | Core ops 通知 `ops/ops.notification.ts`；无 Social 专用通道 | `UNKNOWN`/待契约（PROPOSED 复用 Core 通知或 Social 自建，需负责人定） |
| 订阅/额度 | `C-09/C-10 AWAITING_CORE_BASELINE`；Social 仅计量不建余额；额度归属 TBD | Core 有订阅/用量表（`0044_subscription_usage_and_incident.sql`），无确认的商业套餐目录 | **应复用 Core 订阅权威**；套餐目录缺失 GAP-005；额度双重记账风险需契约明确 |
| 审计 | `C-13` 方向已定、责任方 AWAITING；M7 审计设计 | `merchant_permission_audit`（`0037`）、`auth_security_event`（`0030`，未执行）、`ops.audit.ts` | **建议复用 Core 审计规范**（PROPOSED）；Social 自有 `social_audit_log` 属 M7 计划；表生产存在性 UNKNOWN |
| 错误码 | `C-05` 待确认 `error_code_catalog`；`SOCIAL_*` 前缀设计（M2） | Core `common/api-error.ts`（`apiError`/错误码目录）、统一 envelope `ok()` | **PROPOSED** 复用统一 envelope + 独立 `SOCIAL_*` 码段，避免与 Core 码冲突；需契约冻结 |
| 监控 | `C-12` 待确认 observability；M7 结构化日志/指标/追踪设计 | Core health/request-id/security-headers 等（`apps/api/src/health`、`common/request-id.middleware.ts`） | **PROPOSED** 对齐 Core 健康/日志约定；无 Social 专用监控现状（`NOT_IMPLEMENTED`） |

**核对结论**：14 项中，**无任何一项在 Social 侧有真实代码实现**；Core 侧 11 项有真实权威源码支撑（会话/租户/RBAC/API认证/文件/事件模式/订阅/审计/错误/监控/user/merchant），2 项部分（额度归属、通知），但 Social 仓库因 `VERIFIED=0` 全部按 `AWAITING_CORE_BASELINE` 处理。**这是证据归档问题**：应把 Core 源码基线原件归档进 Social 工作区以解除 `VERIFIED=0` 硬门槛（SOC-0.2 立即动作 #4）。

---

## 5. Social vs Traffic 职责划分现状

| 维度 | 现状核实 | 边界建议（PROPOSED） |
|---|---|---|
| 是否存在独立 Traffic 模块 | **UNKNOWN / NOT_IMPLEMENTED**：Core `apps/api/src` 28 个模块中无 traffic/social 模块；Social 仓库 91 文件中无 Traffic 实现或职责文档（grep `Traffic` 仅命中 `分发流量/流量来源` 等用量词） | 需产品负责人明确 "Traffic" 是否指独立引流/获客板块，还是 Social 内 SOC-13/14 增长域的一部分——**UNKNOWN，不得假定** |
| 账号授权 | Social 设计 SOC-02（自有社交账号 OAuth/Token） | 若 Traffic 也做账号授权 → **重复**；建议账号授权唯一归 Social（社交平台账号域），Traffic 仅消费授权结果（需契约） |
| 发布适配器 | Social 设计 SOC-04/06（AI Production + Publishing Center）；`08` 四平台能力矩阵 | 若 Traffic 也做多平台发布 → **重复**；建议发布适配器唯一归 Social，Traffic 不重复建 adapter |
| 媒体资产 | Social 设计 SOC-05 Media Infrastructure；Core `file_object`/MinIO 已存在 | 建议媒体存储复用 Core 文件服务（受 product 强绑限制，需适配层）；Traffic 不自建媒体桶 |
| 事件接口 | Social 设计事件信封 + Outbox（M6） | 建议统一事件 schema（`social.*` 命名空间）+ 复用 Core Outbox 模式；Traffic 事件独立前缀避免冲突 |

> 由于"Traffic"在两份权威源中均无明确定义/实现，本节边界均为 `PROPOSED`，**前提是负责人确认 Traffic 的范围**；在此之前不得据本建议创建任何跨模块实现。

---

## 6. 结论

### 6.1 SOC-1 待授权清单（逐项说明为何需授权）

| # | 待授权项 | 为何需授权 |
|---|---|---|
| 1 | SOC-1 整体启动（M1–M10 工程代码） | 仓库 README 与 SOC-0.2 明确 `SOC-1 NOT_AUTHORIZED`；授权前不得创建业务工程代码/Migration。须产品负责人单独签署，SOC-0.2 完成≠授权 |
| 2 | A 类 Mock-only 基础设施（M1/M2/M3/M5/M6/M7/M8/M9） | 虽可在授权后先行，但仍属 SOC-1 范畴；含 DDL(Migration)、`social.*` 权限、Outbox/Worker——须授权方可建 |
| 3 | B 类真实 Core 集成（Session 验证/Merchant/Tenant 映射/动态 RBAC/订阅计费） | Core 基线 `VERIFIED=0`、契约未冻结、M2M/验证 API 缺失（GAP-002 CRITICAL）；**硬门槛未达，禁止实现** |
| 4 | C 类真实平台能力（真实账号授权/发布/评论/私信/广告/真实 Provider） | 平台官方 PRIMARY=0、应用未注册审核、Runtime 无 SUPPORTED；属 `BLOCKED_EXTERNAL`，不得以 Mock 冒充 |
| 5 | 归档 Core 基线原件 + 冻结集成契约（解除 VERIFIED=0） | 需 Core 技术负责人提供原件并三方签署（当前签署 PENDING）；需授权访问 Core 私有资源 |
| 6 | 决议 9 项设计未决（GAP-019~027） | SOC-0.2 明确未自行假定，须负责人确定（含 workspace/tenant 策略、额度权威归属、媒体授权模型等） |
| 7 | 处理安全动作：撤销已泄露 PAT、决定仓库可见性 | SOC2-GAP-031/032（HIGH）；涉及真实凭证与仓库配置变更，须授权 |
| 8 | 关闭 SOC2-GAP-028（16 张子表 RLS 隔离） | HIGH，SOC-1 授权后首要工程项；涉及 Migration/RLS 策略 |
| 9 | 定义 Traffic 与 Social 职责边界 | 两份权威源均无 Traffic 定义（UNKNOWN）；未授权不得假定并建跨模块实现 |

### 6.2 可先行设计的接口合同 / 兼容方案（PROPOSED，不改现有代码）

- **身份/会话**：原生板块同源直接复用 `gcos_session` + `SessionGuard` 形 `req.auth`；跨进程预留 `POST /internal/auth/verify`（服务间身份 + audience 校验），对齐 Core 错误码 envelope。
- **租户**：Social 表统一存 `core_tenant_id`（引用 Core tenant，不建 FK 到 Core 表），事务内 SET LOCAL `app.tenant_id`（对齐 `withTenant`），`workspace_id` 与 `core_tenant_id` 严格区分。
- **RBAC**：`social.*` 权限为 Social 域内细粒度；Core 侧只映射现有静态能力位（READ/CREATE/UPDATE/PUBLISH/MEMBER_MANAGE…），不写 `membership.role`；未来 0047 启用后再按 `merchant_permission.permission_key` 扩展。
- **事件/错误/监控**：事件信封含 `event_id/tenant_id/schema_version/correlation_id`；错误用统一 envelope + `SOCIAL_*` 码段；监控对齐 Core health/request-id 约定。

### 6.3 完全缺失项（NOT_IMPLEMENTED）

1. Social 所有业务源码/页面/API handler/Worker（12 功能域全部）。
2. Social 真实产品功能测试（现有 T1–T10 仅契约层）。
3. 第二套身份体系 —— **缺失且应继续保持缺失**（原生板块禁止自建登录/注册/商户后台）。
4. M2M / Token 验证端点（Core 与 Social 均无；GAP-002）。
5. 动态 `social:*` 权限的 Core 侧实现（0047 未执行）。
6. Traffic 模块及其与 Social 的职责定义（UNKNOWN）。

---

## 7. 证据覆盖与 UNKNOWN 清单

**证据覆盖**：私有仓库本地镜像全树（91 文件：README、docs 00–06/architecture social-os v1 01–20+SOC 报告、docs soc-0.2、evidence、phases）；`git ls-remote`（只读）；Core 权威源码（我此前 A/B/C 报告 `A_IDENTITY_TENANT_RBAC.md`、`11_NATIVE_AUTH_TENANT_RBAC_REUSE.md` 所列路径）。

**UNKNOWN 清单**：
1. 指定基线 HEAD `1d5b58cd…` 对应版本（本地/远端均无此对象）。
2. 远端各分支（main/soc-0.2/*）相对本地镜像的实际文件差异（本次未 fetch）。
3. "Traffic" 的产品定义与是否独立板块（两源均无实现/文档）。
4. 通知通道归属（复用 Core vs Social 自建）。
5. PR #1/#2 当前 open/merge 实时状态（仓库文档自述为 open，本次未用 GitHub connector 复核）。
6. Core 基线原件是否后来已归档进 Social 工作区（本地镜像 `evidence/core-baseline/` 仍仅 `.gitkeep`）。
7. 平台官方 API 原文（PRIMARY=0，WebFetch 直连不可用，仅 SEARCH_RESULT_ONLY）。
8. Social 各表生产 RLS 策略是否已落地（SOC2-GAP-028 未关闭）。
