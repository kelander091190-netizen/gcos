# C4 T0 数据库现状只读检查

**时间：** 2026-12-02 16:34:28 GMT+8  
**目标库：** `gcos_mvp05_rt_down_test`  
**结论：** `C4: PASS`

---

## 1. 静态注册与文件完整性

```text
successor registry rows：48
migration ids：24
0001–0022 对应文件 SHA-256 mismatch：0
```

## 2. 数据库 V2 状态

```text
gcos_migration_registry_v2：不存在
gcos_migration_current_v2：不存在
gcos_migration_applied_v2：不存在
gcos_migration_attempt_v2：不存在
gcos_migration_assert_no_unknown_attempt_v2()：不存在
```

V2 账本将在首次 apply 时由唯一权威 successor 控制文件安装并 seed；当前无 V2 的 UNKNOWN / ATTEMPTING / FAILED / ATTEMPTING transaction 状态，因此不存在全局阻断状态。

## 3. 旧账本与冲突判定

```text
public.gcos_migration_applied：存在
行数：24
方向：全部 UP
transaction_result：COMMITTED
evidence_ref：RT-INTEGRATION-001:...:UP
```

旧账本是最早运行态集成留下的历史记录，不是 successor V2 状态。执行器不会读取、删除或改写旧账本。0001 等 UP 文件明确标注幂等并采用 `IF NOT EXISTS` 结构，因此从 V2 空状态执行 UP 不会因既有对象而伪造状态或重写历史。

## 4. 判定

```text
未解决 V2 状态：0（V2 表尚不存在）
旧 APPLIED DOWN 状态：0
文件 SHA 冲突：0
目标库身份：C1 PASS
逻辑备份与恢复验证：C3 PASS
C4: PASS
```

详细机读证据见 `C4_T0_STATE_20261202.json`。
