# 完整测试、E2E 与运行证据清单

## 当前源码核验说明

本文件基于 2026-12-09 当前工作区重新读取源码、PRD v2.2、Phase24 最终报告与 `contracts/` 机器证据生成；只做静态联合盘点，不新增运行态 PASS。

```text
TEST_FILES_API: 152
TEST_FILES_WEB: 47
TEST_FILES_WORKER: 6
TEST_FILES_SHARED: 5
TEST_FILES_CONTRACTS: 6
TEST_FILES_SCAN_CORE: 0
PHASE24_API_TESTS: 1009 passed / 171 skipped / 0 failed
PHASE24_WEB_TESTS: 269 passed / 0 failed
PHASE24_CONTRACTS_TESTS: 76 passed
PHASE24_SHARED_TESTS: 53 passed
PHASE24_WORKER_TESTS: 22 passed
PHASE24_E2E: 9 PASS / 5 PARTIAL / 2 BLOCKED (16)
```

| 证据类别 | 路径 | 说明 |
| --- | --- | --- |
| 最终门禁 | docs/internal-readiness/phase24/PHASE24_FINAL_GATES.log | TEST/TYPECHECK/LINT/FORMAT/BASELINE/LEDGER/BUILD EXIT=0 |
| 最终判定 | docs/internal-readiness/phase24/PHASE24_FINAL_READINESS_DECISION.md | 九项状态与停止条件 |
| E2E 明细 | docs/internal-readiness/phase24/runtime/P24_E2E_RESULTS.json | 16 项 E2E 原始响应 |
| 重启持久化 | docs/internal-readiness/phase24/runtime/P24_RESTART_PERSISTENCE.json | 团队/财务/工单/争议重启读取 |
| 数据库运行 | docs/internal-readiness/phase24/PHASE24_DATABASE_RUNTIME_REPORT.md | 隔离 PG16 证据 |
| RLS | docs/internal-readiness/phase24/PHASE24_RLS_TENANT_ISOLATION_REPORT.md | PASS_WITH_GAPS |
| 冻结与扫描 | docs/internal-readiness/phase24/PHASE24_FROZEN_AND_SCAN.log | 840 文件 0 hit |
| W3 | docs/internal-readiness/phase24/PHASE24_W3_PRODUCTIZATION_REPORT.md | 模板 gallery/detail/public |
| ClamAV | docs/internal-readiness/phase24/PHASE24_CLAMAV_RUNTIME_REPORT.md | BLOCKED |
| 机器契约 | docs/unified-completion/contracts/evidence_manifest.sha256 | 本次提取证据哈希 |

注意：测试文件计数是源码静态统计；Phase24 测试结果来自既有日志，本任务未重跑测试或 E2E。
