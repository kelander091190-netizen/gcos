# EVIDENCE_INDEX.md

## R1 证据目录

所有路径相对于：

```text
docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_R1/
```

| 文件 | 证明内容 |
| --- | --- |
| `FINAL_ACCEPTANCE_REPORT.md` | R1 最终验收结论、授权边界、测试矩阵与未授权事项 |
| `BUILD_RESULT_R1.md` | NestJS 隔离构建命令、输出目录、文件数与 `main.js` SHA |
| `NEST_BUILD_R1.log` | 构建过程日志；空错误输出，退出码 0 |
| `TYPECHECK_R1.log` | `@gcos/api` 类型检查通过 |
| `TARGETED_TEST_R1.log` | 退款与 Ledger 定向测试 6 文件 / 52 用例通过 |
| `API_FULL_TEST_R1.log` | API 全量回归 50 passed / 12 skipped，482 passed / 159 skipped |
| `SOURCE_SHA256_R1.txt` | R1 新增/修改的 27 个源码与构建配置文件 SHA-256 |
| `FROZEN_SHA_VERIFY_R1.js` | 离线冻结边界核验脚本本体 |
| `FROZEN_SHA_VERIFY_R1.log` | 59/59 冻结基线、9/9 G0 文档、10/10 附加冻结文件、4/4 授权变更、22/22 新退款文件、0025 数量为 0 |
| `SHA256_MANIFEST.txt` | 本交付目录文件 SHA-256 清单（清单自身不自我哈希） |
| `P0_BACKUP_R1.md` | R1 收尾 P0 非破坏备份 `GCOS_BACKUP_20261203_160723` 的执行与验证结果 |

## 外部基线与参照

| 参照 | 用途 |
| --- | --- |
| `<BACKUP_ROOT>/GCOS_BACKUP_20261203_151400` | G0 最终非破坏备份；作为 R1 修改前基线，用于确认冻结文件未变、授权文件确实变更、退款源码为新增 |
| `docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_SOURCE_IMPLEMENTATION_001/FROZEN_SHA_COMPARE_FINAL_GATE.log` | 59 项冻结 SHA 基线来源 |
| `docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_G0/SHA256_MANIFEST.txt` | G0 9 份签署/治理文档 SHA 基线 |
| `I:/.gcos_api_nest_build_refund_r1_20261203` | R1 隔离 NestJS 构建输出；不覆盖既有 `apps/api/dist` |

## 未纳入本目录的证据

- 数据库证据：本轮禁止连接数据库，故无数据库运行态证据。
- Provider 证据：本轮禁止真实 Provider，故无真实退款/回调证据。
- 生产证据：本轮禁止生产操作，故无生产部署或发布证据。
