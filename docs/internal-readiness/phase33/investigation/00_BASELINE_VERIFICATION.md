# Phase33 执行前基线核验（总负责人实读原始记录）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
核验时间: 2026-12-13 （GMT+8）
核验人: 总负责人（Project Orchestrator）
纪律: 全部为 E 盘权威工作区实读/实测，未采信 Phase32 历史报告或 GitHub 副本作为权威状态判断。

## 1. 权威源与交付副本

| 项目 | 实测值 | 判定 |
|---|---|---|
| 权威工作区 | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` | 唯一权威源 |
| 工作区 git | `fatal: not a git repository` | 非 git 仓库，git 操作走已授权通道 |
| GitHub 交付副本 | `kelander091190-netizen/gcos` main | 交付副本 ≠ 权威源 |
| 执行前 GitHub HEAD | `8d896ffa3f289aaf9fe0de1ffe13fc978375ea1a`（2026-12-13 13:19:08Z，Phase32 final delivery consistency audit closure） | 与 Phase32 收尾吻合 |
| Phase32 结论 | ENGINEERING_GATE=PASS / PHASE32_FINAL_RESULT=PASS_WITH_GAPS / COMMERCIAL_RELEASE=NOT_READY | 采信其结论，不重跑 Phase32 审计 |

## 2. 冻结三哈希（sha256sum 实测）

```
ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de  apps/api/src/auth/session.guard.ts
1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81  apps/api/src/platform/platform.guard.ts
b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9  packages/contracts/src/payment-state-machine.ts
```
判定: 与 Phase32 历史哈希逐字节一致，执行前未变。`fact.to` 唯一出口，唯一消费点 `payment-intake.service.ts`（第 124、308 行）。

## 3. 迁移序列（infrastructure/db/ 实读）

- 0001–0051 连续（含 0013 两变体、0014a 补丁、ledger control 辅助 SQL）。
- 支付/资金相关既有迁移：0023 payment_event_intake、0024 financial_ledger、0025 refund_lifecycle、0026 commercial_v1_operations、0036 provider_foundation、0037 merchant_rbac_settlement、0044 subscription_usage_and_incident。
- Phase32 新增：0050 feature_flag、0051 order_idempotency。
- 权威账本: `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md` = `SUCCESSOR_V2_AUTHORITATIVE`，Phase A SOURCE REPAIR 完成，**Phase B NOT AUTHORIZED**。本阶段禁止注册/执行/伪造 APPLIED。
- 新增迁移从 0052 起，仅隔离库验证，不碰生产。

## 4. 运行环境能力

| 项 | 实测 | 判定 |
|---|---|---|
| Node | v22.23.4 | 满足 engines >=22 |
| pnpm | 10.28.2 | 与 packageManager 一致 |
| Docker | 29.9.3 可用 | — |
| 本地镜像 | `postgres:16.6`、`redis:7-alpine` 已存在 | 具备真实隔离 PG16 验证条件 |
| psql 命令 | 未在 PATH | 通过 docker exec 执行 psql |

## 5. 基线测试（真实执行）

| 检查 | 命令 | 结果 |
|---|---|---|
| 全量 typecheck | `pnpm typecheck` | exit 0（shared/contracts/scan-core/api/web/worker 全部 Done） |
| API 全量测试 | `pnpm --filter @gcos/api test` | 156 files passed / 17 skipped；1121 tests passed / 196 skipped；0 failed；exit 0 |

原始输出见本目录 evidence 引用（执行时终端记录）。基线干净，无预存失败。

## 6. 现有支付/商业领域实现盘点（复用矩阵依据）

| 领域 | 真实文件规模 | 现状判定 |
|---|---|---|
| payment-intake | 15 文件 ~3781 行；PostgresPaymentIntakeStore 935 行 | 完整，复用；缺部分查询/时间线与 14.1 全测试 |
| payment-state-machine | 冻结 | 完整，复用零改动 |
| providers | 10 文件 ~1062 行；AirwallexAdapter + registry + PG binding | 抽象完整，能力声明/Mock/Webhook 安全待深化 |
| refund | state-machine + PG repo + mock adapter + 10 组测试 | 完整，复用；缺 buyer 列表端点 |
| financial-ledger | observation 读写 adapter 已接 0024 reconciliation_case；观察行 InMemory labelled | 对账 PG 已通，观察行待持久化 |
| unified/fee-simulation | 99 行纯函数 INTERNAL_SIMULATION | 无版本化/无持久化 → 本阶段增量重点 |
| unified/reconciliation | 95 行三方纯函数 | 纯领域 → 补差异端点与审计 |
| unified/subscription | 状态机 149 行（5 态）；InMemory/PG 双 adapter | 生命周期不完整 → 本阶段增量重点 |
| 前端页面 | dashboard/transactions 6 行、disputes 6 行、platform/reconciliation 25 行等 | 短页面待真实接线（E 组） |

## 7. Phase32 遗留并入本阶段（核对）

1. buyer 退款列表端点（NOT_FOUND）→ C 组。
2. 三方对账差异端点（NOT_FOUND）→ C 组。
3. Ops/Outbox/AccountLifecycle InMemory 运行路径 → 核对影响面；在线 cutover 未授权，保留 PASS_WITH_GAPS。
4. 权威账本补登（BLOCKED_AUTH）→ 不处理，如实保留。
5. 0043/0044/0046 历史 DB 执行状态 → 隔离库验证，不碰生产。
6. Phase32 备份元数据文档差异 → 已披露，不重跑、不制造重复提交。

## 8. 备份预检（只读）

- `I:/GCOS/CURRENT` 存在（已 ls 确认，目录含项目文件）。
- 最终交付阶段按 POLICY-004 执行：真实代码变更 → 新建完整备份（--code-change --no-prune）；产出物更新 → update-current。由总负责人统一执行，避免多组并发写备份。
