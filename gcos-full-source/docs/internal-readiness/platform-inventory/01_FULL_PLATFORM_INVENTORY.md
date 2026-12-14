# 01_FULL_PLATFORM_INVENTORY.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda4935b05a58b68177f8ff899f2429ff7（实时核对一致）
- 盘点方式：8 板块并行只读盘点 + team-lead 实证复核
- 性质：全平台真实能力盘点（实施前置，非最终交付）

---

## 0. 总览

| 板块 | 报告 | SHA-256 | 一句话结论 |
|---|---|---|---|
| 数据库/持久化 | D_DATABASE.md | b21406bf… | 8 个 mode 默认全 memory；多领域 PG 能力已实现未启用；无"核心实体无表无 adapter"硬缺口 |
| 后端 API | B_API.md | 71e53fe2… | 53 controller / 279 端点；7 项前后端契约错位（404）；12 组无权威源端点 |
| 前端页面 | C_FRONTEND.md | 6b652dd5… | 89 page.tsx；4 处静态假数据冒充 API；Social/Traffic 入口 0 命中 |
| W1/W2/W3 | E_W3.md | a6ec205e… | _SINGLE_ENGINE 成立，23 项编辑器能力 21 项已实现；缺 robots/sitemap |
| Traffic | F_TRAFFIC.md | e8f5b88c… | 整体 NOT_IMPLEMENTED（758 文件 traffic=0）；仅"成品导入→资产入库"链路成立 |
| Social | G_SOCIAL.md | 1980855c… | 纯文档/契约阶段，12 项功能全 NOT_IMPLEMENTED，SOC-1 未授权 |
| 安全/基础设施 | H_SECURITY_INFRA.md | dffe9c86… | 生产 Guard/RLS 齐；生产 DTO 正常、测试态绕过；内部异步接口完备真服务未接 |
| 测试/PRD | I_TEST_PRD.md | 4f136127… | API 1247/200skip、Web 135、HTTP 21/21、PG16 8/8；8 条 E2E 多数部分覆盖 |

---

## 1. 源码与 PRD 规模

| 项 | 实测 |
|---|---|
| 权威工作区 | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` |
| 后端模块 | 53 controller 文件，279 唯一 method+path，313 路由装饰器（Get138/Post155/Patch15/Put1/Delete4） |
| 前端页面 | 89 个 page.tsx（merchant 38 / platform 28 / buyer 15 / marketing+portal 另计），API_PATHS 268 条 |
| 数据库 | 119 SQL 文件，35 个主线迁移含 FORCE RLS |
| Repository | repository.ts 15 + *.store.ts 13 + postgres-*.ts 23 |
| 持久化 mode | 8 个 mode 文件 + 1 处硬编码 env，默认全部 memory |
| 测试 | API 191 文件/1447 测试（1247 pass/200 skip）；Web 12 文件/135 测试 |
| PRD | 136 项，状态 52/12/52/1/10/9 |

---

## 2. 已实现真实能力（有源码+API+数据源+测试）

| 领域 | 能力 | 关键证据 |
|---|---|---|
| 身份/租户 | 会话、RBAC、双 GUC、RLS | SessionGuard/MerchantRoleGuard/PlatformGuard、`withTenant`、冻结三哈希 |
| 商品/订单 | 商品 CRUD、公开店铺、Checkout、报价、订单 | public-order.controller.ts、order.service.ts、buyer 测试 |
| 支付/退款/履约 | 冻结状态机、`fact.to` 唯一出口、退款申请 | payment-state-machine.ts（冻结）、payment-intake.service.ts:124/308 |
| 网站 W1/W2/W3 | 单引擎渲染、54 区块、版本/Release/发布、商品卡片真实数据 | SiteRenderer render.tsx:1662、block-registry.ts:126、phase27 parity 54/54 |
| 订阅/用量 | 领域+Repository+PG16 幂等/RLS 实证 | unified/*、unified-postgres.integration.test.ts 8/8 PASS |
| 通知中心 | 内部 outbox、NOOP sink、重试 | ops.notification.ts、MAX_OUTBOX_ATTEMPTS=3 |
| 文件/异步 | 预签名上传、SHA256、ClamAV 超时 fail-closed、BullMQ | file.controller.ts、scan-queue.ts |
| 备份 | 双区制度、103,460 文件备份、恢复抽样 12/12 | GCOS_BACKUP_20261215_021217 |

---

## 3. 部分实现/假数据/未接线（真实缺口）

### 3.1 前后端契约错位（7 项，调用 404）
全部为平台级操作被前端误挂 merchant 前缀：legal-hold ×2、identity review-policy、onboarding provider-status/review、reports ops-governance/reports-overview。详见 B_API.md §5。**本轮已派发前端修复**。

### 3.2 静态假数据冒充 API（前端）
| 文件 | 问题 | 处置 |
|---|---|---|
| `(buyer)/s/[slug]/page.tsx:5,84` | CATALOG 常量冒充店铺商品 | 本轮派发真实 API 接线 |
| `(buyer)/pay/[orderNo]/page.tsx:5-9` | amount="299.00" 硬编码 | **阻塞**：需 accessToken 凭证设计 |
| `dashboard/products/[id]/edit/page.tsx:6-7` | mock-data 初始值致真实商品 404 | 本轮派发真实 API 接线 |
| `SimpleTablePageView` 系列 cfg.stats | 表格行真实但 stats 静态 | 标 UNVERIFIED，未修 |
| `platform/(console)/system/page.tsx:18-30` | 4 Stat 示例，已诚实标 NOOP | 保留标记 |

### 3.3 代码已实现未启用（需授权 cutover，默认 memory）
8 项：fulfillment / identity(MEB,account-lifecycle,webhook-audit) / ops / unified(SUB/USAGE/INCIDENT) / fee-snapshot / provider-binding。其中 FeeSnapshot 最弱（adapter 有、module 硬编码 memory、无 mode）——**本轮派发加 fail-closed mode，默认仍 memory**。

### 3.4 无权威数据源端点（12 组，20+ 端点）
UNVERIFIED（TEN-007、ORD-007）、NOT_IMPLEMENTED（TEN-007 申请）、INTERNAL_SIMULATION（NOT-003×3、FEE-007、subscription renewals、identity payout/cases、onboarding）、MOCK_ONLY（refund-buyer×5、fulfillment）、OBSERVATION_ONLY（reconciliation-differences）。**均不得计入真实能力**。

### 3.5 完全缺失
- Traffic 全板块（758 文件 traffic=0）：媒体账号/发布/分析全无。
- Social 产品功能（91 文件全文档，SOC-1 未授权）。
- OPS-005 灾备连续性（无成文 RTO/RPO 或跨区演练）。
- W3 robots.txt/sitemap.xml（全库 0 命中）——**本轮派发实现**。

---

## 4. 前后端整合现状

| 状态 | 数量/说明 |
|---|---|
| 真实接线 | dashboard 订单/商品/退款/结算/报告/团队/订阅/账户；platform 商户/争议/事故/退款/设置/功能开关/ops-tasks；W1/W2 模板画廊 |
| 契约错位 | 7 项（本轮修复） |
| 后端有前端无（BE_ONLY） | 18 端点（B_API 附录 A） |
| 无入口功能 | Social/Traffic 0 命中；8 个孤儿配置定义（teamPage/disputesPage 等） |
| 死链 | support/tickets 列表项全 Link 到新建页，不进详情 |

---

## 5. 安全与持久化

- 生产 Guard 完整，冻结三哈希 MATCH；RLS/FORCE RLS 35 迁移；双 GUC 平台侧三套并存（技术债）。
- **生产 DTO 校验正常**：`nest build`（tsc）发射 `design:paramtypes`，dist 实证 `usage.controller.js:73`；`main.ts:25-27` 严格 ValidationPipe。
- **测试态绕过**：vitest/esbuild 不发射 file-local DTO 元数据，`security-wiring.test.ts:90-92` 手工补元数据印证；本轮记录为测试基础设施问题（非生产缺陷）。
- 0052/0053/0054/0055 FILE_CREATION_ONLY，账本未注册、生产未执行。
- MFA shadow 未授权；真实 ClamAV/S3/Redis/邮件短信未接。

---

## 6. 盘点边界声明

- 全程只读盘点，未改任何业务源码/配置/Migration（各组仅写自己的盘点报告）。
- 未连生产 DB、真实 Provider、真实资金；未执行 Migration；未切默认 InMemory。
- 未把 SKIP 当 PASS、未把 Mock/InMemory/INTERNAL_SIMULATION 当真实能力。
- 基线 HEAD 本地不可 `git rev-parse`（E 盘非 git 仓库），以远端实时读取的 SHA 为准，各组已如实标注。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
