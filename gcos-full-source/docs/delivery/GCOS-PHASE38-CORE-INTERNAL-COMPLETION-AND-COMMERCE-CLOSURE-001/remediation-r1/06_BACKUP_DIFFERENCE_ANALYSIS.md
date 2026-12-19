# 06 — CURRENT 备份差异分析

## 结论

**BACKUP_INTEGRITY：PARTIAL**

`I:\GCOS\CURRENT` 的文件数量差异主要由**统计口径与排除规则不同**造成，不能仅凭 265,823 vs 68,595 判定备份损坏。但只读校验同时发现 manifest SHA 不一致、key hash 与 restore sample 失败，因此 CURRENT **不能证明可恢复**，本轮未删除、清理、覆盖或重建 CURRENT。

在源码修改前，已在 `I:\GCOS_R1_SAFETY_20261219D` 创建独立安全备份并通过完整 verify，见 `evidence/backup_safety_verify_D.log`。

## 数量口径

| 项目 | 数量 | 说明 |
|---|---:|---|
| CURRENT raw 文件总数 | 265,823 | 文件系统物理文件，包含可再生目录 |
| CURRENT_HASH_MANIFEST 记录数 | 68,595 | 纳入备份口径 |
| SOURCE_HASH_MANIFEST 记录数 | 68,595 | 与 CURRENT manifest 行数一致 |
| EXCLUSION_MANIFEST 记录数 | 41,648 | 明确排除的文件 |
| included 匹配 | 68,595 | manifest 中文件在 CURRENT 均存在 |
| exclusion 匹配 | 39,126 | 按排除规则命中 |
| uncovered | 158,102 | 既不在 included 也不在 exclusion |
| ├ node_modules | 157,338 | 可再生依赖，未纳入清单口径 |
| ├ dist/build | 642 | 可再生构建产物 |
| └ source-like 未记录 | 122 | 真实清单遗漏 |
| 符号链接 | 0 | 未发现 |
| manifest 文件在磁盘缺失 | 0 | 无缺失 |

## 哈希与恢复校验

权威只读 verify：`evidence/backup_verify_CURRENT_READONLY.log`

```json
{
  "status": "FAIL",
  "manifestRows": 68595,
  "actualFilesInCurrent": 265823,
  "keyHash": "42/44",
  "restoreSample": "34/35",
  "manifest_sha_pass": false,
  "count_matches": false,
  "bytes_matches": false,
  "key_hash_all_pass": false,
  "restore_sample_35_35": false,
  "metadata_matches": false
}
```

详细诊断：

- manifest SHA mismatch：164 条，包含 `.env.example` 与大量 `apps\api\dist\...`。
- 磁盘缺失：0。
- key hash 失败 2 个：
  - `apps\api\src\common\api-error.ts`
  - `apps\api\src\platform\platform.guard.ts`
  - 两者均为源文件新于 CURRENT。
- restore sample：34/35。
- `ROLLING_SYNC_LOG.ndjson` 中存在 `2026-12-18T11:22:41+08:00` 的 `INCREMENTAL_SYNC_FAILED_ROLLED_BACK`，原因为文件大小竞态：
  `04_IMPLEMENTATION_REPORT.md: expected=562 actual=3441`。

122 个 source-like 未记录文件清单见 `evidence/current_source_like_uncovered.log`。它们均存在于 E: 权威源与 CURRENT 物理目录，但不在 SOURCE/CURRENT manifest 中，属于真实清单遗漏。

## 差异原因分类

- **统计范围不同**：manifest 只记录纳入备份的源码 / 配置；raw 统计包含 node_modules、dist、缓存。
- **文件过滤规则不同**：`excludeDirsPrefix` / `excludeDirsExact` / `excludeFilesPatterns` 未覆盖部分可再生目录，导致大量文件落在 uncovered。
- **生成清单时发生中断**：滚动日志证明曾有 incremental sync 因竞态回滚。
- **备份后新增文件**：2 个 key 文件在源端更新，CURRENT 未同步。
- **清单未覆盖目录**：122 个 source-like 文件未进入 manifest。
- **文件缺失**：未发现 manifest 文件在磁盘缺失。
- **重复文件**：manifest 行唯一性检查未发现重复；raw 层同名文件未作为备份实体处理。
- **符号链接**：0。

## 风险等级

**高风险（恢复点不可证明）**。虽然大多数差异是可再生文件，但 key hash、restore sample 与 164 条 SHA mismatch 使 CURRENT 无法通过权威恢复校验。

## 推荐修复方案

1. 保持 `I:\GCOS\CURRENT` 原样只读保留，不删除、不清理、不覆盖。
2. 使用已验证的安全备份 `I:\GCOS_R1_SAFETY_20261219D` 作为本轮源码修改前恢复点。
3. 在获得明确授权后，由维护窗口使用权威 `gcos_rolling_sync.py` 与收紧后的排除规则重建唯一 CURRENT 恢复点；重建前后均执行完整 verify，并要求 key 44/44、restore sample 35/35、count/bytes/metadata 全 PASS。
4. 将 122 个遗漏 source-like 文件纳入扫描口径复核，确认是否应纳入 manifest；不得手工拼接 manifest。
5. 本轮没有更新 CURRENT，也没有声明 CURRENT 已修复。

## 证据文件

- `evidence/backup_verify_CURRENT_READONLY.log`
- `evidence/current_source_like_uncovered.log`
- `evidence/backup_safety_bootstrap_D.log`
- `evidence/backup_safety_verify_D.log`
