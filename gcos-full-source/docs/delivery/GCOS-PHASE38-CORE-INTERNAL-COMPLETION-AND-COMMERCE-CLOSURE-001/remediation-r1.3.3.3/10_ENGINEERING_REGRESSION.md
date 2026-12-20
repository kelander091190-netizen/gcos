# R1.3.3.3 — 全工程回归结果

所有命令在权威工作区 `GCOS_WORKSPACE_20261127` 执行，原始日志见 `evidence/`。

## 1. API 全量测试

命令：`R1_3_3_2_PG16_BASE_URL=... R1_3_3_PG16_BASE_URL=... pnpm --filter @gcos/api test`
日志：`evidence/api_full_test_r1_3_3_3.log`
结果：`Test Files 265 passed | 29 skipped (294)`；`Tests 2300 passed | 273 skipped (2573)`；
`API_TEST_EXIT=0`。

> 基础设施事件：首次两次运行时 PG16 容器 55436/55434 处于 Exited 状态，导致
> `ECONNREFUSED`（12→3 个集成测试文件失败）。重启全部 PG16 容器并验证连通后重跑，
> 得到上述全绿结果。失败与代码修复无关，属测试基础设施中断。

## 2. 工程门禁（evidence/engineering_gates_r1_3_3_3.log）

| 项目 | 结果 | Exit |
|---|---|---|
| Root typecheck | PASS | 0 |
| Web test | 344 passed (344) | 0 |
| Worker test | 22 passed (22) | 0 |
| Shared test | 81 passed (81) | 0 |
| Contracts test | 76 passed (76) | 0 |
| lint | PASS | 0 |

## 3. 构建与迁移账本（evidence/build_and_ledger_r1_3_3_3.log）

| 项目 | Exit |
|---|---|
| API build | 0 |
| Worker build | 0 |
| Web build（隔离 `NEXT_DIST_DIR=dist_r1333_next`）| 0 |
| `verify-migration-ledger.mjs`（54 迁移文件 PASS）| 0 |

## 4. 定向安全测试

| 测试 | 结果 | 日志 |
|---|---|---|
| Buyer fail-closed 单元 | 7/7 PASS | `ops_context_fail_closed.log` |
| 平台池 NestJS 授权 | 5/5 PASS | `platform_pool_authorization_nestjs.log` |
| Buyer 攻击回归（PG16）| 14/14 PASS | `buyer_assertion_regression_r1_3_3_3.log` |

## 5. 敏感信息扫描

- 交付目录递归全文扫描：`FILES_SCANNED=22`，`RECURSIVE_HITS=0`。
- 变更文件扫描（`scan_audit_evidence_sensitive.py`）：`TOTAL_UNALLOWED_HITS=0`，`SCAN_EXIT=0`。
- 日志：`evidence/sensitive_scan.log`。

## 6. 统计口径

- SKIP 单独统计，不计入 PASS（API 273 skipped、各包 skipped 均如实列出）。
- 真实 PG16 集成测试与内存/Mock 测试分开统计（见 08/09）。
- 未执行项：无（本轮所有计划测试均已执行）。

**全工程回归：PASS**
