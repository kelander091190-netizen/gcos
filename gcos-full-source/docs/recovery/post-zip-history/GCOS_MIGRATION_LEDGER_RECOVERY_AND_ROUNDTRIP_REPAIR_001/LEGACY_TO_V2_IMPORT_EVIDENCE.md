# Legacy → V2 受控导入证据

**任务：** `GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**结论：** `LEGACY_TO_V2_IMPORT: PASS`  

---

## 1. 执行入口与门禁

```text
入口：scripts/migration_ledger_legacy_import_v2.py
授权环境变量：GCOS_RECOVERY_IMPORT_AUTHORIZED=1
目标库：gcos_mvp05_rt_down_test
实时身份：current_database=gcos_mvp05_rt_down_test, current_user=gcos_test_admin
```

导入前 V2 四张表全部不存在；legacy `public.gcos_migration_applied` 有 24 行，全部为 `UP/COMMITTED`。导入脚本逐行校验 registry、文件 SHA、原始 `applied_at`、`recorded_by`、`evidence_ref` 后，在单一事务内写入 V2 current/applied。

## 2. 逐行证据

24 条 legacy 行全部通过以下校验：

```text
legacy direction = UP
legacy transaction_result = COMMITTED
legacy file_sha256 = registry expected_sha256
legacy file_rel = registry file_rel
workspace SQL file SHA = registry expected_sha256
legacy applied_at / recorded_by / evidence_ref 非空
mismatches = 0
```

逐行映射见 `LEGACY_TO_V2_IMPORT_MAPPING.json`，执行日志见 `LEGACY_TO_V2_IMPORT.log`。

## 3. 状态映射

```text
current_v2: 24 行，全部 UP / generation=1
applied_v2: 24 行，全部 UP / generation=1
attempt_v2: 0 行
UNKNOWN: 0
legacy applied: 24 行，未改写
registry_v2: 48 行，未改写
```

导入保留 legacy 原始 `applied_at`、`recorded_by`、`evidence_ref`。没有为 legacy 历史补写任何 attempt 行，也没有把 Phase B 的 0010 ATTEMPTING 记录改成成功；该现场只存在于 `PRE_RECOVERY_STOP_STATE_20261202_1653.dump`。

## 4. 导入后复核

`POST_IMPORT_VERIFICATION.json`：

```text
status = POST_IMPORT_VERIFICATION_PASS
current_vs_legacy_mismatches = []
applied_v2 generation=1 count=24
current_v2 direction=UP count=24
attempt_v2 = 0
```

## 5. 判定

```text
LEGACY HISTORY: PRESERVED
V2 START STATE: VALID — 24 UP generation=1
ATTEMPT FABRICATION: NONE
UNKNOWN: NONE
READY FOR LEDGER-DRIVEN DOWN → UP VALIDATION
```

---

## 6. 后续发现（重要）

后续 DOWN 第一步暴露：恢复基线虽含 legacy 0016–0022 的账本行，但实际 schema 缺少这些 migration 对应对象。因此本导入结果只证明“按 legacy 账本真实行完成了受控状态导入”，**不证明**这些 24 个 UP 状态均具有对应 schema 对象。

生命周期验证已按硬性停止条件终止，见 `RECOVERY_AND_ROUNDTRIP_STOP_RECORD_20261202_1658.md`。本文件不撤销导入事实，也不把导入后的状态描述为可用于 DOWN → UP。
