# 01 — 项目与产品背景（GCOS）

## 1. 产品定义

GCOS = Global Creator Commerce OS（全球创作者商业作业系统）。面向创作者 / 商户 / 买家 / 平台四方，覆盖：

- **Commerce Core**：商品、购物车、订单、支付意图、退款、履约（`fact.to` 唯一出口）、账本只读观察、对账差异。
- **Buyer Experience**：匿名购物车、邮箱认领、购买/支付返回页、订单与权益下载、退款与争议。
- **Merchant Center**：商品/订单/团队 RBAC/KYB/结算/运营队列/账户生命周期。
- **Platform Console**：商户审核、风险/SLA、财务审批、平台审计、媒体监控、权限治理。
- **W1/W2/W3 建站引擎**：统一 Website / Page / Block / Renderer / Version / Release / Publish 内核；W2 是 W3 的模板派生层；W1/W2/W3 共用引擎。
- **Media**：多渠道社交发布、重试/死信/reconcile、平台监控、文件下载授权链。
- **Identity & Compliance**：UBO/DIRECTOR/LEGAL_REP/AUTHORIZED_REP 统一身份模型、五值 KYB 审核状态机、补件/驳回/申诉、隐私与数据主体权利。
- **Ops / Infrastructure**：Outbox fencing、SLA、通知、监控、灾备、迁移台账。

## 2. PRD 唯一权威源

- 文件：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`
- SHA-256：`771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`
- 适用规则：v2.2 控制章 0.1–0.6 + 附录 F–N 优先；v2.1 Requirement ID 仍有效。
- 禁令：禁止删除 Requirement ID；禁止把 `MUST` 降级为 `SHOULD`；禁止虚构 Airwallex 或任何 Provider 能力；禁止把冻结的支付语义改写。

## 3. 商业发布状态（不可混淆）

| 口径 | 状态 |
|---|---|
| 内部工程与产品验收 | `PASS_WITH_GAPS`（可表述 `PARTIALLY_IMPLEMENTED`） |
| `COMMERCIAL_RELEASE` | **`NOT_READY`** |
| 真实支付 / 退款 / 结算 / Payout | `BLOCKED_EXTERNAL`（Mock 支付仅用于 E2E） |
| 真实身份 / KYC/KYB Provider | `BLOCKED_EXTERNAL`（`identity-provider.mock.ts` 明示 INTERNAL_SIMULATION） |
| MinIO / ClamAV 生产启用 | `BLOCKED_EXTERNAL`（Storage/Scanner Adapter + Mock 已实现） |
| 真实社交 OAuth 与发布 | `BLOCKED_EXTERNAL`（Media Mock Adapter） |
| 生产数据库 / 部署 / Ledger 阶段 B | `BLOCKED_AUTH`（0001–0066 仅在隔离 PG16 scratch 验证） |
| 多实例 Step-up Ticket 共享存储 | `BLOCKED_AUTH`（进程内 Map，跨实例实测 `MFA_STEP_UP_INVALID`） |

详细 12 项外部依赖见 `docs/internal-readiness/final-internal-completion/GCOS_FINAL_REMAINING_EXTERNAL_DEPENDENCIES.md`（EXT-01…EXT-12）。

## 4. GCOS 明确的"不做"边界（架构硬约束）

- 不做 MoR（Merchant of Record）；不托管本金；不建钱包；不自行二次清算。
- Airwallex 只能在 Sandbox / 合同 / 能力确认并取得新授权后接入，不得虚构能力或提前声明支持。
- `fact.to` 是唯一履约出口；Mock 支付成功不等于真实资金成功，也不等于履约成功。
- 不绕过 RLS / RBAC / MFA / Capability Gate；`MFA_ENFORCEMENT_MODE` 商业 enforce 未授权，保持 shadow。

## 5. 冻结资产（改前必须确认授权，哈希不得变）

| 资产 | 位置 | 哈希前缀 |
|---|---|---|
| 支付状态机 PAY-SM | `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…` |
| session guard | `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…` |
| platform guard | `apps/api/src/auth/platform.guard.ts` | `1f2cf6c2…` |

冻结还包括：`payment.ts` / `webhook.ts` / `amount.ts`、0006/0013/0014/finalize 签名、intent 白名单、退款语义。任何任务不得擅自改写这些文件或语义；冻结哈希需在每轮验收复核。

## 6. 产品层面的已实现能力（有源码 + 测试 / HTTP 证据）

- 订单支付前半链真实 HTTP + 浏览器 35 PASS / 0 FAIL；Mock 支付意图幂等、重复通知、乱序事件处理。
- W2 一键复制模板 API（`POST /website/templates/:templateId/duplicate`）+ 前端接线 + 版本兼容矩阵测试 5 项（最终提交已含，见 `05` 的文档不一致说明）。
- 账户关闭前置检查真实实现（订单/退款/争议），真实 HTTP 403 `ACCOUNT_CLOSURE_OPEN_ORDERS`。
- Step-up HTTP Ticket 三操作 22 PASS / 0 FAIL / 6 BLOCKED；KYB 操作语义 `merchant_review_decision`。
- D-001 平台数据库信任边界核心闭合（0066，108/0）；Outbox 并发 28/0；Media 故障注入 3/3。

## 7. 产品层面的已知缺口（不得写成已完成）

- 交易 I（权益 / `fact.to` 正向）、K（退款正向）、L 正向未跑；真实 MinIO 文件字节下载未验证。
- 20 项完整浏览器 E2E 未全跑；SaaS 7 项、后台 12 项、账户 6 项等仍 PARTIAL（见 `04`）。
- 账户关闭的删除范围 / 法务保留期（DEC-06）、多租户主租户选择（冲突 C）未决策。
