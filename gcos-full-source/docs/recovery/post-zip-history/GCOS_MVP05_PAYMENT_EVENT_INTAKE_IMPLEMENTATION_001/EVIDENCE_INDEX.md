# PAY-EI 证据索引

| 文件 | 用途 |
|---|---|
| `DECISION_REQUEST_PAYMENT_EVENT_PERSISTENCE.md` | 持久化 Migration 最小决策请求 |
| `FINAL_IMPLEMENTATION_REPORT.md` | 最终实施与验收报告 |
| `STATE_TRANSITION_AND_FULFILLMENT_BOUNDARY.md` | 状态转换、CANDIDATE 边界、DEC-003-1 |
| `FAILURE_RECOVERY_EVIDENCE.md` | UNKNOWN、崩溃恢复、告警重试证据 |
| `SECURITY_AND_TENANT_ISOLATION.md` | 安全边界、租户隔离、冻结文件核验 |
| `TEST_EVIDENCE.md` | 测试命令、结果与边界声明 |
| `NON_BLOCKING_FINDINGS.md` | 非阻断发现清单 |
| `01_TYPECHECK.log` | API 类型检查日志 |
| `02_PAY_EI_TESTS.log` | PAY-EI 定向测试日志 |
| `03_CONTRACTS_TESTS.log` | 契约包测试日志 |
| `04_API_FULL_TESTS.log` | API 全量测试日志 |
| `05_FROZEN_SHA.log` | 冻结文件 SHA 日志 |
| `06_BACKUP.log` | P0 非破坏性备份结果与恢复抽样 |
| `SHA256_MANIFEST.txt` | 本目录交付物与新增源码的 SHA-256 清单 |

对应源码位置：`apps/api/src/payment-intake/`（10 个 TypeScript 文件）。
