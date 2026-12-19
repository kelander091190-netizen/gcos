# 备份与恢复证据

## 实施前代码变更备份

```
backup_id:      GCOS_BACKUP_20261208_151059
path:           <BACKUP_ROOT>\GCOS_BACKUP_20261208_151059
trigger:        CODE_CHANGE
code_change:    Remove demo accounts and preview demo data from authoritative workspace
non_destructive:true
prune_delete:   false / PRUNE_SKIPPED
file_count:     41,803
total_bytes:    5,751,564,723
verification:   PASS
crc:            PASS
restore_sample: 12/12 verified, 0 mismatches
current:        GCOS_BACKUP_20261208_151059
```

该备份覆盖"演示账号清理"这一真实代码变更。

## 收尾代码变更备份

```
backup_id:      GCOS_BACKUP_20261208_162149
path:           <BACKUP_ROOT>\GCOS_BACKUP_20261208_162149
trigger:        CODE_CHANGE
code_change:    Usability remediation: unified API error layer, async states, dual console IA/RBAC, worker outbox fail-closed, E2E+responsive
non_destructive:true / PRUNE_SKIPPED
file_count:     42,007
total_bytes:    5,791,091,781
verification:   PASS
crc:            PASS
restore_sample: 12/12 verified, 0 mismatches
current:        GCOS_BACKUP_20261208_162149
```

该备份覆盖本轮全部可用性整改源码变更与交付文档；CURRENT 已指向它。

## 恢复方式

`<BACKUP_ROOT>\GCOS_BACKUP_20261208_151059\restore_instructions` 提供恢复步骤；恢复样本已通过确定性等距抽样 + 关键文件逐文件 SHA-256 复核。

## 如实披露

`missing_files` 含历史源 `<USER_HOME>\Downloads\GCOS-Win11一键启动包`（当前实际参考为桌面同名文件夹），不影响权威工作区恢复。历史备份为不可变快照，其中旧代码含演示账号痕迹；如用户要求彻底清除历史备份中的这些痕迹，需单独授权（备份完整性/恢复能力权衡）。

## 约定

- 正式工作区 `E:/.../GCOS_WORKSPACE_20261127` 为唯一权威源；I 盘备份不得反向覆盖。
- 真实代码变更 → 新建完整备份（--code-change --no-prune + CRC/恢复样本）；仅产出物增减 → 增量同步最新备份产出物。
