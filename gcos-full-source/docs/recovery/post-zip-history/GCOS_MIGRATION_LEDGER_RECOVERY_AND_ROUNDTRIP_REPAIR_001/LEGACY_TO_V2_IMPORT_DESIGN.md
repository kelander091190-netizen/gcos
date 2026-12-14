# Legacy → V2 受控状态导入设计

**任务：** `GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**状态：** `DESIGN ACCEPTED FOR EXECUTION`  

---

## 1. 目标

将恢复后目标库中 `public.gcos_migration_applied` 的 24 条真实 legacy UP 记录，受控导入 successor V2 的 `current_v2` 与 `applied_v2` 表，为后续 Ledger-driven `DOWN → UP` 生命周期验证提供合法起点。

不得把 Phase B 失败留下的 `0010 ATTEMPTING` 记录“改成功”；该现场已经通过逻辑转储独立保留，并在目标库恢复时被移除。

## 2. 唯一证据源

每条导入记录必须同时满足：

1. legacy 行存在，`migration_id` 唯一；
2. legacy 行 `direction = 'UP'`；
3. legacy 行 `transaction_result = 'COMMITTED'`；
4. legacy 行 `file_sha256` 与 successor registry 中该 `migration_id:UP` 的 `expected_sha256` 相等；
5. legacy 行 `file_rel` 与 registry 一致；
6. 工作区对应 SQL 文件真实存在且 SHA-256 与 registry 相等；
7. legacy 行 `applied_at`、`recorded_by`、`evidence_ref` 非空。

任何一项失败即 STOP，不导入、不补写、不猜测。

## 3. 状态映射语义

| 语义 | 映射 |
|---|---|
| `generation` | 每条 legacy 首次 UP 对应 `generation = 1`。没有 V2 生命周期前的重复方向，因此不生成 generation 0。 |
| `current_v2` | 每个 `migration_id` 一条 `direction='UP', generation=1` 的当前状态。 |
| `applied_v2` | 每个 `migration_id` 一条 `UP, generation=1` 历史行，保留 legacy 原始 `applied_at`、`recorded_by`、`evidence_ref`、`file_sha256`、`file_rel`。 |
| `attempt_v2` | **不创建任何行**。legacy 执行发生时 V2 attempt 审计不存在，补写 attempt 会伪造执行历史。 |
| `UNKNOWN` | 恢复后 V2 表为空，UNKNOWN 计数为 0。STOP 现场的 ATTEMPTING 只存在于独立转储中，不写入当前库。 |
| 后续 DOWN | 通过执行器真实执行，generation 变为 2，并生成真实 V2 attempt。 |
| 后续 UP | 通过执行器真实执行，generation 变为 3，并生成真实 V2 attempt。 |

## 4. 不使用内置 import 函数的原因

successor 控制文件提供 `gcos_migration_import_legacy_applied_v2(p_evidence_ref)`，但它会把所有行的 `applied_at` 写成导入时刻，并给所有行写入同一个 evidence_ref。为满足“不得伪造执行历史、每条记录由真实 legacy 证据支持”，本任务使用专用导入入口 `scripts/migration_ledger_legacy_import_v2.py`：

- 逐行读取 legacy 真实值；
- 保留原始 `applied_at`、`recorded_by`、`evidence_ref`；
- 只写 `current_v2` 与 `applied_v2`；
- 明确不写 `attempt_v2`；
- 在单个事务内完成，失败即回滚；
- 不修改 successor 控制文件、registry、冻结 Migration 或 legacy 历史。

## 5. 执行门禁

```text
GCOS_RECOVERY_IMPORT_AUTHORIZED=1
唯一目标库：gcos_mvp05_rt_down_test
V2 current/applied/attempt 导入前必须全为空
legacy 行数必须为 24
```

导入脚本只连接目标库，不连接生产环境、支付 Provider 或其他数据库。

## 6. 成功判定

```text
LEGACY_TO_V2_IMPORT: PASS
current_v2 = 24, all UP generation 1
applied_v2 = 24, all UP generation 1
attempt_v2 = 0
UNKNOWN = 0
legacy applied = 24, unchanged
registry_v2 = 48, unchanged
legacy→V2 evidence mapping SHA = <recorded in evidence>
```
