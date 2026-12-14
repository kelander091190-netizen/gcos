# GCOS 全平台盘点 — F 板块：Traffic 流量系统（只读实证）

TASK_ID: `GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001` / F_TRAFFIC
性质：**只读盘点**。未改任何源码/配置/Migration，未连生产 DB/真实平台/Provider，未跑测试，未触碰 phase36-37 目录。
唯一权威源: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
基线 HEAD: `1d5b58cda4935b05a58b68177f8ff899f2429ff7`（工作区无 `.git` 元数据，`git rev-parse` 不可用，HEAD 未能本地复核；全部结论基于当前磁盘源码实读）。
盘点人: social-runtime-researcher

---

## 0. 口径与方法
- 搜索范围：`apps/api/src`（575 个 .ts）、`apps/web/src`（183 个 .ts/.tsx）、`packages/*/src`、`apps/worker/src`、`infrastructure/db`（119 个 .sql）、`docs/prd-audit`、`docs/prd-traceability-rebaseline`。**排除** `.next`/`dist`/`node_modules`/`GCOS_PHASE30*` 归档（构建产物与非当前源码）。
- 精确核心词 0 命中（最终复核，源码 758 文件）：`traffic`=0、`媒体分发`=0、`media distribution`=0、`mediaAccount`/`media_account`=0、`oauth`/`OAuth`=0、`多平台`=0、`publish_task`/`publishTask`=0、`social_media`=0、`attribution`/`归因`=0、`landing_view`=0、`UTM`（词边界 `\butm_source\b` 等）=0。
- 伪命中排除：`utm` 命中 10 文件经核实全为 `input`/`output`/`pendingTimeoutMs`/`idleTimeoutMillis` 子串误匹配；`素材`命中 10 文件全为 W3 建站编辑器图片素材（`components/w3/*`）；`publish` 命中为**店铺发布**（`store.service.ts:268-307` STORE_PUBLISHED）与**站点发布**（website 模块），非多平台媒体分发；`social` 命中为站点 SEO 社交链接（`site-settings.ts`）。
- 状态词：`EXISTS_VERIFIED`（源码实读确认）/ `PARTIAL`（部分能力存在但语义不同）/ `NOT_IMPLEMENTED`（全库 0 证据）/ `UNKNOWN`（无法确认）/ `PROPOSED`（建议未实现）。**不把 mock/InMemory/INTERNAL_SIMULATION 计为真实能力**。

---

## 1. 全库 Traffic 相关源码/页面/API/模块盘点

| 检索对象 | 结果 | 证据 |
|---|---|---|
| 后端领域模块 / 目录 | **不存在** | `apps/api/src` 顶层模块清单无 traffic/media/distribution/ad 目录（28 个顶层项实读） |
| 前端页面/路由 | **不存在** | `apps/web/src/app` 路由树无 traffic/媒体/广告路径；`ConsoleShell.tsx:22-26` 导航仅 merchant/platform/site 三组，无流量板块 |
| API Controller / 端点 | **不存在** | 无 `@Controller('traffic'…)`；B_API.md 全量 279 端点中无 traffic/publish-task/media-account 类端点 |
| DB 表 / Migration | **不存在** | `infrastructure/db` 119 个 sql 中无 media/publish_task/traffic/utm/媒体账号表；文件名 grep 无匹配 |
| worker 任务 | **不存在** | `apps/worker/src`（notification-relay / postgres-outbox-source / minio / connections）无流量/发布任务 |
| 需求编号 TRAFFIC-*/TRF-* | **不存在** | `docs/prd-traceability-rebaseline/*` 与 `PRD_V22_SOURCE.md` 编号体系（ADM/AN/BUY/…）无 TRAFFIC/TRF 类；见 §6 |

**结论**：Traffic 板块（媒体分发 + 付费广告）在当前源码中**整体为 NOT_IMPLEMENTED**，不存在任何专属模块、页面、API、DB 表或 worker。

---

## 2. 媒体账号管理（能力矩阵）

| 能力 | 现状 | 证据路径 | 复用点 |
|---|---|---|---|
| 平台目录（微信/抖音/小红书/YouTube/X 等） | NOT_IMPLEMENTED | 全库 0 命中（无平台枚举常量） | 无 |
| 账号绑定（社媒账号 ↔ 租户） | NOT_IMPLEMENTED | 无 media_account 表/API | 可借鉴 `merchant/provider-account`（§2.1） |
| OAuth / 授权流程 | NOT_IMPLEMENTED | `oauth`/`OAuth`/`授权码` 全 0 命中 | 无 |
| Token 存储 / 刷新 | NOT_IMPLEMENTED | `refresh_token` 源码 0 命中 | 身份会话有 token hash 机制（`app_session`），语义不同 |
| 授权状态机 | NOT_IMPLEMENTED | 无 | 可借鉴 provider binding 的 `SANDBOX/LIVE`、`MOCK/LIVE` 状态维度 |
| 解绑 / 撤销 | NOT_IMPLEMENTED | 无 | `account-security.controller.ts` MFA unbind 模式可借鉴 |
| 健康状态（token 过期/失效检测） | NOT_IMPLEMENTED | 无 | 无 |

§2.1 **可借鉴但语义不同的现有"账号绑定"**：`apps/api/src/providers/merchant-provider-account.controller.ts:12-72` — `merchant/provider-account` 的 upsert/get/binding/binding.activate/capabilities（operationId `merchantUpsertProviderAccount` 等），`provider.types.ts:16-76` 有 `ProviderEnvironment=SANDBOX|LIVE`、`ProviderMode=MOCK|LIVE`、capability 维度与状态。这是**支付 Provider 账号绑定**，非社媒 OAuth；可作为"租户↔外部账号绑定 + 能力声明 + fail-closed 状态"的设计范本，但不能当媒体账号能力。

---

## 3. 内容资产库（能力矩阵，含 files 模块复用点）

| 能力 | 现状 | 证据路径 | 复用点 |
|---|---|---|---|
| 文件上传（预签名 intent + confirm） | EXISTS_VERIFIED（通用文件能力） | `files/file.controller.ts:16-34`（`upload-intent`/`:id/confirm`）；`file.dto.ts:28-48` | **可直接复用**：商户"外部软件制作成品再导入"的导入通道 |
| 文件元数据 / 版本 / SHA-256 | EXISTS_VERIFIED | `file.dto.ts:67-90` FileView 含 `version_id`/`sha256`/`upload_attempt`/`scan_status` | 可复用版本与完整性校验 |
| 病毒扫描 / 隔离 / 重扫 | EXISTS_VERIFIED | `file.controller.ts:61-65` `:id/rescan`；`scan-queue.ts` BullMQ；MinIO | 可复用成熟扫描闭环 |
| 下载授权（presigned URL） | EXISTS_VERIFIED（受限） | `file.controller.ts:50-58` `:id/download-url` | 下载授权强绑 product 场景，Social/Traffic 无此关联需另设计 |
| 分类 / 标签 | NOT_IMPLEMENTED | `file.dto.ts:46-47` purpose 仅 `product_cover`/`digital_delivery`，无标签/分类字段 | 需扩展 |
| 搜索 | NOT_IMPLEMENTED | `file.controller.ts:36` `GET /files` 为列表，无全文/条件搜索 | 需扩展 |
| 预览（媒体预览） | NOT_IMPLEMENTED | 无 preview 端点；`ALLOWED_COVER_TYPES`/`ALLOWED_DELIVERY_TYPES`（`file.dto.ts:14-24`）仅图片/文档，**不支持视频** | 需扩展；与"不开发视频剪辑"一致但成品视频导入需新增类型 |
| 与店铺/商品/落地页关联 | PARTIAL | 商品封面 purpose=`product_cover` 已关联商品；website/W3 图片素材为编辑器内静态素材（`components/w3/*`），非 Traffic 资产库 | 商品关联可复用；媒体资产库需新建 |
| 文件权限（租户隔离） | EXISTS_VERIFIED | FileView 带 `tenant_id`，session 派生，无客户端 tenant 入参（DTO 设计） | 可复用 RLS/GUC 隔离规范 |

---

## 4. 多平台发布（能力矩阵）

| 能力 | 现状 | 证据路径 | 复用点 |
|---|---|---|---|
| 发布任务 / 任务队列 | NOT_IMPLEMENTED | 无 publish_task 表/API；`apps/worker/src` 无发布 worker | 可复用 BullMQ 模式（确定性 jobId/attempts=3/指数退避，`files/scan-queue.ts:40-60`） |
| 文案适配 | NOT_IMPLEMENTED | 0 命中 | 需自建（AI 生成/改写不在范围，人工填写可内部实现） |
| 格式检查 | PARTIAL | 仅有文件类型/MIME 白名单（`file.dto.ts:14-24`），非社媒平台格式检查 | 可借鉴校验框架 |
| 预览 | NOT_IMPLEMENTED | 无 | 需扩展 |
| 发布日历 | NOT_IMPLEMENTED | 无 | 需自建 |
| 定时发布 | NOT_IMPLEMENTED | 无常驻调度器（`@nestjs/schedule`/cron 0 命中）；仅 run-once 端点 `payment-intake/runtime/recovery-runtime.controller.ts:21` | 需新增调度能力（PROPOSED） |
| 能力检测（平台支持哪些格式/API） | NOT_IMPLEMENTED | 无 | 可借鉴 provider capability-declaration 模式 |
| 发布状态 / 失败原因 / 重试 / 幂等 / 回执 | NOT_IMPLEMENTED | 无发布状态机；outbox 有 PENDING/SENT/DEAD_LETTER + dedupeKey + 重试（`ops.notification.ts:73-258`）但投递 sink 恒 NOOP | **可复用**：outbox 幂等/重试/死信模式（投递需真实实现，属授权项） |

---

## 5. 流量分析（能力矩阵 + 虚构数据风险）

| 能力 | 现状 | 证据路径 | 风险/复用 |
|---|---|---|---|
| UTM（source/medium/campaign/content/term） | NOT_IMPLEMENTED（源码） | 词边界 `\butm_*\b` 源码 0；PRD 仅文档层定义 `PRD_V22_SOURCE.md:479-489` | **文档有规范、源码 0 实现**：不可据 PRD 声称已实现 |
| 原生浏览量 / 互动量 | NOT_IMPLEMENTED | 0 命中 | 需真实平台 API（授权项） |
| GCOS 可追踪点击 | NOT_IMPLEMENTED | 0 命中（无 click/redirect 路由） | 需自建短链/重定向 + 埋点（PROPOSED） |
| 落地页访问 | PARTIAL | W3 站点有发布/访问能力（`website`/`public-website`），但**无访问埋点/analytics** | 可复用发布能力，埋点需新增 |
| 线索（leads） | NOT_IMPLEMENTED | 0 命中 | 需自建 |
| 可归因订单 | NOT_IMPLEMENTED | 订单无 UTM/attribution 字段（`api-error.ts` 与 order DTO 无相关码）；PRD I.4 定义 `first_paid_order` 事件但源码未实现 | 归因链缺失，无法真实归因 |
| 分析仪表板 | NOT_IMPLEMENTED | 前端 dashboard 无 analytics 页；`mock-data.ts` 为订单/商户演示数据，**无浏览量/流量虚构数据** | 无虚构流量数据风险，但也不得用 mock 冒充真实分析 |

**虚构数据风险登记**：当前源码**未发现**伪造的浏览量/互动量/UTM 报表（无风险）。但 PRD 附录 I 定义了完整增长事件与仪表板（landing_view/acquisition 等），若未来按 PRD 展示而未接真实埋点/平台 API，将产生"文档设计冒充已实现/虚构数据"风险——MVP 必须保持 `mode=INTERNAL_SIMULATION`/明确标注，禁止把模拟值当真实流量。

---

## 6. Traffic 相关 PRD / 需求编号
- **无 Traffic 专属编号**：PRD 编号体系实读含 `ADM-*`/`AN-*`/`BUY-*`/`B-*` 等（见 `PRD_V22_SOURCE.md`、`docs/prd-traceability-rebaseline/*`），**无 `TRAFFIC-*` / `TRF-*` / `MEDIA-*`**；各 traceability 报告对 traffic/流量/媒体分发/广告 0 命中。
- **PRD V2.2 明确排除广告模块**（与本次创始人授权存在张力，需登记）：`PRD_V22_SOURCE.md:23`“不设广告模块”、`:448`/`:898`/`:959`/`:2155`/`:3931`“GCOS 不建设广告库存或广告收入模块 / 无广告 / 任何广告模块不得创建”。→ 本次"付费广告仅架构边界预留、不接真实扣费"与新授权一致，但需在需求追溯中标注 PRD 旧声明已被创始人新授权覆盖。
- **PRD 有 UTM/attribution 设计规范**（`PRD_V22_SOURCE.md:479-514`，附录 I Growth & Operations），但**源码 0 实现**，属可复用设计规范而非已实现能力。

---

## 7. 结论

### 7.1 Traffic MVP 内部可验证链路是否成立
**部分成立，需分层看**：
- **内部可验证（可成立）**：商户用外部软件制作成品 → 通过现有 `files` 预签名上传（`upload-intent`/`confirm`）+ SHA-256/扫描/版本 → 作为媒体资产入库 → 可内部验证"导入-存储-元数据-隔离/扫描-下载授权"链路。这条完全在 Core 现有能力内，**不依赖真实平台**。
- **不可内部闭环（需授权/需实现）**：多平台发布（需真实社媒 OAuth + 平台 API）、原生浏览量/互动量（需真实平台数据）、真实点击归因（需埋点 + 短链 + 订单归因字段）、付费广告（本次仅架构预留，且 PRD 旧版禁止）。这些无法在当前源码内验证。

### 7.2 可内部实现项（无需真实平台授权）
1. 媒体资产库 CRUD：以 files 模块为基础扩展 purpose（如 `media_asset`）、分类/标签/搜索/预览元数据（PROPOSED，需新增字段/API/Migration）。
2. 内部发布任务编排（草稿、文案录入、格式检查、状态机、幂等、失败原因）：复用 outbox dedupe/状态机模式与 BullMQ 幂等模式，投递 sink 在内部验证阶段保持 NOOP/LOCAL（PROPOSED）。
3. 内部可追踪链接与埋点框架（PROPOSED）：UTM 字段落库 + click 重定向，数据标 INTERNAL_SIMULATION。
4. 发布日历/定时（PROPOSED）：需新增常驻调度器。
5. Traffic/Social 职责边界：Traffic 管"外部成品导入 + 多平台分发 + 流量归因"；Social 管"站内内容/互动/信息流"（详见 §7.4）。

### 7.3 需授权项（真实平台 API）
- 社媒账号 OAuth 授权/令牌/解绑/健康检测（全 0，需平台开发者资质 + 安全评审）。
- 多平台发布 API（真实 publish/回执/失败码）。
- 原生浏览量/互动量拉取。
- 付费广告投放/计费（本次仅边界预留，**不接真实扣费**；注意 PRD 旧版禁止广告模块，需新授权覆盖）。
- 真实 Redis/BullMQ/Worker 运行环境（当前 health `redis:'skipped'`、投递 NOOP，属 BLOCKED_EXTERNAL/UNKNOWN）。

### 7.4 完全缺失项（NOT_IMPLEMENTED，全库 0 证据）
Traffic 模块/目录/页面/Controller/API/DB 表/worker；媒体账号目录与 OAuth；发布任务/日历/定时/状态机/回执；UTM/attribution 源码实现；浏览量/互动/点击/线索/归因订单；Traffic 需求编号（TRAFFIC-*/TRF-*）。

### 7.5 Traffic vs Social 职责划分建议（PROPOSED，供 team-lead 设计）
- **Traffic**：外部成品媒体资产导入与资产库、多平台账号授权与分发、UTM 与跨平台流量归因、落地页访问/线索/可归因订单、（边界预留）付费广告。
- **Social**：站内原生内容（帖子/评论/信息流）、站内互动与审核排期、站内通知；可复用 Core 订阅权益与用量上报。
- **共享**：file 上传/扫描/存储基础设施、BullMQ 幂等模式、outbox 幂等/重试/死信模式、会话与租户隔离、错误信封与幂等键。
- **边界**：Traffic 的"外部平台发布"与 Social 的"站内发布"事件命名隔离（`traffic.*` vs `social.*`，均为 PROPOSED）。

---

## 8. 证据索引与 UNKNOWN
**证据索引**：`apps/api/src`（无 traffic 模块；file.controller.ts:16-65；file.dto.ts:14-90；providers/merchant-provider-account.controller.ts:12-72；provider.types.ts:16-92；store.service.ts:268-307；ops/notification.ts:73-258；files/scan-queue.ts:40-60；payment-intake/runtime/recovery-runtime.controller.ts:21）、`apps/web/src`（无 traffic 路由；ConsoleShell.tsx:22-26；mock-data.ts 无流量虚构）、`infrastructure/db`（119 sql 无相关表）、`docs/prd-audit/PRD_V22_SOURCE.md:23,448,479-514,898,959,2155,3931`、`docs/prd-traceability-rebaseline/*`（无 Traffic 编号）。

**UNKNOWN 清单**：
1. 基线 HEAD `1d5b58cd…` 无法本地复核（无 .git 元数据）；本报告基于当前磁盘源码。
2. 目标环境真实 Redis/BullMQ/Worker 连通性（`health` 报 `redis:'skipped'`）— UNKNOWN/BLOCKED_EXTERNAL。
3. 创始人新授权是否有正式需求编号/PRD 文档（当前 docs 无 TRAFFIC-* 编号，旧 PRD 明确禁止广告模块）— UNKNOWN。
4. 真实社媒平台账号体系与 API 能力（需平台资质后确认）— UNKNOWN。
5. Traffic 媒体分发 MVP 的最终产品边界（付费广告预留的具体范围）— UNKNOWN，以 team-lead 设计为准。
6. 现有 files 模块 purpose 扩展是否影响已上线商品封面/交付语义 — UNKNOWN（需回归评估，本次未改）。

> 一句话：Traffic 板块在当前源码中为**整体 NOT_IMPLEMENTED**（唯一可复用的是 files 上传/扫描/存储与 outbox/BullMQ 幂等模式）；MVP 内部可验证链路仅在"外部成品导入→媒体资产入库"成立，多平台发布/流量分析/付费广告需真实平台授权或纯属缺失；PRD V2.2 旧版明确禁止广告模块、且无 Traffic 需求编号，均需在新授权下显式覆盖。
