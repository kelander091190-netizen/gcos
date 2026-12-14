# PG16 目标数据库身份与测试结果提取

来源：`../PG16_TARGETED_REVALIDATION.log`
原始日志 SHA-256：`2b5266ae54758ed8a11d9b469eb631ddf371ff1c77f0e3c130e6d3787261e007`
首次失败日志：`../PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log`
首次失败日志 SHA-256：`4e381fae01b37ce7f4d349eed4ceb172932bfcf2ed025fea37426983f16f7386`

本文件仅从原始日志提取事实，不覆盖、不重写原始日志。

## 1. 原始日志完整性

| 文件 | 当前 SHA-256 | 与本轮 SHA256_MANIFEST 一致 |
|---|---|---|
| `PG16_TARGETED_REVALIDATION.log` | `2b5266ae54758ed8a11d9b469eb631ddf371ff1c77f0e3c130e6d3787261e007` | 是 |
| `PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log` | `4e381fae01b37ce7f4d349eed4ceb172932bfcf2ed025fea37426983f16f7386` | 是 |

## 2. PG16 目标数据库身份

最终日志中的目标与身份断言：

```text
host=127.0.0.1
port=55432
database=gcos_mvp05_rt_down_test
user=gcos_test_admin
server_version=16.6 (Debian 16.6-1.pgdg120+1)
db_identity.status=PASS
```

未记录或输出数据库口令。

## 3. 首次失败（SAVEPOINT 修复前）

```text
status: FAIL
started_at: 2026-12-02T12:58:47.066Z
finished_at: 2026-12-02T12:58:47.134Z
显式 PASS 检查：2（db_identity、ledger_before）
失败：PKEY_DUPLICATE_KIND_MISMATCH
```

失败含义：`provider_event_inbox_pkey` 已被命中，但 PostgreSQL 23505 后事务进入 aborted 状态；原 adapter 在恢复事务前读取首次摘要，导致整笔 `ROLLED_BACK`，服务结果不是 `DUPLICATE_NOOP`。此结果必须保留为 FAIL，不得写成 PASS。

## 4. SAVEPOINT 修复后最终结果

```text
status: PASS
started_at: 2026-12-02T13:04:57.061Z
finished_at: 2026-12-02T13:04:57.145Z
显式 status=PASS 的检查块：9
额外结果块：1（operation_side_effect = CONFIRMED_COMMITTED / side_effect_status=NONE）
顶层失败：0
```

显式 PASS 检查块：`db_identity`、`ledger_before`、`service_results`、`real_pkey_probe`、`first_summary_immutable`、`conflict_record`、`no_fulfillment_authorization`、`alert_outbox`、`ledger_after`。

`operation_side_effect` 原始值不是字面 `PASS`，因此按原始结果列出为 `CONFIRMED_COMMITTED` / `side_effect_status=NONE`，不改写为 PASS。

## 5. 相同摘要 → DUPLICATE_NOOP 证据

```json
{
  "kind": "DUPLICATE_NOOP",
  "eventOutcome": "DUPLICATE",
  "transactionResult": "COMMITTED"
}
```

真实主键冲突探针：

```json
{
  "status": "PASS",
  "constraint": "provider_event_inbox_pkey"
}
```

结论：相同摘要的真实重复投递在 PG16 上返回 `DUPLICATE_NOOP`，不是报错、不是 UNKNOWN、不是履约。

## 6. 不同摘要 → EVENT_ID_CONFLICT 证据

```json
{
  "kind": "EVENT_ID_CONFLICT",
  "eventOutcome": "EVENT_ID_CONFLICT",
  "transactionResult": "COMMITTED",
  "paymentState": "needs_review",
  "fulfillmentSignal": "NONE",
  "settlement": "NOT_ATTEMPTED",
  "alertQueued": true
}
```

冲突记录：

```json
{
  "status": "PASS",
  "row_count": 1
}
```

冲突审计：

```json
{
  "to_state": "needs_review",
  "fulfillment_signal": "NONE",
  "result_kind": "EVENT_ID_CONFLICT",
  "requires_alert": true
}
```

结论：不同摘要的同 `external_event_id` 在 PG16 上返回 `EVENT_ID_CONFLICT`，落 `needs_review`，告警入队，无履约授权。

## 7. 首次摘要不变与无履约证据

```json
{
  "status": "PASS",
  "row_count": 1,
  "first_digest_retained": true,
  "first_summary_retained": true
}
```

```json
{
  "status": "PASS",
  "duplicate_audit_rows": 0,
  "conflict_audit": {
    "to_state": "needs_review",
    "fulfillment_signal": "NONE",
    "result_kind": "EVENT_ID_CONFLICT",
    "requires_alert": true
  },
  "settlement_calls": 0
}
```

结论：首次摘要和首次 summary 均保留；duplicate 不写 audit；conflict 的 `fulfillment_signal=NONE`；`settlement_calls=0`。

## 8. 本提取未验证项

- 未在本次证据提取中执行新的数据库查询或操作。
- 未执行 Migration 0023 Down。
- 未连接真实 Provider、生产数据库或真实资金链路。
