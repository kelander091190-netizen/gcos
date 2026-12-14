# PostgreSQL 集成测试报告

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-PERSISTENCE-001`
- 结论：`NOT RUN — BLOCKED BY MIGRATION GATE`

## 1. 状态

```text
POSTGRES INTEGRATION TEST EXECUTION: NO
CART-T1..T12: NOT RUN (this task)
CUSTOM CART DB TESTS: NOT RUN
TEST FIXTURES CREATED: NO
TEST FIXTURES CLEANED: NO
WRITES / DDL / MIGRATION: NO
gcos_app AUTHENTICATION: NOT ATTEMPTED
```

本任务只做了只读数据库身份与 Migration 控制表核对。核对发现 `public.gcos_migration_applied`、`public.gcos_migration_sha_registry`、`public.gcos_migration_attempt` 均不存在；历史证据却表明 0014/0014a 已执行。按任务书停止条件，未进入任何测试执行阶段。

## 2. 与历史 PASS 的边界

历史文档中存在 CART-T1～T12 的 PASS 记录，但这些记录：

- 不是本轮执行结果；
- 通过 harness 手动构造 DB 适配器，绕开当时的生产 `CartModule`；
- 不能证明生产 provider 接线；
- 不能替代本轮要求的“创建与持久化 / 服务重启后保留 / 未授权拒绝”等验收。

本轮已将历史 PASS 与当前状态严格分离，未把任何历史结果改写为本轮 PASS。

## 3. 未覆盖项

以下要求均因 C gate STOP 而保持 `NOT RUN`，不得视为 PASS：

- Cart 创建后的持久化与独立客户端重读；
- 服务重启/新进程后的数据保留；
- 读取、更新、删除与生命周期状态；
- 跨租户访问拒绝；
- 未授权访问拒绝；
- 单商户约束的数据库级验证；
- 商品不存在或不可购买；
- 金额快照正确性；
- 幂等行为；
- 并发更新与 CAS 数据库级验证；
- 数据库异常和事务回滚。

## 4. 已有非数据库证据

- `CART_DOMAIN_CHECK_OUTPUT_FINAL_V2.json`：23/23 PASS，含生产接线静态断言；
- `UNIT_TEST_OUTPUT_FINAL_V3.txt`：43/43 PASS，Fake Pool 覆盖 Repository SQL、参数绑定、CAS、事务回滚、金额边界、Catalog/Quote 映射与跨租户行 Fail-Closed；
- `TYPECHECK_OUTPUT_FINAL_V3.txt`：TypeScript 类型检查 PASS。

以上均是离线证据，不构成本轮 PostgreSQL 集成测试 PASS。

## 5. 下一步

需要先由创始人裁决 Migration 控制表缺失问题；裁决后另行授权数据库连接与测试执行。当前任务不得自行补表、重放 Migration、执行 Down、重置库或改历史记录。
