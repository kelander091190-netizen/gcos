# Phase33 共享架构基线（六组唯一事实源）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
DESIGN_ID: `GCOS-PHASE33-ARCHITECTURE-DESIGN-001`
版本: v1.0 — 由总负责人在实施前实读权威源码后建立
日期: 2026-12-13

## 0. 本文件的作用与纪律

本文件是 Phase33 六组并行实施的**唯一共享契约**：复用矩阵、模块边界、文件归属、接口契约、冻结边界、实施顺序。任何组不得擅自修改别组核心模型；跨组接口先在此登记。所有判断均由总负责人实读 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` 得出，不采信历史报告或 GitHub 副本。

## 1. 权威基线与冻结边界（实读确认）

- 权威工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（非 git 仓库）。
- GitHub 交付副本: `kelander091190-netizen/gcos` main，执行前实读 HEAD = `8d896ffa3f289aaf9fe0de1ffe13fc978375ea1a`（Phase32 收尾）。交付副本 ≠ 权威源。
- Phase32 结论: ENGINEERING_GATE=PASS, PHASE32_FINAL_RESULT=PASS_WITH_GAPS, COMMERCIAL_RELEASE=NOT_READY。
- 冻结三哈希（本阶段执行前实测，禁止改变）:
  - `apps/api/src/auth/session.guard.ts` = `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
  - `apps/api/src/platform/platform.guard.ts` = `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
  - `packages/contracts/src/payment-state-machine.ts` = `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`
- `fact.to` 是唯一支付状态事实出口，唯一消费点 `payment-intake.service.ts`；禁止第二条支付成功→履约通道。
- 冻结文件禁止修改: `payment.ts`/`webhook.ts`/`amount.ts`、0006/0013/0014/finalize 签名、intent 白名单、退款语义、W3 引擎。
- 权威迁移账本 V2 Phase B = NOT AUTHORIZED；禁止注册/执行/伪造 APPLIED。历史 Migration 禁止改写。

## 2. 真实环境能力

- Node v22.23.4 / pnpm 10.28.2；基线 `pnpm typecheck` exit 0。
- Docker 可用；本地已有镜像 `postgres:16.6`、`redis:7-alpine`。具备隔离 PG16 验证条件。
- 隔离库命名沿用 `gcos_full_mig_verify_00N`（新号段，从 0052 起），禁止连生产、禁止复用权威账本。
- 默认运行模式仍为 `memory`（SUBSCRIPTION_PERSISTENCE_MODE / OPS_PERSISTENCE_MODE / OPS_OUTBOX_MODE / 各 *_PERSISTENCE_MODE），在线 cutover 需新授权；非法值 fail-closed。

## 3. 复用矩阵（Phase33 不是从零建设）

| Phase33 目标能力 | 现有实现（真实） | 复用/增量决策 |
|---|---|---|
| 支付状态机 | `packages/contracts/src/payment-state-machine.ts`（冻结，完整合法转换+fact.to） | 复用，零改动 |
| 支付核心/幂等 | `apps/api/src/payment-intake/**`（PostgresPaymentIntakeStore 935 行 + service + recovery worker） | 复用；补 API 查询/时间线、迟到事件、金额币种一致性测试 |
| 支付事件接收 | 0023 migration + PaymentEventNormalizer + webhook controller | 复用；补验签/重放/去重测试证据 |
| Provider 抽象 | `apps/api/src/providers/**`（provider.types 229 行、registry、AirwallexAdapter、PG binding store） | 复用；补能力声明完整性、Mock/Sandbox adapter、错误映射 |
| 退款领域 | `apps/api/src/refund/**`（state-machine + PG repo + mock adapter + 10 组测试 + 额度控制） | 复用；补 buyer 退款列表端点 |
| 平台费用 | `apps/api/src/unified/fee-simulation.ts`（纯函数 INTERNAL_SIMULATION，无持久化、无版本表） | **增量重点**：版本化规则引擎 + PG 快照，取消硬编码费率 |
| 资金观察 | `financial-ledger/observation/**`（reconciliation read/write 已接 0024 表；观察行 InMemory labelled） | 增量：观察行 PG 持久化 adapter + 事实标签 |
| 对账 | `unified/reconciliation.ts` 三方纯函数 + 0024 reconciliation_case 读写 adapter | 增量：三方差异端点（Phase32 NOT_FOUND）+ 差异分类/复核审计 |
| 订阅 | `unified/subscription.ts`（状态机缺 PastDue/GracePeriod）+ InMemory/PG 双 adapter（0044） | **增量重点**：扩展生命周期 + 续费幂等 + 权益授予/回收 |
| 争议 | `apps/api/src/ops/ops.dispute.service.ts` + dispute state machine test | 复用；补运营 API 与案件字段完整性核对 |
| 商户/平台后台 | `apps/web/src/app/**`（新版 ConsoleShell/Tailwind，已有 payment/subscri/refund/dispute/recon 页面） | 增量：页面真实 API 接线，移除假数据 |
| Ops/Outbox/生命周期 | Phase32 已加 PG adapter，运行默认 memory | 核对是否影响本阶段；不擅自在线 cutover |

## 4. 模块归属（严格不重叠，避免并行冲突）

| 组 | 主责目录/文件（只有本组可写） |
|---|---|
| A 支付核心 | `apps/api/src/payment-intake/**`（不含冻结文件） |
| B Provider/Webhook | `apps/api/src/providers/**` |
| C 资金运营 | `apps/api/src/fees/**`（新建）、`apps/api/src/financial-ledger/observation/**`、`apps/api/src/unified/fee-simulation.ts`、`apps/api/src/unified/reconciliation.ts` |
| D 订阅商业 | `apps/api/src/unified/subscription.ts`、`subscription.service.ts`、`subscription.repository.ts`、`postgres-unified.repository.ts`（仅 subscription 段）、`subscription.dto.ts`、`subscription.controller.ts` |
| E 前端 | `apps/web/src/app/**`、`apps/web/src/components/**`、`apps/web/src/lib/api*`、`apps/web/src/hooks/**` |
| F DB/安全/QA | `infrastructure/db/0052+_phase33_*.sql`、`docs/internal-readiness/phase33/**`、测试脚本、备份与交付 |

共享核心文件（冻结三文件、app.module.ts、database.module.ts）由总负责人独占；各组通过接口需求提交给总负责人集成。

## 5. 跨组接口契约（先登记后实现）

- C→A: 费用快照读取（订单/支付展示费用明细）；金额一律整数 minor + 显式 currency。
- D→A: Subscription Billing Payment 复用 Payment Core，不建第二套状态机；支付结果事件驱动订阅状态。
- B→A: Provider Adapter 支付创建/查询；Webhook 验签结果 → PaymentEventNormalizer → 冻结 PAY-SM。
- B→C: Provider 退款执行、对账来源、结算观察数据。
- F→全部: Migration 审查、RLS/FORCE 验证、测试编排、独立审计、备份交付。

## 6. 商业与资金硬边界（所有组遵守）

- GCOS 不是 Marketplace / MoR；不持有本金；不建钱包/可提现余额；不二清。
- 费用计算与资金观察仅供参考，不代表 GCOS 已收/可支配资金；不把交易成功写成已到账。
- 2% 仅为待确认目标参考，必须配置化，禁止硬编码为默认生产费率，禁止启用真实收费。
- 所有环境标注 `MOCK`/`SANDBOX`/`NOT_LIVE`；LIVE Provider 一律拒绝（registry 已实现）。
- 金额整数 minor + 精确计算（禁 IEEE-754）；显式币种；不同币种不直接相加。
- 高风险操作复用既有 Step-up / Maker-checker / RBAC；服务端权限 + 数据库 RLS 双控；gcos_app 无 BYPASSRLS。
- 禁止真实 Provider / 真实资金 / 生产 DB / 真实身份文件 / 生产部署；未授权项标 `BLOCKED_EXTERNAL` / `BLOCKED_AUTH`，禁止伪造 PASS。

## 7. 实施顺序（集中实施，一次验收）

1. 第一批：本基线冻结 → 各组现状核对（本文件即为基线）。
2. 第二批：六组按 §4 文件归属并行实施，各组自测。
3. 第三批：总负责人统一集成（app.module 接线、共享文件、冲突解决）。
4. 第四批：F 组集中回归（typecheck/lint/format/build/单元/集成/E2E）、隔离 PG16 迁移验证、安全与 RLS 验证。
5. 第五批：F 组独立审计 → 集中修复 → 最终交付 + 备份 + GitHub。

## 8. 本阶段可修复遗留（来自 Phase31/32）

- buyer 退款列表端点缺失（NOT_FOUND）→ C 组。
- 三方对账差异端点缺失（NOT_FOUND）→ C 组。
- Ops/Outbox/AccountLifecycle InMemory 运行路径 → 核对影响面；在线 cutover 不在本阶段授权，保留 PASS_WITH_GAPS。
- 权威账本补登（BLOCKED_AUTH）→ 不处理，如实保留。
- 0043/0044/0046 历史 DB 执行状态裁决 → 隔离库验证，不碰生产。
- Phase32 备份元数据文档差异 → 已披露，不重跑 Phase32 审计、不制造重复提交。
