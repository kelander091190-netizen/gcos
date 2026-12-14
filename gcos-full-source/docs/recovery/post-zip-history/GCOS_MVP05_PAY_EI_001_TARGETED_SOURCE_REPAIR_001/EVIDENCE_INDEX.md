# PAY-EI-001 定向修复证据索引

| 证据 | 路径 | 用途 |
|---|---|---|
| 创始人批准登记 | `FOUNDER_APPROVAL_REGISTRATION.md` | 记录选项 A 批准、范围与禁止事项 |
| 修复前基线 | `PRE_REPAIR_BASELINE.md` | 修复前两个允许修改文件与冻结文件 SHA |
| 定向复验脚本 | `PG16_PAY_EI_001_TARGETED_REVALIDATION.js` | 真实隔离 PG16 运行态复验入口 |
| 首次失败日志 | `PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log` | 保存 aborted transaction 暴露过程 |
| 最终复验日志 | `PG16_TARGETED_REVALIDATION.log` | 最终 PASS 运行态证据 |
| 离线验证日志 | `OFFLINE_VALIDATION.log` | 定向测试、API 全量测试、typecheck、build 与 SHA |
| 最终集中报告 | `FINAL_ACCEPTANCE_REPORT.md` | 六项最终状态与逐项结论 |
| 状态摘要 | `STATUS.md` | 机器可读的最终状态块 |
| 备份结果 | `BACKUP_RESULT.md` | P0 `--no-prune` 备份验证结果 |
| SHA 清单 | `SHA256_MANIFEST.txt` | 源码与证据文件最终 SHA-256 |

所有路径相对于本证据目录。源码与冻结文件 SHA 以工作区根目录为基准，见 `SHA256_MANIFEST.txt`。
