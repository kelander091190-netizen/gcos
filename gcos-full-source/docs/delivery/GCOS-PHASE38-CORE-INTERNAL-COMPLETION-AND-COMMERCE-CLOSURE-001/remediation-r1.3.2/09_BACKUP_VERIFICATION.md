# 09 — 备份验证（源码修改前硬门）

## 1. 安全门要求

任务书要求：源码修改前必须创建独立安全备份，完成文件数量/字节数/哈希/密钥/恢复抽样核验，独立 verify 必须 PASS，失败立即停止，禁止清理/删除/覆盖 CURRENT 与历史备份。

## 2. 执行结果

### 2.1 第一次备份失败（保留证据）

- 配置：`rolling_config_R1_3_2_SAFETY_E.json`，root `I:/GCOS_R1_3_2_SAFETY_20261220E`
- 失败原因：日志写在 sourceRoot 内，备份扫描时日志文件大小变化导致 size mismatch。
- 证据：`evidence/backup_bootstrap_r1_3_2_attempt1_FAILED.log`
- 处理：立即停止，保留失败证据，不清理、不删除、不覆盖失败的 CURRENT。

### 2.2 第二次备份成功（配置 F）

- 配置：`rolling_config_R1_3_2_SAFETY_F.json`
  - `backupRoot`: `I:/GCOS_R1_3_2_SAFETY_20261220F`
  - `logDir`: `E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM/R1_3_2_SAFETY_BACKUP_20261220F`（移出 sourceRoot）
- Bootstrap 日志：`evidence/backup_bootstrap_r1_3_2_F.log`
- Bootstrap 结果 JSON：`evidence/backup_bootstrap_r1_3_2_F_result.json`
- 独立 Verify 日志：`evidence/backup_verify_r1_3_2_F.log`

关键结果：

```json
{
  "status": "PASS",
  "manifestRows": 34692,
  "actualFilesInCurrent": 34692,
  "actualBytesInCurrent": 2416846070,
  "keyHash": "44/44",
  "restoreSample": "35/35",
  "manifestHash": "8fcf16bbc14aa32c97f326d8ccf479eed4105c161ea83a5b2265c3beb7e64f03"
}
```

Bootstrap 同为 PASS：includedFiles 34692、includedBytes 2416846070、keyHash 44/44、restoreSample 35/35、mismatches 0。

## 3. 结论

Bootstrap 与独立 Verify 均 PASS 后才开始源码修改，满足硬门要求。失败备份（E）的证据与目录保留，未做任何清理或覆盖。
