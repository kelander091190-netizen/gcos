# 25 最终单份滚动备份验证报告

TASK_ID：`GCOS-PHASE30-FINAL-INTERACTION-CLOSURE-004`

## 1. 备份参数

| 项 | 值 |
|---|---|
| 权威源 | `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` |
| 唯一恢复点 | `I:\GCOS\CURRENT` |
| retention | 1 |
| 模式 | `RUNNABLE_RECOVERY_MIRROR` |
| 隐藏工作副本 | `I:\GCOS\.CURRENT_STAGING`（不是恢复点） |
| 更新日志 | `I:\GCOS\UPDATE_CURRENT.log`、`I:\GCOS\UPDATE_CURRENT_AUDIT004.log` |

更新前 `I:\GCOS\CURRENT` 存在且上一轮恢复抽样为 26/26 PASS；更新使用隐藏 staging 与原子改名，失败路径保留旧 CURRENT；未创建历史备份堆栈。

## 2. 更新结果

| 项 | 值 |
|---|---|
| BACKUP_RESULT | SUCCESS |
| lastUpdatedAt | `2026-12-13T03:49:10.7540189+08:00` |
| includedFiles | 57,722 |
| includedBytes | 908,208,572 |
| excludedFiles | 15,057 |
| 源/暂存清单匹配 | 57,703 文件，19 个瞬时文件两侧跳过，0 不匹配 |
| 关键文件哈希 | 34/34 PASS |
| 恢复抽样 | 26/26 PASS，临时目录清理 PASS |

## 3. 新增证据与依赖核验

逐文件比对源与 CURRENT 的 SHA-256，全部 PASS：

- `scripts/phase30-final-evidence-closure-e2e.mjs`：`bfd5d350386173ca2952d16849457c1b967af7aef3401672f2e8268f7ef375c5`
- `evidence/e2e-run-final-interaction-r2/E2E_RESULTS.json`：`c30713b0da8ca027845a0c03daadbae149c72567f49e0d54c43d639f8936d74c`
- `evidence/e2e-run-final-interaction-r2/PHASE30_BLOCK_INTERACTION_MATRIX_FINAL.csv`：`ff59716fb39fe7c3b55b98e5799d8313853960026c96a0c88006cb1f99768748`
- `evidence/e2e-run-final-interaction-r2/MANIFEST.sha256`：`5f1794bedbb5302a50f2368954b16ec79b2634422678ed1cbe838f8965c67a2c`
- `reports/20_FINAL_REGRESSION_REPORT.md`：`c2095c2f8fa6f87f6c5b255bc7f4307eb269da5239fc447d1d8c21e747a94390`
- `package.json`、`pnpm-lock.yaml`、`node_modules/.pnpm/lock.yaml`：源与备份字节一致，依赖树可按锁文件重建。

## 4. 说明

本报告在完整备份成功后生成，因此不被同一次 CURRENT 快照包含；其所述的备份与恢复事实来自 `BACKUP_METADATA.json`、`RESTORE_VERIFICATION.json` 和日志。未把密钥、PAT、真实身份文件或真实资金数据写入 GitHub 交付包。

## 5. 判定

`BACKUP_RECOVERY_GATE: PASS`。
