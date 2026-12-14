# Phase 15 V2 Migration 控制表治理报告

工作包：`P1-A`  
性质：只读差异核定  
结论：`PASS_WITH_GAPS`

## 1. 范围与边界

- 目标：隔离 PG16 数据库 `gcos_phase8_e2e_pg16_rt_001`。
- 未写 V2 控制表、未执行生产 Migration、未修改 ledger 文件。
- 差异矩阵来源：文件账本、`gcos_migration_registry_v2`、`gcos_migration_current_v2`、`gcos_migration_baseline_v2`、`gcos_migration_applied_v2`、实际 `pg_class` / `information_schema`。

## 2. 计数口径

| 来源 | 数量 | 说明 |
| --- | --- | --- |
| 文件账本 Up SQL | 43 | Phase 15 实现前的 Up 文件数；完整账本含 Up/Down 共 52 项并已 PASS |
| V2 registry | 56 行 / 28 唯一 migration | 每个 migration 含 Up/Down 注册行 |
| V2 current | 28 | 当前版本记录 |
| V2 baseline | 24 | baseline 记录 |
| V2 applied history | 50 行 | 应用历史行 |

## 3. 差异分类

| 分类 | 数量 | migration |
| --- | --- | --- |
| `REGISTERED_AND_APPLIED` | 24 | 0001–0022 及 0013.patch、0014a、0015 |
| `APPLIED_CURRENT_BASELINE_MISSING` | 4 | 0023_payment_event_intake、0024_financial_ledger、0025_refund_lifecycle、0026_commercial_v1_operations |
| `FILE_ONLY_CONTROL_ABSENT` | 15 | 0027–0041（除 0023–0026 之外的后续文件） |

`FILE_ONLY_CONTROL_ABSENT` 明细：0027 mock_order_binding、0028 identity_persistence、0029 buyer_order_list、0030 auth_onboarding_security、0031 ops_outbox_persistence、0032 phase7_ops_lifecycle_persistence、0033 legal_hold_permission、0034 mfa_recovery_request、0035 ops_idempotency、0036 provider_foundation、0037 merchant_rbac_settlement、0038 reporting_governance、0039 w3_template_registry、0040 ops_mutation_idempotency、0041 mfa_recovery_tenant_isolation。

## 4. Schema 探针

| 探针 | 结果 |
| --- | --- |
| `website_template` | 存在 |
| `ops_idempotency_request` | 存在 |
| `gcos_platform_report_aggregates()` | 存在 |
| `mfa_recovery_request.tenant_id` | 存在 |

实际结构证据表明多数文件对应的数据库对象已在隔离库生效；控制表不完整不等于 schema 未落地。

## 5. 结论与授权边界

- 本次仅完成只读对账，未以“补齐控制表”为名进行写操作。
- 4 项 current/baseline 缺失与 15 项控制表缺登记是明确 Gap，需要创始人另行授权后按受控流程处理。
- 不得用文件账本 PASS 或隔离库 schema 探针存在，推断 V2 控制表已经完整。

## 6. 判定

```text
V2_MIGRATION_CONTROL_RECONCILIATION: PASS_WITH_GAPS
CONTROL_TABLE_WRITES: NOT_PERFORMED
PRODUCTION_MIGRATION: NOT_PERFORMED
```

证据：`runtime/P15_V2_DIFF_MATRIX.py`、`runtime/P15_V2_DIFF_MATRIX.evidence.json`、`runtime/P15_GATE_FINAL.log`。
