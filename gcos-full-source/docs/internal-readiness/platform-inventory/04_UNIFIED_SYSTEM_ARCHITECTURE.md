# 04_UNIFIED_SYSTEM_ARCHITECTURE.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda4935b05a58b68177f8ff899f2429ff7（实时核对一致）
- 综合依据：8 板块只读盘点（D_DATABASE / B_API / C_FRONTEND / E_W3 / F_TRAFFIC / G_SOCIAL / H_SECURITY_INFRA / I_TEST_PRD）
- 性质：统一架构设计（实施前置）

---

## 0. 设计原则

1. **不新增 Phase、不改已关闭 Phase36/37 状态**。
2. **单一权威数据源**：每个领域唯一数据所有者，其他模块只能通过接口/事件读取。
3. **fail-closed 优先**：无权威数据源时返回 UNVERIFIED / NOT_IMPLEMENTED，不伪造成功。
4. **冻结边界不变**：不切默认 InMemory、不执行 Migration、不连生产/真实 Provider/资金、不启用 MFA enforce、不动 `fact.to`。
5. **盘点不是交付**：本设计之后立即执行已授权可实施项。

---

## 1. 八层架构（任务书 4.1）

| 层 | 现状 | 统一目标 | 证据 |
|---|---|---|---|
| 1 Presentation | 89 page.tsx（merchant38/platform28/buyer15/+）；官方站独立 | 统一 ConsoleShell/Tailwind；官方站 bundle 不替换 | C_FRONTEND |
| 2 Application | 53 controller / 279 唯一端点 | 应用服务只做编排，不含权威业务规则 | B_API |
| 3 Domain | subscription/usage/incident/fee-simulation/order-acceptance/tenant-lifecycle 等领域模块齐 | 领域规则集中；前端不得重复实现 | D_DATABASE/E_W3 |
| 4 Contract | API_PATHS 268 条；DTO class-validator | 统一 method+path、错误码、Request ID、契约注册表 | B_API/H_SECURITY |
| 5 Persistence | 8 个 mode 默认全 memory；Postgres adapter 多已实现未启用 | Repository 端口统一；adapter 双实现 fail-closed 切换 | D_DATABASE |
| 6 Infrastructure | MinIO/BullMQ/ClamAV/通知内部接口完备，真服务未接 | 内部接口 + Mock/Sandbox 闸门；外部授权才切真 | H_SECURITY_INFRA |
| 7 Security | SessionGuard/MerchantRoleGuard/PlatformGuard/RLS/FORCE RLS/Step-up 齐 | 生产 Guard 真实验证，不靠 stub；DTO 元数据生产正常 | H_SECURITY_INFRA |
| 8 Observability | health/request_id/审计日志齐；OPS-005 灾备缺失 | 补 RTO/RPO 定义与演练（需授权） | H_SECURITY_INFRA |

**关键实证**：生产 `main.ts:25-27` ValidationPipe + `tsconfig.json:6-7` `emitDecoratorMetadata:true`；`nest build` 成功（BUILD_EXIT=0），dist 中 `__metadata("design:paramtypes", ...)` 存在 → **生产 DTO 校验正常**。仅 vitest/esbuild 不发射 file-local DTO 元数据（测试态绕过），属测试基础设施问题。

---

## 2. 统一身份与租户（任务书 4.2）

| 概念 | 权威来源 | 现状 | 目标 |
|---|---|---|---|
| User / Session | `gcos_session` + SessionGuard | Core 权威 | Social/Traffic 复用，禁第二套 |
| Tenant | `tenant_id` + withTenant 双 GUC | Core 权威 | 全板块复用 |
| MerchantEntity | merchant_entity_binding | Core 权威 | 复用 |
| Role / Permission | `membership.role` 静态 RBAC + MerchantRoleGuard/PlatformGuard | Core 权威 | 统一权限矩阵 |
| AuditActor | ops.audit + 0037 | Core 权威 | 统一审计主体 |
| Social | 纯文档阶段，SOC-1 未授权 | 无业务代码 | 复用 Core；不得建第二套登录/租户/后台 |

**结论**：统一身份租户体系在 Core 已成立。Social/Traffic 必须作为 Core 原生模块复用，不新建身份域。

---

## 3. 领域数据所有权（任务书 4.3 / 交付 05）

| 领域 | 唯一权威所有者 | 当前权威表/Repository | 备注 |
|---|---|---|---|
| 商品/订单/履约/退款/争议 | Commerce | product/order/fulfillment/refund Repository（17 类 PG 端口） | `fact.to` 唯一履约出口 |
| 身份 | Identity | gcos_session / identity_* | KYB merchant_review 仅摘要 |
| 团队权限 | Access Control | membership / role | 静态 RBAC |
| 网站页面/W1/W2/W3 | Website Kernel | SiteRenderer + block-registry + Release | _SINGLE_ENGINE 成立 |
| 订阅用量 | Billing/Usage | 0044 subscription/usage，默认 memory 可切 postgres | 单 fail-closed 开关 |
| 文件资产 | 统一文件服务 | file_object + MinIO + ClamAV（真服务未接） | purpose 待扩展 |
| 通知 | 统一通知服务 | ops.notification.ts + outbox（NOOP sink） | NOT-003 偏好未接入发送 |
| 费用快照 | Billing | postgres-fee-snapshot.adapter（未接线） | 本轮补 fail-closed mode |
| Traffic | Traffic（待建） | 无（NOT_IMPLEMENTED） | 复用 file 基础设施 |
| Social | Social（SOC-1 未授权） | 无（纯文档） | 复用 Core 全部 |

---

## 4. API 契约统一规则（交付 06）

**现状**：279 唯一端点，前端 API_PATHS 268 条，**7 项契约错位**（前端 merchant 前缀，后端 platform 注册 → 404）。

| # | 前端错位路径 | 正确后端路径 | 性质 |
|---|---|---|---|
| 1 | POST /merchant/account-lifecycle/:t/:u/legal-hold | /platform/account-lifecycle/... | 平台操作 |
| 2 | POST /merchant/account-lifecycle/:t/:u/legal-hold/release | /platform/... | 平台操作 |
| 3 | GET /merchant/identity/lifecycle/review-policy | /platform/identity/lifecycle/review-policy | 平台操作 |
| 4 | POST /merchant/onboarding/provider-status/:t | /platform/onboarding/provider-status/:t | 平台操作 |
| 5 | POST /merchant/onboarding/review/:t | /platform/onboarding/review/:t | 平台操作 |
| 6 | GET /merchant/reports/ops/governance | /platform/ops/governance | 平台操作 |
| 7 | GET /merchant/reports/reports/overview | /platform/reports/overview | 平台操作 |

**统一规则**：所有平台管理操作前缀为 `/platform/*`；商户自助为 `/merchant/*`；买家为 `/buyer/*` 或公开站。前端 API_PATHS 按后端实际注册修正（不增后端别名，避免扩张权限面）。

**无权威源端点标记**（12 组，20+ 端点）：UNVERIFIED×2 / NOT_IMPLEMENTED×1 / INTERNAL_SIMULATION×5 / MOCK_ONLY×2 / OBSERVATION_ONLY×1 / NOT-003×3 —— 均不得计入真实能力，保留明确标记。

---

## 5. Traffic / Social 集成合同（交付 08）

### 5.1 职责划分

| 职责 | Traffic | Social | 共享 |
|---|---|---|---|
| 定位 | GCOS 流量入口、媒体分发、UTM 归因、广告预留 | 社交媒体业务管理、互动、运营排期 | 均为 Core 原生模块 |
| 外部成品导入 | ✅ MVP | — | file 基础设施 |
| 多平台发布 | ✅ 分发任务/状态/回执 | 内容发布协同（复用适配器） | 发布适配器避免重复 |
| 账号授权 | 媒体账号绑定 | 社交账号管理 | OAuth 模块复用（需授权） |
| 媒体资产 | 复用 | 复用 | file_object 统一 |
| 事件/归因 | UTM→可归因订单 | 互动事件 | Core 事件规范 |
| 付费广告 | 仅边界预留 | — | 不接真实预算 |

### 5.2 现状与授权

- **Traffic**：源码整体 NOT_IMPLEMENTED（758 文件精确核 traffic=0）。PRD V2.2 旧版明确"不设广告模块"——本次创始人新授权付费广告板块存在张力，需显式需求编号覆盖。MVP 内部可验证链路仅"外部成品导入→媒体资产入库"成立（复用 files）。
- **Social**：91 文件全文档/契约，12 项功能全 NOT_IMPLEMENTED，SOC-1 NOT_AUTHORIZED。14 项集成契约均 AWAITING_CORE_BASELINE（草案未冻结）。
- **结论**：两者均不得把文档当产品完成；本轮只做接口合同设计与可复用点识别，SOC-1/真实平台授权保持 BLOCKED_AUTH / BLOCKED_EXTERNAL。

---

## 6. 本轮已授权可实施项（严格范围）

基于盘点，以下为**不触碰冻结边界、不需新增授权**的可内部闭合项：

| # | 项 | 来源 | 实施内容 |
|---|---|---|---|
| 1 | 7 项 API 契约错位 | B_API §5 | 前端 API_PATHS 改到正确 platform 路径 |
| 2 | 买家店铺静态假数据 | C_FRONTEND | `/s/[slug]` CATALOG 常量改真实 API |
| 3 | 买家支付金额硬编码 | C_FRONTEND | `/pay/[orderNo]` amount="299.00" 改服务端权威读取 |
| 4 | 商品编辑 mock-data | C_FRONTEND | `/dashboard/products/[id]/edit` 改真实 API + 404 处理 |
| 5 | W3 robots/sitemap | E_W3 | 新增 Next route handler（全库 0 命中） |
| 6 | FeeSnapshot PG 接线 | D_DATABASE §7 | 新增 fail-closed mode + DI，默认仍 memory |
| 7 | 测试态 DTO 元数据绕过 | H_SECURITY_INFRA | 生产已正常；测试内补 plainToInstance+validateSync 验证 |
| 8 | 12 份交付文档 | 任务书 16 | 本目录 01~12 |

**明确不实施**（需授权/外部）：默认 InMemory cutover、0052-0055 账本注册/生产执行、MFA enforce、真实 ClamAV/S3/Redis、真实 Provider/资金/KYB、真实邮件短信、SOC-1、Traffic 真实平台发布、付费广告真实扣费、OPS-005 灾备演练。

---

## 7. 冻结边界复核

| 边界 | 状态 |
|---|---|
| 冻结三文件哈希 ae4ce7cd/1f2cf6c2/b2eb4b06 | MATCH（本轮开始与生产 build 后） |
| Migration 汇总哈希 e288d18a | MATCH |
| 不执行 Migration Up/Down | 遵守 |
| 不切默认 InMemory | 遵守（FeeSnapshot 仅加 mode，默认 memory） |
| 不连生产/真实 Provider/资金 | 遵守 |
| 不绕 RLS / 不改 fact.to | 遵守 |
| MFA shadow | 保持 |
| COMMERCIAL_RELEASE | NOT_READY（不变） |
