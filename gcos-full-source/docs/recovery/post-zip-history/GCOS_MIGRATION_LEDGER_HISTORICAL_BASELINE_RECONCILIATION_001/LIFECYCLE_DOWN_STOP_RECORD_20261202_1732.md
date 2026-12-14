# DOWN → UP 生命周期停止记录 — 2026-12-02 17:32 GMT+8

**任务：** `GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-RECONCILIATION-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**执行范围：** `baseline`，即 17 项 lifecycle-applied migration  
**结论：**

```text
V2 HISTORICAL BASELINE RESTORE: PASS
BASELINE VERIFY: PASS
DOWN PHASE: STOPPED AT 0013_quote_fee:DOWN
UP AFTER DOWN: NOT EXECUTED
RETRY: NOT ATTEMPTED
DIRECT LEDGER SQL: NOT USED
FROZEN MIGRATION: NOT MODIFIED
DATABASE SWITCH: NOT PERFORMED
COMMERCIAL RELEASE: NOT READY
```

## 1. 已成功完成的 DOWN 步骤

严格逆序中先跳过 7 项 baseline `NOT_APPLIED`：

```text
0022 / 0021 / 0020 / 0019 / 0018 / 0017 / 0016  — SKIP_BASELINE_NOT_APPLIED
```

随后成功：

```text
0015_security_definer_owner_hardening:DOWN  — MANUAL_0015_DOWN_NOOP_CONFIRMED
0014_cart:DOWN
0014a_cart_guard_fix:DOWN
0013_quote_access_write.patch:DOWN
```

## 2. 失败点

执行：

```text
0013_quote_fee:DOWN
```

错误：

```text
psycopg2.errors.DependentObjectsStillExist:
role "gcos_s1_owner" cannot be dropped because some objects depend on it
DETAIL: privileges for schema public
        24 objects in database gcos_mvp05_s2_test
        30 objects in database gcos_mvp05_rt_test
```

冻结的 `0013_quote_fee.down.sql` 第 46 行包含：

```sql
DROP ROLE IF EXISTS gcos_s1_owner;
```

`gcos_s1_owner` 是 PostgreSQL cluster-wide role，不是单数据库对象。只读 `pg_shdepend` 核验确认该角色在其他数据库仍有依赖：

| database | class | count |
|---|---|---:|
| gcos_mvp05_rt_test | pg_class | 13 |
| gcos_mvp05_rt_test | pg_namespace | 1 |
| gcos_mvp05_rt_test | pg_proc | 16 |
| gcos_mvp05_s2_test | pg_class | 12 |
| gcos_mvp05_s2_test | pg_namespace | 1 |
| gcos_mvp05_s2_test | pg_proc | 11 |

因此在本目标库执行冻结 DOWN 的 `DROP ROLE` 会破坏其他隔离库的角色依赖。按任务规则属于真实安全/结构阻断，不重试、不绕过。

## 3. 停止时账本状态

```text
registry_v2   = 48
current_v2    = 17
applied_v2    = 21
attempt_v2    = 6
legacy_applied= 24

attempts:
  1  0022_bridge_quote_optional:DOWN       FAILED      （正式恢复）
  2  0015_security_definer_owner_hardening:DOWN SUCCEEDED
  3  0014_cart:DOWN                        SUCCEEDED
  4  0014a_cart_guard_fix:DOWN             SUCCEEDED
  5  0013_quote_access_write.patch:DOWN    SUCCEEDED
  6  0013_quote_fee:DOWN                   ATTEMPTING  ← 当前失败点
```

当前 `0013_quote_fee:DOWN` 的 `ATTEMPTING` 未被直接改写。后续恢复必须走正式机制。

## 4. 现场保留

```text
backups/LIFECYCLE_DOWN_FAILURE_20261202_1732.dump
SHA-256  = bd03e6d57b4b504370599cdba1508a25aecb1daa541867b80a1e25a04b1d633d
cksum    = 3965423380 294201
pg_restore --list EXIT = 0 / 472 lines

LIFECYCLE_DOWN_FAILURE_STATE_20261202_1732.json
SHA-256  = 24c7a6f27d2c57b3b84df02d5502721de506c937896fb6a2b886aae3626299ea

LIFECYCLE_DOWN_EXECUTION.log
SHA-256  = 22f09061b922f2bcd664000e670733b626530430322b7121119cb325ef871ac1
```

恢复点：

```text
backups/PRE_LIFECYCLE_BASELINE_20261202_1732.dump
SHA-256 = 7e871e0626d7b05710aaae7097ca3b2adb64cade683ccd785148a766956bf96d
```

## 5. 禁止事项履行

- 未重试 DOWN；
- 未执行 UP；
- 未删除 cluster-wide role；
- 未连接或修改其他数据库；
- 未修改冻结 Migration；
- 未直接 UPDATE attempt / current / applied；
- 未切换数据库；
- 未把部分 DOWN 报告为完成。

## 6. 需要创始人裁决

可选项：

1. **授权正式人工路径**：比照 0015，针对 `0013_quote_fee:DOWN` 的 cluster-wide `DROP ROLE` 建立人工 no-op 确认与证据门控，冻结 SQL 不改；
2. **恢复并停止**：从 `PRE_LIFECYCLE_BASELINE_20261202_1732.dump` 恢复基线，本轮不再做 DOWN → UP；
3. **提供专属隔离集群**：在无其他数据库依赖该角色的独立 PostgreSQL 实例中重做本轮测试。

在裁决前不得继续。
