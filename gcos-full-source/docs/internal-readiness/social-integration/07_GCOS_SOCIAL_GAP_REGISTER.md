# GCOS Social 集成 Gap 总账

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：只读盘点产出。列出**阻碍 Social 与 Core 集成**的全部问题，含状态、证据、影响与解决路径。
- 状态词：`BLOCKED_AUTH`（缺授权）/ `BLOCKED_EXTERNAL`（依赖外部）/ `NOT_IMPLEMENTED`（未实现）/ `PARTIAL` / `UNKNOWN` / `PROPOSED`（建议未实现）。
- 权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`。

---

## 1. 高风险 Gap（集成硬阻断）

| ID | 领域 | Gap | 状态 | 源码/证据 | 影响 | 解决路径 |
|---|---|---|---|---|---|---|
| GF-SOC-001 | D | 权威迁移账本 V2 仅登记 0001–0022，磁盘到 0055；0023–0055 未登记 | BLOCKED_AUTH | `postgres_migration_ledger_control_v2.sql:665-712`、`MIGRATION_LEDGER_AUTHORITY_STATUS.md:24`；0043/0054/0055 头 `NOT registered/BLOCKED_AUTH`（已核验） | 共用库前提不成立；跨项目 Migration 冲突风险最高 | 独立编号空间 `S0001…`；共用库前须 Core Phase B 授权闭合账本 |
| GF-SOC-002 | A | 无服务间认证（M2M）、无正式 Token 验证 API | NOT_IMPLEMENTED | 全仓 grep introspect/client_credentials/M2M = 0；校验内联 `SessionGuard` | Social 独立进程无法验证 Core 用户 | `PROPOSED POST /internal/auth/verify` 或 M2M，须安全评审 |
| GF-SOC-003 | G | CORS 全 src 0 命中 | NOT_IMPLEMENTED | `grep enableCors|cors(` apps/api/src = 0（已核验） | 独立前端包跨域方案不可行 | 同域嵌入（推荐）或网关层 CORS + 跨站 Cookie（PROPOSED） |
| GF-SOC-004 | C | 动态 RBAC 0047 未执行，不支持 Social 权限命名空间 | BLOCKED_AUTH / NOT_IMPLEMENTED | `0047_phase31_merchant_rbac.sql` 存在但未执行；生效为静态矩阵 | Social 细粒度权限无法由 Core 动态裁决 | 域内权限映射表；如启用 0047 需单独授权 |
| GF-SOC-005 | H | 无服务端套餐目录（PLAN_CATALOG）、无计费/账单/独立模块套餐 | NOT_IMPLEMENTED | 全仓 `PLAN_CATALOG`/`BILLING_HISTORY` = 0（已核验）；订阅 `NOT_PRICED`、费用 OBSERVATION_ONLY | 无法判定"商户是否购买 Social"，无法计价用量 | `PROPOSED` 服务端目录 + 经 Payment Core 对接，禁自建资金体系 |

---

## 2. 中风险 Gap

| ID | 领域 | Gap | 状态 | 源码/证据 | 影响 | 解决路径 |
|---|---|---|---|---|---|---|
| GF-SOC-006 | A | MFA 因子未落地（0030 未执行、真实流 7 skipped）、令牌投递 SUPPRESSED | BLOCKED_AUTH | `account-security.service.ts`；0030 头 FILE CREATION ONLY；`mfa-real-flow` 7 skipped；`token-delivery.ts:41-59` | 高风险操作缺真实二次验证；邀请邮件发不出 | 真实因子/transport 需外部授权；Social 不假定可用 |
| GF-SOC-007 | A/C | Step-up ticket 内存 Map；`identity_document_access` 术语陷阱 | PARTIAL | `step-up.service.ts:56-58`；`high-risk-operation.registry.ts:137-148` 实挂 `file.controller.ts:50-59` 媒体下载 | Social 身份文档不受该装饰器保护 | 为身份文档单独设计 Step-up + 存储隔离 |
| GF-SOC-008 | E | 文件下载授权强绑 product 关联，purpose 仅两类 | PARTIAL / NOT_IMPLEMENTED(for Social) | `file.service.ts:334-368` `EXISTS(product …)` | Social 媒体无 product 归属，不可复用下载授权 | Social 自持授权（路径 A）或评审扩展 Core（路径 B） |
| GF-SOC-009 | E | 视频/转码/缩略图/分片上传全缺 | NOT_IMPLEMENTED | `file.dto.ts:14-25`（无 video/*，50MiB）；无 ffmpeg/sharp/multipart | Social 视频与媒体处理能力缺失 | Social 自建 |
| GF-SOC-010 | F | 无常驻 Worker、无通用队列工厂；投递 sink NOOP | PARTIAL / NOT_IMPLEMENTED | `files/scan-queue.ts` 单队列；`run-once` 端点；`noop-notification.sink.ts` | Social 定时/异步任务无现成运行态 | PROPOSED 独立 Queue+Worker |
| GF-SOC-011 | G | OpenAPI 生成物滞后（`merchantSubscription*` 命中 0） | PARTIAL | `docs/unified-completion/contracts/openapi.json`（已核验 0 命中） | 契约文档不可靠 | 重新生成 OpenAPI；以源码 @ApiOperation 为准 |
| GF-SOC-012 | J | 无应用容器化（Dockerfile=0）、无监控指标、health ready 依赖 skipped | NOT_IMPLEMENTED | `find Dockerfile*`=0（已核验）；`health.service.ts:28` | Social 部署/监控无现成基线 | Social 自建部署与监控方案 |
| GF-SOC-013 | I/J | 环境变量漂移 | PARTIAL | `.env.example:14 NEXT_PUBLIC_API_BASE_URL` 源码未读取；`API_UPSTREAM` 默认 3102 vs `API_PORT=3001` | 集成配置易错 | 决策对齐并文档化 |
| GF-SOC-014 | B | `merchant_id` 权威 UNKNOWN | UNKNOWN | 仅未执行 0036 有 `gcos_merchant_id`（已核验） | 不可依赖稳定 merchant_id | 统一用 tenant_id；待 Core 明确 |
| GF-SOC-015 | B | 无跨租户切换 API | NOT_IMPLEMENTED | 登录取最早 membership（auth.service.ts:177-188） | Social 无法提供切换 | 与 Core 对齐，不提供 |

---

## 3. 低风险 / 未决 Gap

| ID | 领域 | Gap | 状态 | 说明 |
|---|---|---|---|---|
| GF-SOC-016 | D | 单 `public` schema，无独立 schema 先例 | UNKNOWN | 独立 schema 需侵入式改 search_path/FK/函数，无证据支持 |
| GF-SOC-017 | D | 分库 tenant 根一致性机制不存在 | UNKNOWN | 跨库无法 FK；须事件同步，当前无机制 |
| GF-SOC-018 | D/E | MinIO/ClamAV 隔离环境无真实实例 | BLOCKED_EXTERNAL | 源码完整、compose 有镜像，但无运行实例 |
| GF-SOC-019 | G | 无统一分页/筛选规范 | PARTIAL | 无 page/limit/offset；各域自定义 from/to/limit |
| GF-SOC-020 | H | 用量 limit 由请求方传入，无原子扣减 | PARTIAL | `merchant/usage/quota` 仅读数，不阻断 |
| GF-SOC-021 | 全部 | 默认 memory 运行态，未 cutover | PARTIAL | 6 类 mode env 默认 memory；测试通过≠运行态；实际运行 UNKNOWN |
| GF-SOC-022 | 时序 | Phase36 全量镜像同步与 D14 终验在途 | UNKNOWN（在途）→ 已闭合 | Phase36/37 已关闭（2026-12-14），冻结基线取关闭后最终态；详见 01 |

---

## 3b. 原生板块约束修正后新增 Gap（产品形态 / 任务书第7项）

| ID | 领域 | Gap | 状态 | 源码/证据 | 影响 | 解决路径 |
|---|---|---|---|---|---|---|
| GF-SOC-023 | D/37实体 | Social 37 个实体在 GCOS 源码中不存在 | NOT_IMPLEMENTED | `find apps/infrastructure/packages -iname "*social*"`=0；`infrastructure/db` 中 social SQL=0；`SOCIAL_WEBHOOK_EVENT`/`CREATE TABLE ... social`/`social_*tenant_id` 全 0 命中（team-lead 独立核验） | 37 实体仅设计层，不可当已实现；无现成表/RLS 可复用 | 设计层清单标 PROPOSED/UNKNOWN；实现时逐实体挂 tenant_id + FORCE RLS（详见 12） |
| GF-SOC-024 | D | SOCIAL_WEBHOOK_EVENT 不存在，关联与 RLS 风险未闭合 | NOT_IMPLEMENTED / UNKNOWN | 全仓表名 0 命中；参考 Core `ops_outbox_entry` 无 tenant_id 的平台意图例外 | Webhook 事件若缺失 tenant 关联或误用例外，将产生跨租户泄露风险 | 设计阶段明确 tenant_id 关联或登记平台意图例外 + 双 GUC fail-closed（PROPOSED，详见 12） |
| GF-SOC-025 | I | GCOS 商户后台无任何 Social 页面/路由/菜单 | NOT_IMPLEMENTED | 全仓 `apps/web/src` grep social（忽略大小写）=0命中（仅 `social_links` 官网组件）；`find -iname '*social*'`=0（详见 10 §5） | 原生板块导航入口缺失，不得虚报已有页面 | PROPOSED IA（10 §6）：挂 merchantNav + `/dashboard/social/**`，权限矩阵见 10 §7 |
| GF-SOC-026 | 全 | 无 Social 独立门户/独立身份（符合原生约束，非缺陷登记） | NOT_IMPLEMENTED（且符合目标） | `SOCIAL_*PORT`/`/social/auth`/`socialSession`/`SocialModule` 全 0 命中（详见 13） | 无第二套身份风险；同时说明 Social 能力尚不存在 | 保持原生板块形态；禁止未来引入独立登录门户 |
| GF-SOC-027 | 交付 | `GCOS-Social-OS` 私有仓库不可访问 + PAT 失效，报告未提交 | BLOCKED_EXTERNAL + BLOCKED_AUTH | `list_branches` 404、`search_repositories` 0、`GET /user` PAT 401（详见 14） | 十份交付物未进目标仓库，未生成 commit/PR | 需创始人提供仓库 owner/name 与权限、有效写 PAT、独立分支名；未创建仓库未覆盖分支 |

---

## 4. UNKNOWN 汇总（无证据，禁止猜测）

1. `merchant_id` 权威及是否等于 tenant_id（G14）。
2. 生产库是否已应用 0030/0037/0043/0047/0055 等未登记迁移。
3. 生产真实 MFA 因子、邮件/短信 transport 是否启用。
4. 动态 Social 权限命名空间的未来支持计划。
5. 各 mode env 在目标环境的实际取值与是否 cutover。
6. BullMQ/Redis、限流 Redis 真实连通性与生产运行态（health 报 skipped）。
7. Outbox PG claim/mark 是否有常驻消费进程。
8. 生产部署拓扑、数据库拓扑、生产数据备份策略。
9. 独立前端包是否获架构批准。
10. Social 专属 feature 值在套餐快照中的命名与现状。
11. 分库 tenant 根一致性同步机制。

---

## 5. Gap 与风险优先级建议

- **必须在 Social 立项前明确**：GF-SOC-001（账本/库拓扑）、GF-SOC-002（身份桥接）、GF-SOC-003（前端嵌入形态）、GF-SOC-005（计费归属）。
- **Social 可自行设计不依赖 Core**：GF-SOC-009（视频）、GF-SOC-010（独立队列）、GF-SOC-012（部署监控）、GF-SOC-013（环境变量对齐）。
- **须等 Core 授权闭合**：GF-SOC-004（0047）、GF-SOC-006（MFA/transport）、GF-SOC-018（MinIO/ClamAV 真实例）、GF-SOC-022（Phase36 终验）。
