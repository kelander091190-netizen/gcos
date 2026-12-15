# 00 基线与冻结边界（GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION）

- 任务性质：P0 大型集中式工程建设（单一工作包，不拆成需反复批准的小任务）
- 实施角色：WorkBuddy；架构设计/验收/独立审计：ChatGPT
- 核对时间：2026-12-15 23:45–23:50（UTC+8）
- 说明：本文只记录已实测的基线事实，不代表任何业务能力通过。

## 1. Git 基线

| 项 | 值 | 实测方式 |
|---|---|---|
| 权威仓库 | `kelander091190-netizen/gcos` | `api.github.com/repos/.../git/ref/heads/...` |
| 实施分支 | `delivery/full-source-20261214` | 同上 |
| 基线 HEAD | `cb31952c24cb1d11064865a30fb5cb539fafd9d5` | GitHub API 实测，与任务书一致 |
| `main` | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` | GitHub API 实测；本任务不改、不合并、不建 PR |
| 本地权威源 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` | 无 `.git`；GitHub 副本仅用于最终提交，禁反向覆盖 |
| 上一工作包 | 阶段 E 审计遗留整改（`84dd459f`→`2260c8e8`→`bc8060a9`→`9fe8c845`→`cb31952c`） | 已推送，76/76 blob 与工作区一致 |

## 2. PRD 与规则基线

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx` | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` | 唯一 PRD 基线；与长期记忆一致，未改 |
| `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md` | `33172ba58312f7763b6bd8a715fe7428d36cb184c3e496699793f49d7c183bfc` | 文本派生件 |
| `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md` | `996e63540681c1ba8777d0f32ef88b19b1e688cf4f16afc7c2b579a0343ecd15` | 136 项矩阵原始文件候选；E1 核查入口（数字矛盾需逐条核对，SHA 未改） |
| `docs/prd-audit/prd_requirements.json` | `3f3e3dbe2ba7e5046f2063651cbab7997f0d8ca4910d91b279dc9fc8f1a603ab` | 机器可读需求源候选 |
| `AGENTS.md` | — | `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`：E 盘唯一开发源，I 盘仅备份；普通产出物只增量同步 CURRENT；仅真实代码变更建完整备份；失败备份不得设 CURRENT；历史备份不擅自清理 |

> 注：`AGENTS.md` 文本提到 `retention=20`，而 `GCOS_BACKUP_SYSTEM/config.json` 当前为 `retention=1`（此前创始人决定 + 任务书明确“保留全部历史备份、不删除不覆盖”）。本任务按“**不清理历史备份**”执行；若需改变保留策略须单独授权。

## 3. 冻结边界实测（本轮开始前与整改后一致）

| 对象 | SHA-256 | 期望前缀 | 判定 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | `ae4ce7cd4bcafe66` | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | `1f2cf6c27ef6fe05` | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | `b2eb4b063146dd3f` | MATCH |
| `infrastructure/db/*.sql` 摘要（`sha256sum *.sql \| sha256sum`） | `e288d18af1e249502d86df1dbb426d1ff1d5f0075905e1135fa224e20e754f16` | `e288d18a…54f16` | MATCH |

- 权威迁移控制文件：`infrastructure/db/postgres_migration_ledger_control_v2.sql`，其 SHA-256 声明见 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`（`a1ee16ca…09c62c2`，以 db-lead 只读核查为准）。
- 任务书声明 0001–0053 历史冻结、新 Migration 从 0054 起规划；**本任务不直接假设编号可用**，由 db-lead 以 Ledger V2 实测核对。
- 本阶段不改：共享 Money Contract、Guard、支付/退款/履约冻结状态机、`fact.to` 唯一履约出口、MFA shadow、任何历史 Migration。

## 4. 工作包任务与文件所有权（内部）

| 任务 | 负责人 | 阶段产出 |
|---|---|---|
| #65 基线与冻结边界 | team-lead | 本文 |
| #66 交易领域真实代码映射 | backend-lead | `01_TRANSACTION_DOMAIN_MAP.md` |
| #67 持久化/RLS/Migration Ledger | db-lead | `02_DATABASE_RLS_LEDGER_MAP.md` |
| #68 三端 UI/API 接线与示例数据 | frontend-lead | `03_THREE_END_UI_API_MAP.md` |
| #69 阶段 E E1–E5/E9 遗留 | security-lead | `04_SECURITY_E_LEGACY_MAP.md` |
| #70 独立测试基线与 E2E 方案 | qa-lead | `05_TEST_AND_E2E_PLAN.md` |
| #71 W3/店铺身份边界 | w3-lead | `06_W3_STORE_IDENTITY_BOUNDARY.md` |
| #72 集中实施（按依赖与授权边界） | team-lead + 各域负责人 | 源码/测试/配置 |
| #73 全量验收、11 份技术文件、GitHub、备份 | team-lead | 正式交付 |

- 调查阶段全部只读；不得把历史报告 PASS 当作当前代码完成证明。
- 授权边界：新 Migration 执行、生产 DB/部署、真实 Provider、真实资金、身份资料、MFA enforce 一律停止并提交 Decision Request。
- SKIP 不计 PASS；未做的渗透/扫描不得宣称完成。
