# GCOS 平台功能完整性只读核查 — 工作包 D（F-35 / F-36）

- 工作包：`GCOS-INTERNAL-PLATFORM-COMPLETION-CONSOLIDATED-IMPLEMENTATION-001` / D
- 日期：2026-12-05
- 前置：正式完整备份 `GCOS_BACKUP_20261205_211703` 已完成，verification PASS（备份动作不是本核查的一部分）
- 核查方式：仅读取工作区源文件与 SHA-256；**未连接数据库、未执行 SQL/Migration、未修改冻结控制 SQL 或验收脚本、未触碰真实资金**
- 结论级别：**NEEDS_VERIFICATION**（权限矩阵当前状态未经数据库侧执行验证；本文件不给出 PASS 结论）

## 1. F-35 — 迁移控制权威边界

### 1.1 权威 seed

`infrastructure/db/postgres_migration_ledger_control_v2.sql` 第 28 行与第 653 行明确声明：唯一权威 registry seed 覆盖 `0001–0022`，共 48 行（22 个 UP + 22 个 DOWN）。本机静态解析结果：UP migration id 集合恰为 `0001` 至 `0022`。

### 1.2 0023–0027 的隔离状态

磁盘上存在 `infrastructure/db/0023_*.sql` 至 `0027_*.sql`（含对应 down 文件），因此状态为 **SOURCE EXISTS**；但它们不在冻结 V2 控制 SQL 的 registry seed 中，也不在 `postgres_migration_ledger_control_v2_baseline_extension.sql`、`postgres_security_acceptance.sql`、`postgres_security_acceptance_def30.sql` 中被引用。结论逐条写明：

- `0023–0027`：**SOURCE EXISTS / ISOLATED EXTENSION ONLY / NOT IN FROZEN V2 CONTROL SQL**
- 冻结 V2 控制 SQL 的权威 seed 仍是 `0001–0022`；扩展迁移不得被隐式视为已注册、已执行或已验收
- 本次未执行任何 DB 写，也未把这些文件加入控制 SQL

各文件 SHA-256 见同目录 `SHA256_MANIFEST_WP_D_READONLY.txt`。

## 2. F-36 — DEFINER 基线与权限矩阵

- `postgres_security_acceptance.sql` 的 G12-1 固定 **27** 个 SECURITY DEFINER 函数与 21 个有效 EXECUTE 映射（27/21 基线）。
- `postgres_security_acceptance_def30.sql` 在 0020 Up 之后把目标提升为 **30** 个 SECURITY DEFINER 函数与 24 个有效 EXECUTE（DEF-30 = 27 + 3 信任锚点函数）。
- 这两个基线的形成时间早于 `0023–0027` 扩展迁移；因此 **DEFINER baseline 27/30 早于 0023–0027**，不能据此推断扩展迁移引入的函数、权限或 owner 状态。
- 当前权限矩阵：**NEEDS_VERIFICATION**。原因：未在真实/受控数据库中执行任何目录查询或验收脚本；0023–0027 的 owner、ACL、RLS、SECURITY DEFINER 计数与 `gcos_financial_platform_reader` 可见性均未经运行时核验。不得写 PASS，也不得以源文件静态存在替代权限验收。

## 3. 工作包 D 实施范围与只读边界

本工作包只新增文件：`payment-intake/runtime`（Noop 传输、恢复编排、run-once 路由）、`financial-ledger/observation`（分类 runner、观察读取服务、内存适配器、受保护只读路由）、web 的 fact-mode 标签/客户端/对账页面、定向测试与只读脚本。未修改 `app.module.ts`、`package.json`、冻结 DB 控制 SQL、验收脚本、PAY-SM/PAY-EI/Financial Ledger 既有冻结源、Refund、Buyer Checkout、P0-A、ops/buyer/identity/fulfillment 与 shell 文件。

只读脚本：`node scripts/verify-definer-baseline.mjs`、`node scripts/verify-work-package-d.mjs`。二者只读取源文件并输出结论，不建立数据库连接、不写文件、不修改冻结文件。

## 4. 阻断项（BLOCKED）

1. `app.module.ts` 为冻结文件：新增 `RecoveryRuntimeModule` / `FinancialRecoveryModule` / `FinancialObservationModule` 尚未挂载到主 API 进程，路由目前只在模块内声明，需另行授权接线后才可外部访问。
2. 0024 的 `financial_observation` 没有授权的平台侧 DEFINER 列表投影；本工作包只提供内存适配器，默认 `UNVERIFIED`，不得视为已接入权威数据源。
3. F-36 权限矩阵未做数据库侧核验，结果保持 **NEEDS_VERIFICATION**；任何 PASS 表述都需要先获得执行授权并完成验收脚本。

## 5. 回滚

所有变更均为新增文件；回滚只需删除本工作包新增文件，不需要修改或恢复任何冻结文件。
