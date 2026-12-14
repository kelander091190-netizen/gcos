# Financial Ledger PG16 备份与恢复证据

证据文件：

- `BACKUP_RECOVERY_VERIFY.js`
- `BACKUP_RECOVERY_VERIFY.json`
- `BACKUP_PRETEST.dump`

执行环境：

```text
container=gcos-mvp05-s2-pg16-test
source_database=gcos_fl_pg16_rt_001
restore_database=gcos_fl_pg16_restore_check
admin_user=gcos_test_admin
```

## 1. 备份策略

本轮备份脚本已改为**每次从当前目标库重新生成逻辑 dump**，避免旧快照被误当作最终证据：

```js
pg_dump -U gcos_test_admin -Fc -d gcos_fl_pg16_rt_001 \
  -f /tmp/gcos_fl_pg16_rt_001_pretest.dump
```

随后通过 `docker cp` 将 dump 拉回证据目录，并计算 SHA-256。备份发生在：

- 0024 最终 SQL 修复之后；
- 目标库 reset 与重建之后；
- adapter 修复与重新编译之后；
- PG16 核心测试与支付到 Ledger E2E 之后。

## 2. 备份产物

```json
{
  "dump_created_from_current_db": true,
  "path": "docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_PG16_RUNTIME_VALIDATION_001/BACKUP_PRETEST.dump",
  "bytes": 685537,
  "sha256": "2871063f23a8bed50a43330bd77e7e195b958fc97e4ea1fbf5a3254778b8e8a9"
}
```

## 3. 恢复验证

恢复流程：

1. 确认 `gcos_fl_pg16_restore_check` 不存在。
2. `CREATE DATABASE gcos_fl_pg16_restore_check OWNER gcos_test_admin`。
3. `pg_restore -U gcos_test_admin -d gcos_fl_pg16_restore_check <dump>`。
4. 连接恢复库做身份与对象断言。
5. 确认无活动连接后 `DROP DATABASE gcos_fl_pg16_restore_check`。

结果：

```json
{
  "status": "PASS",
  "pg_restore": true,
  "identity": {
    "db": "gcos_fl_pg16_restore_check",
    "db_user": "gcos_test_admin",
    "server_version": "16.6 (Debian 16.6-1.pgdg120+1)"
  },
  "restored_objects": {
    "registry": 52,
    "current": 26,
    "financial_event": true,
    "provider_event_inbox": true,
    "accounts": 15,
    "mappings": 6
  },
  "restore_db_dropped": true
}
```

## 4. 结论

```text
BACKUP AND RECOVERY VERIFICATION: PASS
```

恢复库已删除；目标库 `gcos_fl_pg16_rt_001` 未被恢复流程修改。历史库 `gcos_mvp05_rt_down_test` 未参与本轮备份恢复。

本结论仅适用于隔离测试库的逻辑备份与恢复，不代表生产备份策略、RPO/RTO 或灾难恢复演练已获批准。
