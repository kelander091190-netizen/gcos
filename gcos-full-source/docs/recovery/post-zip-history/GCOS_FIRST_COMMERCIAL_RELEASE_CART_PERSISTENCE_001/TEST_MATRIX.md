# Cart 持久化测试矩阵

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-PERSISTENCE-001`
- 状态口径：`PASS` 仅表示本轮实际运行通过；`NOT RUN` 与 `UNKNOWN` 不得写成 PASS。

| # | 要求 | 源码/静态 | 离线单测/领域测试 | PostgreSQL 集成 | 本轮结论 |
|---|---|---|---|---|---|
| 1 | Cart 创建与持久化 | PASS（三个 DB provider 已接线） | PASS（create/save 路径） | NOT RUN | PARTIAL |
| 2 | 服务重启后数据保留 | PASS（Repository 写入真实 DB 适配器） | NOT RUN（Fake Pool 不能证明跨进程保留） | NOT RUN | UNKNOWN |
| 3 | Cart 读取、更新、删除 | PASS | PASS（findById / CAS / 删除 item 参数） | NOT RUN | PARTIAL |
| 4 | 跨租户访问拒绝 | PASS（显式 tenant 谓词 + 行断言） | PASS（领域场景 13 + Fake Pool） | NOT RUN | PARTIAL |
| 5 | 未授权访问拒绝 | PASS（Controller 全类 `SessionGuard`） | NOT RUN（无 HTTP guard 单测） | NOT RUN | UNKNOWN |
| 6 | 单商户约束 | PASS（domain + item anchor 断言） | PASS（场景 05/12） | NOT RUN | PARTIAL |
| 7 | 商品不存在或不可购买 | PASS（Catalog 映射 + domain gate） | PASS（场景 06/07 + Fake Pool 映射） | NOT RUN | PASS（离线） |
| 8 | 金额快照正确性 | PASS（`amountFromDb` / `amountToDb` Fail-Closed） | PASS（BIGINT 边界、场景 11） | NOT RUN | PASS（离线） |
| 9 | 幂等行为 | PASS（same Quote anchor + active buyer 唯一） | PASS（场景 17–21） | NOT RUN | PASS（离线） |
| 10 | 并发更新 | PASS（`FOR UPDATE` + version CAS） | PASS（场景 14 + Fake Pool CAS） | NOT RUN | PARTIAL |
| 11 | 数据库异常和事务回滚 | PASS（`withTenant` rollback） | PASS（Fake Pool 注入失败） | NOT RUN | PASS（离线） |
| 12 | 生产路径不使用内存适配器 | PASS | PASS（静态断言场景 23） | N/A | PASS |
| 13 | Migration 0014/0014a 文件完整性 | PASS（34/34 ledger） | N/A | 实时历史不可用 | PARTIAL/STOP |
| 14 | Migration 执行状态 | N/A | N/A | 控制表缺失；历史称已执行 | UNKNOWN/STOP |

## 实际运行结果

```text
DOMAIN/WIRING CHECK: 23/23 PASS
CART UNIT TESTS: 43/43 PASS
TYPESCRIPT TYPECHECK: PASS
MIGRATION FILE LEDGER: 34/34 PASS
POSTGRES INTEGRATION TESTS: NOT RUN
DATABASE WRITES: NONE
```

## 判定

```text
SOURCE IMPLEMENTATION: PASS
UNIT TEST LEVEL: PASS
POSTGRES INTEGRATION LEVEL: BLOCKED / NOT RUN
OVERALL: BLOCKED PENDING FOUNDER DECISION
```

本矩阵不满足“不得只用 Mock 测试代替 PostgreSQL 集成测试”的最终验收要求，因此不能声明任务完成或商业可发布。停止原因见 `MIGRATION_VERIFICATION.md`。
