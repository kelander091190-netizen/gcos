# V2 状态扩展与基线恢复设计

**任务：** `GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001`  
**权威入口：** `scripts/migration_ledger_executor_v2.py --restore-baseline`  
**控制扩展：** `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql`

## 结论

```text
原 successor 控制文件：未修改
冻结 Migration：未修改
V2 current/direction 模型：未改动
新增 legal baseline state：APPLIED / SUPERSEDED / NOT_APPLIED / NOT_VERIFIED
0022 ATTEMPTING 恢复：正式函数 gcos_migration_attempt_abort_v2
基线恢复：正式函数 gcos_migration_baseline_restore_v2
直接 SQL 改写 attempt：禁止且未使用
```

## 1. 为什么需要扩展

原 V2 `current_v2` 只能表达 `UP` / `DOWN`，适合执行生命周期，但不能表达“注册存在、结构不存在、legacy 声称 COMMITTED”的历史事实。若继续把 24 行全部写为 `UP/generation 1`，后续 DOWN 会把账本谎言当成结构事实。

因此：

- `current_v2` 继续表示真实可生命周期迁移的当前方向；
- 新增 `gcos_migration_baseline_v2` 表达全部 24 项的证据状态；
- `NOT_APPLIED` 项不进入 `current_v2` / `applied_v2`；
- `NOT_VERIFIED` 项阻断生命周期；
- `SUPERSEDED` 项进入生命周期，但保留被覆盖说明。

## 2. 状态语义

| baseline state | current_v2 / applied_v2 | lifecycle 含义 |
|---|---|---|
| `APPLIED` | 写入 UP/generation 1 | 可 DOWN，可再次 UP |
| `SUPERSEDED` | 写入 UP/generation 1 | 可 DOWN；当前结构标记被后续 UP 覆盖，但 DOWN 逆序会恢复 |
| `NOT_APPLIED` | 不写入 | 不参与 DOWN；在 `all` scope 下可首次 UP |
| `NOT_VERIFIED` | 不写入 | 阻断所有生命周期操作，直到证据补齐 |

本次证据映射：

```text
APPLIED      = 16
SUPERSEDED   = 1  （0009，被 0010 覆盖）
NOT_APPLIED  = 7  （0016–0022）
NOT_VERIFIED = 0
lifecycle_applied = 17
```

## 3. 正式恢复机制

### 3.1 0022 的 ATTEMPTING

当前 attempt：

```text
attempt_id        = 1
migration_id      = 0022_bridge_quote_optional
direction         = DOWN
generation        = 2
attempt_status    = ATTEMPTING
transaction_result= UNKNOWN
```

不直接 UPDATE。通过：

```sql
public.gcos_migration_attempt_abort_v2(
  p_attempt_id,
  'FAILED',
  p_resolution_evidence,
  p_evidence_sha256
)
```

该函数据：

- 只接受 `ATTEMPTING`；
- 要求证据引用与 SHA-256；
- 检查不存在同 attempt 的 APPLIED 行；
- 写入 `FAILED` / `ROLLED_BACK`、resolved_by、resolved_at、evidence_sha256。

证据使用本轮冻结的 `PRE_FREEZE_STATE_20261202_172313.json` 及其 SHA。

### 3.2 基线恢复

通过：

```sql
public.gcos_migration_baseline_restore_v2(
  p_target_database,
  p_evidence_ref,
  p_evidence_sha256,
  p_state_json
)
```

该函数据：

1. 断言目标库等于 `current_database()`；
2. 断言 24 项状态 JSON、48 行 registry；
3. 断言没有 `UNKNOWN` 或 `ATTEMPTING` 阻塞；
4. 清空并重建 `current_v2`、`applied_v2`、`baseline_v2`；
5. 仅为 `APPLIED` / `SUPERSEDED` 写入 current/applied；
6. 不创建任何 attempt 行；
7. 写一条 baseline restore audit；
8. 再执行全局 UNKNOWN 断言。

## 4. 执行器约束

`--restore-baseline` 必须先通过：

- `GCOS_HISTORICAL_BASELINE_AUTHORIZED=1`
- 唯一目标库 `gcos_mvp05_rt_down_test`
- 创始人方案 4 聊天裁决登记文件
- 0001–0022 结构核对报告关键结论
- 状态载荷文件存在

`--apply DOWN` 默认 `scope=baseline`：

- 跳过 baseline `NOT_APPLIED` / `NOT_VERIFIED`；
- 对生命周期已应用项执行严格逆序 DOWN；
- 跳过当前已处于目标方向的项。

`--apply UP` 默认 `scope=baseline`：

- 只恢复生命周期已应用项；
- 不把 0016–0022 的首次 UP 混入本轮生命周期验证；
- 如需首次 UP，必须显式 `scope=all` 并单独报告。

## 5. 离线验证

```text
python -m unittest discover -s scripts -p test_migration_ledger_successor.py
Ran 22 tests
OK
```

新增测试覆盖：

- 扩展 SQL 仅含 successor V2 对象；
- `NOT_APPLIED` / `NOT_VERIFIED` 合法表达；
- 方案 4 证据门禁；
- 无 env 时 restore 在连接数据库前拒绝；
- Phase B 原有门禁仍有效。
