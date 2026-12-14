# PostgresPaymentIntakeStore 接口实现说明

`PostgresPaymentIntakeStore implements PaymentIntakeStore`，未修改接口契约。

| 接口 | 实现方式 |
|---|---|
| `getProviderEvent` | `withTenant` + tenant 参数查询 `provider_event_inbox`；首次摘要不可变。 |
| `readPaymentState` | `withTenant` + tenant/payment_intent 查询 `payment_state`；jsonb 还原 Set/Record。 |
| `commitIntake` | 单事务写 inbox/state/audit/alert/operation/control/attempt；按 COMMIT 结果返回 `COMMITTED`/`ROLLED_BACK`/`UNKNOWN`；随后在新事务中做代次受 fencing 的 outcome finalization。 |
| `findAuditByExternalEvent` | `withTenant` 查询 append-only audit。 |
| `getOperation` | 受控 DEFINER `gcos_pay_ei_get_operation($1)`。 |
| `findOperationByEvent` | `withTenant` 查询 operation。 |
| `updateOperation` | 锁序 `operation_control → operation_attempt`，`expected_generation` 条件更新。 |
| `listUnknownOperations` | 受控 DEFINER `gcos_pay_ei_list_unknown_operations()`。 |
| `enqueueAlert` | `alert_outbox_dedupe_uq` + `ON CONFLICT DO NOTHING`，返回既有记录。 |
| `listDueAlerts` / `claimAlert` | 受控 DEFINER 函数；lease 与 generation fencing。 |
| `markAlertSent` / `markAlertFailed` | 受控 DEFINER 函数；仅 lease owner + generation 匹配可更新；失败进入重试或死信。 |
| `createTask` | `worker_task` 插入，`ON CONFLICT (task_id) DO NOTHING`；`RECOVER_UNKNOWN` 另有部分唯一索引。 |
| `listDueTasks` / `claimTask` | 受控 DEFINER 函数；lease 内不改变 generation。 |
| `completeTask` / `failTask` | 受控 DEFINER 函数；workerId + generation 校验。 |
| `reapExpiredTasks` | 受控 DEFINER 函数；回收过期 lease 并递增 generation。 |

## 关键不变量

- `UNKNOWN` 不是成功也不是失败；finalization 只镜像状态，不改变 service 的权威结果。
- `fact.to` 仍由 PAY-SM reducer 决定；adapter 不直接把订单标为已支付。
- `CANDIDATE` 不是履约授权；settlement 仍由 service 的严格条件控制。
- 23505 只看 `constraint` 名称分类，未知约束返回 `OTHER_23505` 并向上抛出。
- 所有新增 DEFINER 函数固定 `search_path = pg_catalog, public, pg_temp`。
