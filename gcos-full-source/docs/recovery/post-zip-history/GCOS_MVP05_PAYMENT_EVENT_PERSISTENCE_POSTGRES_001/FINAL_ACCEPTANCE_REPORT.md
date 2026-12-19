# GCOS-MVP05-PAYMENT-EVENT-PERSISTENCE-POSTGRES-001 — 最终验收报告

**任务状态：** `SOURCE IMPLEMENTATION COMPLETE / DATABASE EXECUTION NOT AUTHORIZED / PG16 RUNTIME VALIDATION PENDING SEPARATE APPROVAL`
**授权范围：** `FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY`
**执行日期：** 2026-12-02
**数据库执行：** 未执行；未连接任何 PostgreSQL；未启动 Docker；未执行 Migration 或 SQL。
**Provider / 资金：** 未连接真实 Provider；未使用真实密钥、真实资金或退款。

## 1. 结论

本轮完成了 PAY-EI 真实 Postgres 持久化所需的源码实现与源码级集中验证：

- 新增独立 PAY-EI Migration 0023 及 fail-closed Down；
- 新增 `PostgresPaymentIntakeStore`，实现 `PaymentIntakeStore` 全部接口；
- 保留 `InMemoryPaymentIntakeStore` 供测试 / Mock / Sandbox 使用；
- 不修改冻结 Migration 0001–0022、账本 V2 控制文件、PAY-SM reducer、`payment.ts`、`webhook.ts`、`amount.ts`、`order.service.ts`；
- 所有验证均为源码级 / 离线测试，不宣称真实 PG16 运行态验证。

**商业化状态不变：** `COMMERCIAL RELEASE: NOT READY`。真实支付 Provider、真实资金、退款、结算与 corridor 仍未获批接入。

## 2. 交付文件清单

| 类型 | 文件 | 说明 |
|---|---|---|
| Migration | `infrastructure/db/0023_payment_event_intake.sql` | 新建 10 张 PAY-EI 表、约束、RLS、GRANT、DEFINER 函数、append-only trigger。未执行。 |
| Down | `infrastructure/db/0023_payment_event_intake.down.sql` | 对证据表非空的 fail-closed Down。未执行。 |
| Adapter | `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | `PostgresPaymentIntakeStore` 完整实现；23505 分类；统一锁序；COMMIT 结果持久化。 |
| Export | `apps/api/src/payment-intake/index.ts` | 新增 adapter 导出。 |
| Test | `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts` | 12 项无数据库 Fake Pool 源码测试。 |
| Test | `apps/api/src/payment-intake/payment-event-intake-migrations.static.test.ts` | 7 项 Migration 静态安全断言。 |

完整文件及 SHA 见 `SHA256_MANIFEST.txt` 与 `FILE_MANIFEST.md`。

## 3. 接口实现说明

### 3.1 事件身份与 DEC-003-1

- `provider_event_inbox` 使用 `(provider, external_event_id)` 全局唯一约束 `provider_event_inbox_l1_uq`。
- 首次 `first_digest` / `first_summary` 通过 append-only trigger 与权限约束保护。
- 重复摘要 → `DUPLICATE`：不覆盖状态、审计、告警或首次摘要。
- 同 `external_event_id` 不同摘要 → `EVENT_ID_CONFLICT`：写独立 `event_conflict_record`，保留首次摘要，`needs_review`，告警入 outbox，`fulfillment_signal=NONE`。
- Adapter 按 PostgreSQL 错误 `code=23505` 且 `constraint` 名称分类，不把任意 23505 误判为事件冲突。

### 3.2 事务结果、UNKNOWN 与恢复

- `commitIntake()` 以 `BEGIN → set_config('app.tenant_id',...,true) → 业务写入 → COMMIT` 执行。
- 语句失败 → `ROLLED_BACK`，执行 ROLLBACK。
- `COMMIT` 成功 → `COMMITTED`。
- `COMMIT` 结果不可得 → `UNKNOWN`，不对该连接盲目 ROLLBACK，也不报告成功。
- 新增独立、代次受 fencing 的 outcome finalization：在新事务中把 operation/control 状态镜像为 `CONFIRMED_COMMITTED` / `CONFIRMED_ROLLED_BACK` / `UNKNOWN`，使 `listUnknownOperations()` 能观察到 UNKNOWN。该镜像失败不得改写权威事务结果。
- UNKNOWN 的恢复仍由 service 创建 `RECOVER_UNKNOWN` worker task，并通过新权威读取 / audit 解析，不能把 UNKNOWN 当成功或失败。

### 3.3 Operation / Control / Attempt 与锁序

- 表：`payment_operation`、`operation_control`、`operation_attempt`、`recovery_audit`。
- 统一锁序：`operation_control → operation_attempt`。
- `updateOperation()` 使用 `expected_generation` 条件更新，代次不符抛 `OPERATION_GENERATION_CONFLICT`。
- worker task 的 `RECOVER_UNKNOWN` 使用部分唯一索引 `(operation_id,type) WHERE type='RECOVER_UNKNOWN' AND state<>'DONE'`。
- T-reap 通过受控 DEFINER 函数回收过期 lease 并递增 generation，旧 generation 不得完成 / 失败任务。

### 3.4 Outbox、审计与租户隔离

- `alert_outbox` 使用 `(tenant_id, dedupe_key)` 唯一约束；投递、重试、死信通过受控 DEFINER 函数实现。
- `payment_state_transition_audit`、`recovery_audit`、`provider_event_inbox`、`event_conflict_record` 均有 append-only trigger。
- 10 张租户表均 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，策略为 `tenant_id = public.gcos_tenant_id()`。
- 11 个新增 `SECURITY DEFINER` 函数均固定 `SET search_path = pg_catalog, public, pg_temp`，owner 为 `gcos_platform_definer_rls`，撤销 PUBLIC / `gcos_test_app` 后仅授予 `gcos_app` EXECUTE。
- `gcos_pay_ei_append_only_guard()` 是 SECURITY INVOKER trigger 函数，不计入 DEFINER 数量。

### 3.5 冻结边界

- 0023 是独立 Migration，不注册进冻结的 48 行 registry；登记、执行需要后续单独授权。
- 不修改账本 V2 控制文件与 baseline extension。
- 不修改 PAY-SM reducer、支付/订单冻结源码。
- 不创建、修改或删除任何数据库角色；仅对新对象授权。

## 4. 验证结果

| 项目 | 结果 | 证据 |
|---|---|---|
| API typecheck | PASS | 命令输出；复跑两次均 PASS |
| 全仓 typecheck | PASS | `root-typecheck.log`，6/6 workspace 项目通过 |
| `build:packages` | PASS | shared / contracts / scan-core tsc 成功 |
| PAY-EI 定向测试 | **34/34 PASS** | `pay-ei-targeted-tests.log` |
| contracts 全量测试 | **76/76 PASS** | `contracts-tests.log` |
| API 全量测试 | **384 passed / 159 skipped / 543 total** | `api-tests.log` |
| Migration 静态安全断言 | 7/7 PASS | `payment-event-intake-migrations.static.test.ts` |
| 冻结源码 SHA | 5/5 匹配 | `FROZEN_SHA_COMPARISON.md` |
| 账本控制文件 SHA | 2/2 匹配 | `FROZEN_SHA_COMPARISON.md` |
| 交付文件 SHA 清单 | **17/17 OK** | `SHA256_MANIFEST.txt` |
| 数据库 / Docker / Provider | **未连接、未启动、未调用** | 本轮无运行态操作 |

新增测试的 34 项包括：23505 分类、INSERT/DUPLICATE/CONFLICT、状态/审计/告警写入边界、COMMIT 失败 UNKNOWN、语句失败 ROLLBACK、outcome finalization、统一锁序、generation fencing、租户上下文、DEFINER worker 函数、task / alert 去重、RLS/权限/append-only 静态断言。

## 5. P0 非破坏性备份

| 项目 | 结果 |
|---|---|
| Backup ID | `GCOS_BACKUP_20261202_194359` |
| 路径 | `<BACKUP_ROOT>\GCOS_BACKUP_20261202_194359` |
| 文件数 | 11,067 |
| 总字节 | 1,120,693,153 |
| ZIP 数 | 22 |
| CRC | PASS |
| 恢复抽样 | 12/12 PASS，mismatches 0 |
| missing_files | 0 |
| prune | `PRUNE_SKIPPED`，旧备份未删除 |
| 备份日志 | `GCOS_BACKUP_SYSTEM/BACKUP_EXECUTION_PAY_EI_POSTGRES_SOURCE_20261202.log` |

执行前已刷新当前会话短路径稳定快照；临时目录使用 `I:/.btmp`。本轮无 `backup_log.ndjson` 权限异常。

## 6. 未解决问题 / 后续授权项

1. **PG16 运行态验证未执行。** 本轮仅源码与 Fake Pool 测试，不能替代真实数据库执行。
2. **0023 未登记 Migration Ledger。** 不得通过手工 SQL 或绕过 Ledger 执行。
3. **新增 11 个 DEFINER 函数会影响现有 DEF-27 / DEF-30 计数。** 需要独立验收脚本；不得修改冻结验收脚本。
4. **worker DEFINER 函数跨租户。** 仅允许内部 worker 路径调用，运行时必须验证无公开 API 暴露。
5. **全局 L1 唯一约束下的跨租户同 external_event_id** 会 Fail-Closed 为 `PROVIDER_EVENT_CONFLICT_ROW_MISSING`；该语义需在 PG16 运行态测试中确认。
6. **真实 Provider、真实资金、退款、结算、Live corridor** 均未接入，继续保持关闭。

## 7. 最终状态

```text
SOURCE IMPLEMENTATION COMPLETE
DATABASE EXECUTION NOT AUTHORIZED
PG16 RUNTIME VALIDATION PENDING SEPARATE APPROVAL
COMMERCIAL RELEASE: NOT READY
```
