# 备份与回滚报告
<AUTHORITY_WORKSPACE>=唯一权威工作区; <BACKUP_ROOT>=I盘滚动备份根目录(GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004)。

## 本轮是否建立新备份
按 §2.4「只有实际代码发生变更时才建立新正式完整备份」。本轮**确实改动了业务源码**（4 个文件）。但执行前 pre-flight 发现 CURRENT 备份存在历史遗留不一致，且上一轮 `_sync_backup.py` 后台任务失败（详见下），在未获授权修复该备份前，本轮**不擅自覆盖/重建 CURRENT**，原因与风险如下。

## 备份现状（pre-flight 实测，2026-12-19）
- `<BACKUP_ROOT>/CURRENT` 实际文件数：265,823
- `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` / `CURRENT_HASH_MANIFEST.tsv`：各 68,595 行，两者逐字一致（hash 18de4ff1…）
- `BACKUP_METADATA.json`：lastUpdatedAt 2026-12-19T05:27:24+08:00，includedFiles 68,595，keyHash 44/0，restore 35/0
- 差异来源：上一轮遗留后台同步任务 `lDbdPX` 在 `node_modules/.pnpm/.../buyer-migrations.static.test.js` 因 SHA 竞态失败（源文件在扫描期间被重新生成，mtime 09:32），在写清单前即中止，导致 CURRENT 含约 197,228 个清单未覆盖文件（多为 .venvs/.pyc 与 node_modules 产物）。

## 关键事实
- **没有丢数据**：清单中 68,595 项在 CURRENT 中全部存在；失败仅发生在"新增文件"拷贝后的 SHA 复核。
- 失败文件当前源与备份 SHA 一致（9e184427…）。
- 两份清单仍互相一致，与最后成功同步记录吻合。

## 本轮决定与请求
- 本轮**未执行**备份同步/重建（避免用不一致状态覆盖，也避免 4 小时重型作业未经授权运行）。
- 需授权：(a) 重新完整跑一次 `_sync_backup.py` 对齐清单/元数据；(b) 给脚本增加"拷贝前重读源哈希"以消除竞态；(c) 视情况清理 CURRENT 中清单外的临时产物（no-prune 策略下需单独决策）。
- 在授权前，备份完整性结论标记为 **PASS_WITH_GAPS**。

## 回滚方式（本轮代码改动）
本轮 4 个文件改动可通过 `git revert <本轮commit>` 完整回退；无迁移、无生产数据变更，回滚无数据风险。
