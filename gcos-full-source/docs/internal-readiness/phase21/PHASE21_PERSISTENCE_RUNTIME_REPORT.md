# Phase 21 持久化运行态报告

## 状态分层

| 能力 | 源码 | 单测/Fake Pool | 真实 PG16 | 默认切流 |
|---|---|---|---|---|
| Fulfillment PG Repository | 存在 | PASS | NOT_EXECUTED / BLOCKED | 否，memory |
| MerchantEntityBinding PG Adapter | 存在 | PASS | NOT_EXECUTED / BLOCKED | 否，memory |
| Ops PG Store | 存在 | PASS | NOT_EXECUTED | 否，memory/shadow 能力存在 |
| Outbox PG Writer | 存在 | PASS | NOT_EXECUTED | 否，默认 memory |
| AccountLifecycle PG Store | 存在 | PASS | NOT_EXECUTED | 否，memory |

## 运行结果

- Ops/Outbox/AccountLifecycle 定向测试：10 files / 62 tests passed；日志 `runtime/P21_ADAPTER_TESTS.log`。
- Fulfillment / MerchantEntityBinding Fake Pool 测试在 API 全量测试中通过；只验证 `BEGIN`、`set_config`、`INSERT/SELECT` 与租户绑定。
- 隔离 PG16 只读检查确认 0043 四张表和两个 DEFINER 函数不存在。
- `merchant_entity_binding` 外键依赖的 `public.identity_entity` 也不存在，构成 0043 潜在执行阻塞。

## 结论

- `FULFILLMENT_PERSISTENCE_STATUS: BLOCKED`
- `MERCHANT_ENTITY_BINDING_PERSISTENCE_STATUS: BLOCKED`
- `OPS_OUTBOX_ACCOUNT_LIFECYCLE_STATUS: PASS_SOURCE_ONLY`
- E2E-05 真实 PG16 写入/读取/更新/删除/重启恢复：`NOT_EXECUTED / BLOCKED_MIGRATION_0043`

不得把 Adapter 源码存在、Fake Pool 通过或 Mock 测试描述为真实 PostgreSQL 运行态通过。
