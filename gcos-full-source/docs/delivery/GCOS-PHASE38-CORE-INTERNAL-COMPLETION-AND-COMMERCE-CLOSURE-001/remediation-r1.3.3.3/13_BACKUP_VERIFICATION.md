# R1.3.3.3 — 修改前安全备份验证

## 1. 备份门禁（源码修改前，硬门）

按 no-prune 规则，沿用 R1.3.3.2 的 M 配置生成 N 轮配置（新 backupRoot、外置日志），
并把本轮关键文件加入 keyFiles。

- 配置：`GCOS_BACKUP_SYSTEM/rolling_config_R1_3_3_3_SAFETY_N.json`
- backupRoot：`I:/GCOS_R1_3_3_3_SAFETY_20261220N`
- 日志外置：`/tmp/gcos_r1_staging/backup_bootstrap_r1_3_3_3_N.log`（避免日志写入备份源目录导致 size mismatch）

## 2. Bootstrap 结果（PASS）

`evidence/backup_bootstrap_r1_3_3_3_N.log`：
- `status = PASS`
- includedFiles / copiedFiles = **34,858**
- includedBytes / copiedBytes = **2,420,251,157**（约 2.42 GB）
- key hash = **64/64 PASS**
- restore sample = **35/35 PASS**（fail=0）
- post-publish verify：manifest PASS，checked=34,858，mismatches=0，actual=34,858，single CURRENT PASS，unexpected=[]
- 单 CURRENT，无异常目录/文件

## 3. 独立 Verify 结果（PASS）

`evidence/backup_verify_r1_3_3_3_N.log`：
- `status = PASS`
- `manifest_sha_pass = true`
- `key_hash_all_pass = true`
- 独立扫描确认 34,858 文件 / 2,420,251,157 字节与清单一致

## 4. 关键文件完整性

keyFiles 覆盖本轮重点：`buyer-assertion.ts`、`ops-context.ts`、
`postgres-ops-read.store.ts`、`postgres-ops-repositories.ts`、
`0077_*.sql`（up + down）、R1.3.3.2 攻击测试与服务读取测试、迁移演练脚本。
64/64 key hash PASS 证明这些文件在备份中逐字节一致、可读取。

## 5. 结论

备份 Bootstrap 与独立 Verify **均 PASS**，满足"源码修改前必须完成备份门禁"的硬要求；
no-prune 保留全部历史备份（L/M/N 轮均保留）。
