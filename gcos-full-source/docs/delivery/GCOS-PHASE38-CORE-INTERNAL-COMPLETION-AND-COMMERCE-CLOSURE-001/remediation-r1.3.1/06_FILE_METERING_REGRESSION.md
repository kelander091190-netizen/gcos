# 06 — 文件计量与 R1.1/R1.2/R1.3 保护性回归

## 1. 保护性回归范围

R1.3.1 未推倒任何已通过功能，运行 8 个既有集成测试文件（均真实 PG16/NestJS），无 SKIP：

| 测试文件 | 用例数 | 结果 |
|---|---|---|
| `phase38-r1-3-database-permission-attack.integration.test.ts` | 13 | PASS |
| `phase38-r1-1-real-module.integration.test.ts` | 12 | PASS |
| `phase38-r1-3-media-worker-e2e.integration.test.ts` | 16 | PASS |
| `phase38-r1-2-media-metering.integration.test.ts` | 14 | PASS |
| `phase38-r1-3-quota-expiry-worker.integration.test.ts` | 5 | PASS |
| `phase38-r1-2-file-metering.integration.test.ts` | 8 | PASS |
| `phase38-r1-2-quota-idempotency.integration.test.ts` | 6 | PASS |
| `phase38-r1-1-db-quota.integration.test.ts` | 10 | PASS |

合计：`Test Files 8 passed (8)` / `Tests 84 passed (84)`。

## 2. 文件计量（FILE_METERING）

- `phase38-r1-2-file-metering.integration.test.ts` 8/8 PASS：文件上传成功计量、业务失败释放、严格成功条件、无重复计量。
- 商户配额测试 01/02 项覆盖文件上传成功确认与失败释放，均检查 `usage_event` 与 reservation 最终状态。

## 3. 遗留日志说明

保护回归日志中出现一行预期内的 WARN：

```text
WARN [MediaDistributionWorker] Distribution 01J00000000000000000000076 attempt 1 failed in worker transaction: Meter-and-confirm failed: RESERVATION_NOT_FOUND
```

该 WARN 来自 R1.3 media-worker-e2e 中"reservation 缺失 fail closed"用例的预期失败路径，测试仍全部通过，不属于本轮缺陷。

## 4. 排障记录

保护性回归曾因隔离库角色密码失败：

```text
password authentication failed for user "gcos_test_app"
```

原因：roles 是 cluster-wide，重建数据库后旧角色已存在但密码未按测试期望设置。已在 PG16 迁移脚本角色恢复阶段加入：

```sql
ALTER ROLE gcos_test_app PASSWORD 'gcos_test_dev_only';
ALTER ROLE gcos_test_admin PASSWORD 'gcos_test_dev_only';
```

并在当前目标库手工执行相同 ALTER ROLE，之后 84/84 PASS。

## 5. 证据

- `evidence/p1_regression_r1_1_r1_2_r1_3.log`：8 files / 84 tests PASS。
