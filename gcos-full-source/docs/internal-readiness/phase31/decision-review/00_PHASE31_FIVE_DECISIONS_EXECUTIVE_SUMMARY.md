# Phase31 启动前五项重大决策 — 执行摘要

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
性质：**严格只读调查**。本文件及本目录全部交付均不表示任何 Phase31 功能已实施、已测试、已交付或已授权。
基线：Git 交付副本 `GCOS_PHASE30_REMEDIATION_GIT` `HEAD = 2c65f7bc41d21551c1d9fe04b79ce10f044dd532`，分支 `main`，`status` 干净；`git ls-remote origin` 两项一致。
唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`，SHA-256 前缀 `771f4cd711d1386…`（已复核匹配）。

## 1. 五项决策结论（核心）

| # | 决策议题 | 判定 | 一句话结论 | 证据文件 |
|---|---|---|---|---|
| D1 | Migration 0044 是否登记账本 | `REGISTER_REQUIRED_AFTER_EXECUTION_VERIFICATION` | 账本项目未登记、库间执行状态分叉；且账本校验器的"SIGNATURE SHA 48/48 一致"为硬编码 `True`，校验结果不可信 | `01` |
| D2 | Subscription / Incident 前端架构 | `NOT_READY`（裁决待用户） | 后端 10 个 operationId 齐备，前端契约端点表对两类端点 0 命中、无任何接线，事故前端全库无页面；API 存在 ≠ 闭环完成 | `02` |
| D3 | ADM-006 是否建立 PostgreSQL 表 | `REDESIGN_REQUIRED` | 真实链路落在双 InMemory 仓储，写入不连接任何运行时 gate；单独建表只解决重启丢失，属假完成，重设计获批前不得建表 | `03` |
| D4 | memory → PostgreSQL cutover 是否具备条件 | `CUTOVER_READY = NO / BLOCKED` | 12 项风险 PASS 0 / PARTIAL 5 / FAIL 5 / BLOCKED 2；六个 Port 恒绑内存，切 postgres 后双权威；不得设任何开关为 postgres/shadow/enforce | `04` |
| D5 | 0043 / 0044 / 0046 是否具备执行条件 | 0043=`BLOCKED`、0044=`NOT_READY`、0046=`BLOCKED` | 0043 在 32 个隔离库均无四表；0044 账本未登记且库间分叉；0046 文件根本不存在（仅为审计提议）。本次仅达 L1 SQL 审查 + L2 静态检查 | `05` |

**五项决策无一给出"可执行 / 可切换 / 已闭环"的肯定结论。** 全部为否定、未授权、待裁决或需重设计状态。

## 2. 阻断级发现（必须先行，不得 masked）

1. **账本验证器不可信**：`verify-migration-ledger-v2.py:51`、`migration_ledger_executor_v2.py:103` 将"SIGNATURE SHA 48/48 一致"硬编码为 `True`；parser 硬约束 48/24 行，直接追加行会被拒绝。（`01`）
2. **库间执行状态分叉**：同一 Migration 0044 在 `gcos_phase8_e2e_pg16_rt_001` 五表齐、三表带 RLS+FORCE+policy；在 `gcos_full_mig_verify_008` 五表全无且无账本表。无法断言"已执行"。（`01`/`05`/`08`）
3. **0046 不存在**：全工作区 Glob 与目录均无 `infrastructure/db/0046*`；`00_PHASE31_AUDIT_SYNTHESIS.md:28` 只是提议，`01_PHASE31_STATUS.md:24` 明确未创建。不得臆造 Up/Down/哈希。（`05`）
4. **cutover 结构性阻断**：`ops.module.ts:63-70` 六个 Port 恒绑内存；`OPS_PERSISTENCE_MODE=postgres` 只切 `OpsAtomicService` 与 `OPS_READ_STORE`（`:73-78`），切后 admin/审计/通知仍走内存 → 双权威。（`04`）
5. **ADM-006 写入无生效路径**：`putSetting` 无 `@RequireHighRiskStepUp`；写 `kill_checkout=1` 也不会停结账，运行时 gate 只读 env。（`03`）
6. **前端契约断点**：`api-endpoints.ts`（声明"只允许调用此处路径"）与契约源 `03_API_CONTRACT.json` 中 subscription/incident 均 0 命中；`DEMO_MODE` 默认 true。（`02`）

## 3. 对 Phase31 启动的影响

依据 `07_PHASE31_DECISION_DEPENDENCY_MATRIX.md`（7 子阶段 × 5 决策）：

- **决策未定前不得启动**：31.2（团队/权限，D5 BLOCKS）、31.5（平台管理，D3+D4 BLOCKS）、31.6（通知/审计/运营任务，D2+D4+D5 BLOCKS）。
- **31.7 全量验收**对五项决策均 `DEPENDS_ON`，必须最后启动。
- **31.3 站点地基**是唯一无 `BLOCKS` 的子阶段，但仅限既有安全缺口修复（写操作角色门等），不得凭此宣布 Phase31 启动。
- 建议顺序（非已批准结论）：Gate-0 决策冻结（D5→D4→D3→D2→D1）→ 31.3 地基 → 31.1/31.4/31.2 → 31.5 → 31.6 → 31.7 验收。

**结论：五项决策未裁决前，Phase31 不具备真实实施启动条件。** 当前 `PHASE31_FINAL_RESULT` 仍为 `NOT_STARTED`。

## 4. 裁决请求（需用户 / 创始人决定，调查方不代替裁决）

1. D5：是否授权修复账本验证器、补齐账本登记，并裁决 0043/0044 的隔离执行与 0046 的创建？（当前全部未授权）
2. D4：是否授权 `OPS_*_MODE` 在线 cutover？需先完成 6 项 Port 的 PG 适配器、一致性与回滚门禁。（当前禁止切换）
3. D3：ADM-006 是按候选设计重设计，还是维持 memory 并接受明确限制？（"单独建表"已被判定为假完成）
4. D2：订阅/事故前端是恢复旧 UI 归档，还是按新 UI 体系重写并接入真实端点？
5. D1：0044 账本登记是否在执行验证后纳入 Phase31？

## 5. 合规与门禁

| Gate | 结果 |
|---|---|
| 只读边界 | `PASS`（无源码/Migration/配置/DB 变更；未执行 Migration；未切模式；未动 `<BACKUP_ROOT>\CURRENT`） |
| 证据可核 | `PASS_WITH_GAPS`（GitHub main 不含 phase31 文件，全部交付为本地存在；业务树不在 GitHub main） |
| 五项决策 | 全部 `NOT_READY / BLOCKED / 待裁决` |
| `PHASE31_FINAL_RESULT` | `NOT_STARTED` |
| `COMMERCIAL_RELEASE` | `NOT_READY` |
