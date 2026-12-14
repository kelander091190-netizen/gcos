# 恢复前备份与现场验证

**任务：** `GCOS-MIGRATION-LEDGER-RECOVERY-AND-ROUNDTRIP-REPAIR-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**验证时间：** 2026-12-02 16:53–16:57 GMT+8  
**结论：** `RECOVERY BASELINE: VERIFIED`  

---

## 1. 执行前逻辑备份（恢复源）

```text
路径：docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_ROUNDTRIP_PHASE_B_EXECUTION_001/backups/PHASE_B_PRE_ROUNDTRIP_20261202_163257.dump
字节数：244910
SHA-256：8a8bd16965dd0773241580664ab4c41c41db5ae9d1faddc8eb4516192e96ba13
cksum：112811139 244910
pg_restore --list：EXIT=0，448 行
pg_restore --schema-only -f -：EXIT=0，5108 行
```

该备份由 Phase B 执行前 C3 步骤生成，已确认可读、可列出归档目录、可导出完整 schema。恢复前再次核验 SHA 与 CRC 均未变化。

## 2. 当前停止现场（恢复前状态）

```text
数据库：gcos_mvp05_rt_down_test
角色：gcos_test_admin
库 owner：gcos_test_admin
Docker 容器：gcos-mvp05-s2-pg16-test
目标库活动连接：0（恢复前查询仅自身会话已断开）
```

V2/legacy 账本计数：

```text
gcos_migration_registry_v2 = 48
gcos_migration_current_v2  = 9
gcos_migration_applied_v2  = 9
gcos_migration_attempt_v2  = 10
gcos_migration_applied     = 24
```

attempt 状态：

```text
SUCCEEDED  = 9
ATTEMPTING = 1
UNKNOWN    = 0
FAILED     = 0
```

唯一未关闭 attempt：

```text
attempt_id        = 10
migration_id      = 0010_platform_owner_audit_identity
direction         = UP
generation        = 1
attempt_status    = ATTEMPTING
transaction_result= UNKNOWN
started_at        = 2026-12-02 08:38:23.280932+00:00
finished_at       = NULL
```

机读证据：`PRE_RECOVERY_VERIFICATION.json`。

## 3. 恢复前现场转储

为避免丢弃 STOP 现场，在恢复前对当前库另做一次非破坏性逻辑转储：

```text
路径：backups/PRE_RECOVERY_STOP_STATE_20261202_1653.dump
字节数：300374
SHA-256：80ab81da2a5a1c359397f99cdc26b91c21ca8f41411ff17a8539ce9483820e07
cksum：1799145513 300374
pg_restore --list：EXIT=0，493 行
pg_restore --schema-only -f -：EXIT=0，6128 行
```

机读证据：`PRE_RECOVERY_STOP_STATE_DUMP.json`。该转储仅用于保留 0010 ATTEMPTING 现场，不用于恢复。

## 4. 执行角色权限

```text
current_user = gcos_test_admin
rolsuper     = true
rolcreatedb  = true
rolbypassrls = true
```

具备在隔离实例内重建目标库并恢复的权限；未连接生产环境、未切换数据库。
