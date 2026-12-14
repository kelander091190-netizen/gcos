# 独立复核证据索引

任务：`GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-INDEPENDENT-REVIEW-001`

本索引列出本轮独立复核产生的交付物、正式证据与保留的历史尝试。所有路径均相对于本目录：

```text
docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_INDEPENDENT_REVIEW_001/
```

## 1. 交付物

| 文件 | 角色 | 结论引用 |
|---|---|---|
| `DB_CONFIG_INDEPENDENT_REVIEW_REPORT.md` | 独立复核报告（主交付物） | `INDEPENDENT REVIEW PASS WITH NON-BLOCKING FINDINGS` |
| `EVIDENCE_INDEX.md` | 证据索引（本文件） | 证据层级与权威性说明 |
| `SHA256SUMS.txt` | 本轮复核新增文件 SHA-256 清单 | 不含清单自身；LF 格式 |
| `SHA256SUMS_VERIFY.txt` | 本轮清单逐项核验结果 | `RESULT: PASS` |

## 2. 正式证据

| 文件 | 用途 | 关键结果 |
|---|---|---|
| `evidence/VERIFY_AUTHORITATIVE_SHA.py` | 只读核验原修复任务权威清单 | 只读，不重写 `SHA256SUMS_V4.txt` |
| `evidence/AUTHORITATIVE_SHA_VERIFY.txt` | 权威 SHA 核验输出 | `ENTRIES_CHECKED: 21` / `MATCH: 21` / `RESULT: PASS` |
| `evidence/INDEPENDENT_STATIC_AUDIT.py` | 独立静态审计脚本最终版 | 21 个 manifest 条目纳入 `actual_all` 后重跑 |
| `evidence/INDEPENDENT_STATIC_AUDIT_V2.txt` | 静态审计最终输出 | `CHECKS=10` / `FAILED=0` |
| `evidence/INDEPENDENT_CONFIG_TESTS.txt` | 独立重跑配置相关单测 | `Test Files 2 passed` / `Tests 49 passed` |
| `evidence/INDEPENDENT_FULL_TESTS.txt` | 独立重跑 API 全量离线单测 | `193 passed / 155 skipped / 348 total` |
| `evidence/INDEPENDENT_TYPECHECK.txt` | 独立 typecheck 输出 | 文件为空，退出码 0，判 PASS |
| `evidence/INDEPENDENT_DYNAMIC_PROBE.js` | 独立动态探针实现 | 内存加载 TS；不改源码、不连库、不读秘密 |
| `evidence/INDEPENDENT_DYNAMIC_PROBE.json` | 动态探针结构化输出 | `PROBES=11` / `FINDINGS=3` |
| `evidence/INDEPENDENT_DYNAMIC_PROBE.txt` | 动态探针可读输出 | P1–P3 FINDING；P4–P11 PASS |
| `evidence/CONVERSATION_SNAPSHOT_MANIFEST.json` | 会话稳定快照逐文件哈希 | 四个 conversation 源目录稳定快照 |
| `evidence/CONVERSATION_SNAPSHOT_MANIFEST.txt` | 会话稳定快照计数摘要 | 1106 / 1 / 19 / 1，0 skipped |
| `evidence/BACKUP_EXECUTION.log` | 官方备份入口原始输出 | 数据发布后仅审计日志追加 `PermissionError` |
| `evidence/BACKUP_VERIFICATION.txt` | 备份最终核验说明 | `BACKUP DATA VERIFICATION PASS — AUDIT LOG APPEND INCOMPLETE` |

## 3. 保留但非结论依据的早期尝试

| 文件 | 说明 | 处置 |
|---|---|---|
| `evidence/INDEPENDENT_STATIC_AUDIT.txt` | 初版静态审计，误将 27 个非 manifest 文件计为遗漏 | 被 `_V2.txt` 取代；原文件保留 |
| `evidence/INDEPENDENT_PROBE.test.ts` | 试图用 vitest 直接运行 evidence 下探针文件 | 不在 vitest include 范围 |
| `evidence/INDEPENDENT_PROBE_RESULT.txt` | 早期尝试输出 | `No test files found` / `Command "vitest" not found`；保留，不作为结论依据 |

## 4. 审理的外部权威来源

| 路径 | 用途 |
|---|---|
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/SHA256SUMS_V4.txt` | 原修复任务权威 SHA 清单，未修改 |
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/FINAL_REPORT.md` | 原任务结论与边界 |
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/DB_CONFIG_SOURCE_REPORT.md` | 配置来源与优先级声明 |
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/ENV_INJECTION_DESIGN.md` | `APP_PASSWORD` 处理契约 |
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/FAIL_CLOSED_BEHAVIOR_REPORT.md` | Fail Closed 错误码与行为 |
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/CONFIG_TEST_RESULTS.csv` | 17 项新增测试原始口径 |
| `../GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/evidence/SOURCE_DIFF_V2.diff` | 正式源码差异证据 |
| `apps/api/src/db/db-env-keys.ts` | 环境键契约与口令解析 |
| `apps/api/src/db/database.config.ts` | 运行时 / 隔离测试配置入口 |
| `apps/api/src/db/database.module.ts` | 生产 Pool 连接串入口 |
| `apps/api/src/db/test-db.config.ts` | 测试库配置与 env-file 解析 |
| `apps/api/src/db/database.config.test.ts` | 17 项新增配置测试 |

## 5. 证据层级说明

1. **一级结论依据**：`AUTHORITATIVE_SHA_VERIFY.txt`、`INDEPENDENT_STATIC_AUDIT_V2.txt`、`INDEPENDENT_CONFIG_TESTS.txt`、`INDEPENDENT_FULL_TESTS.txt`、`INDEPENDENT_TYPECHECK.txt`、`INDEPENDENT_DYNAMIC_PROBE.txt/json`。
2. **二级交叉依据**：原修复任务的六份报告、权威清单、正式差异、测试 CSV。
3. **保留参考**：早期失败尝试、非权威残留清单与脚本。它们不被删除，也不用于推翻最终证据。

本索引不记录任何真实秘密值、完整连接串、口令 verifier 或异常敏感文本。
