# Phase 8 — Migration 0032 数据安全与回滚保护报告

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream D
证据：`runtime/P8_D_MIGRATION32.evidence.json`、`runtime/P8_D_MIGRATION32_PRE_DOWN.dump`
结论：`MIGRATION_0032_DATA_SAFETY: PASS`

## 1. 测试环境

| 项 | 值 |
|---|---|
| 容器 | `gcos-mvp05-s2-pg16-test` |
| 模板库 | `gcos_phase3_runtime_integration_001`（0031 时代结构） |
| 专用库 | `gcos_phase8_migration32_safety_001` |
| 冻结 migration | 0030/0031/0032 业务语义均未修改 |

## 2. 执行步骤

| 步骤 | 动作 | 结果 | 证据 |
|---|---|---|---|
| D-01 | 从模板创建隔离库，确认 0032 表不存在 | PASS | 数据库创建成功 |
| D-02 | 执行 0032 Up | PASS | 5 张目标表存在：`ops_dispute`、`ops_ticket`、`ops_audit_entry`、`account_lifecycle`、`account_lifecycle_audit` |
| D-03 | 写入 synthetic fixture，执行 `pg_dump` | PASS | dispute=1、lifecycle=1；生成 `P8_D_MIGRATION32_PRE_DOWN.dump` |
| D-04 | 在非空库执行 0032 Down | PASS | 目标表 count=0；确认 Down 为破坏性操作 |
| D-05 | 再次 0032 Up + `pg_restore --data-only` | PASS | dispute=1、lifecycle=1 恢复成功 |

## 3. 关键结论

- 0032 Down **对非空 Phase 7 表是破坏性的**：Down 前必须先做逻辑备份。本阶段以真实 `pg_dump` / `pg_restore` 验证了恢复路径。
- `pg_restore` 在 MSYS 环境需要 `MSYS_NO_PATHCONV=1`，否则路径被转换为 `C:/Users/ADMINI~1/...` 导致文件打不开；这是工具链路径转换问题，不是 migration 缺陷。
- 仅在隔离库执行；未在权威库或生产库做 Down。
- 恢复的数据为 synthetic fixture，不包含真实身份资料或真实资金数据。

## 4. 边界

- 本阶段验证的是 0032 的数据安全与回滚保护，不重新授权 0032 的在线数据迁移。
- Phase 7 的 34 文件 migration-ledger 校验继续 PASS；本阶段未新增 migration 文件。
- 未修改 0030/0031/0032 的业务语义，也没有把 Down 的破坏性隐藏成"安全可逆"。

## 5. 结论

```text
MIGRATION_0032_UP: PASS
MIGRATION_0032_DOWN: DESTRUCTIVE_CONFIRMED
MIGRATION_0032_RECOVERY: PASS
MIGRATION_0032_DATA_SAFETY: PASS
```
