# C3 目标库逻辑备份与恢复验证

**时间：** 2026-12-02 16:32:57–16:32:59 GMT+8  
**目标库：** `gcos_mvp05_rt_down_test`  
**容器：** `gcos-mvp05-s2-pg16-test`  
**结论：** `C3: PASS`

---

## 1. 执行结果

```text
pg_dump -Fc -U gcos_test_admin -d gcos_mvp05_rt_down_test：EXIT 0
docker cp 至宿主：EXIT 0
备份文件：backups/PHASE_B_PRE_ROUNDTRIP_20261202_163257.dump
字节数：244910
SHA-256：8a8bd16965dd0773241580664ab4c41c41db5ae9d1faddc8eb4516192e96ba13
cksum：112811139 244910
pg_restore --list：EXIT 0，448 行
pg_restore --schema-only：EXIT 0，生成 5108 行 SQL
```

备份可读、归档结构有效、恢复导出 SQL 成功，满足执行前恢复能力验证。

## 2. 前两次失败记录

```text
尝试 1：Git Bash 将容器内 /tmp 路径转换为 Windows 临时路径，pg_dump 未连接数据库，EXIT 1。
尝试 2：容器内 postgres 角色不存在，pg_dump 未连接数据库，EXIT 1。
```

两次均生成 0 字节无效文件，仅作为失败证据保留，不作为有效备份使用。第三次使用已授权的 `gcos_test_admin` 角色完成。

## 3. 证据文件

```text
backups/C3_LOGICAL_BACKUP_20261202_163234.log
backups/C3_LOGICAL_BACKUP_RETRY_20261202_163246.log
backups/C3_LOGICAL_BACKUP_RETRY2_20261202_163257.log
backups/PHASE_B_PRE_RESTORE_LIST_20261202_163257.txt
backups/PHASE_B_PRE_ROUNDTRIP_20261202_163257.dump
```
