# 06 — 文件计量与数据库配额保护性回归

证据：`evidence/r1_1_r1_2_protection_regression.log`、`evidence/r12_protection_regression.log`、`evidence/engineering_tests.log`。

## 1. 执行方式

显式提供隔离 PG16 连接参数：

```text
SUB_RENEW_PG16_TEST_URL=<isolated PG16 URL>
```

未设置该变量时，相关测试会 `describe.skip`；本轮重跑结果为 `Test Files 5 passed (5)` / `Tests 50 passed (50)`，无 SKIP。

## 2. 保护范围

| 测试文件 | 数量 | 结果 |
|---|---:|---|
| `phase38-r1-1-db-quota.integration.test.ts` | 10 | PASS |
| `phase38-r1-1-real-module.integration.test.ts` | 12 | PASS |
| `phase38-r1-2-file-metering.integration.test.ts` | 8 | PASS |
| `phase38-r1-2-media-metering.integration.test.ts` | 14 | PASS |
| `phase38-r1-2-quota-idempotency.integration.test.ts` | 6 | PASS |
| 合计 | 50 | PASS |

## 3. 关键不变量

- advisory lock 多连接竞争，最后一个单位只有一个赢家。
- 两个独立服务实例不能同时赢取同一配额。
- 同幂等键 24 并发返回同一 reservation ID，不重复计数。
- confirm 为 CAS，重复 confirm 不会成功两次。
- release 幂等，CONFIRMED 不可 release，RELEASED 不可 confirm。
- expire 只处理陈旧 RESERVED，保留 CONFIRMED 与 active media。
- 跨租户隔离与 RLS 可见性成立。
- 文件计量：成功确认、确定失败释放、sha256/size 不匹配释放、缺 reservation fail-closed、重复确认幂等、违规分类释放、GetObject 失败释放。
- 媒体计量：完整 key 精确匹配、成功/失败/未知状态、人工裁决、tenant/businessRef 不匹配 fail-closed。

## 4. 全仓测试的 SKIP 说明

全仓 `pnpm test` 结果：API `2231 passed | 220 skipped`，Web 344 passed，Worker 22 passed，shared 81 passed，contracts 76 passed，scan-core 无测试文件。API 的 220 SKIP 是仓库既有、由各自环境变量守卫的测试，不计入 R1.3 PASS；R1.3 及保护性回归相关的所有目标测试均为 PASS。

## 5. 结论

R1.2 已通过的计量/配额成果在 0073 与 Worker 改动后仍完整，未出现回归。
