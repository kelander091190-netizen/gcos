# PAY-EI-001 最终证据完整性与验收报告

任务：`PAY-EI-001 — FINAL EVIDENCE COMPLETION`
证据目录：`docs/recovery/post-zip-history/GCOS_MVP05_PAY_EI_001_TARGETED_SOURCE_REPAIR_001`
补充目录：`docs/recovery/post-zip-history/GCOS_MVP05_PAY_EI_001_TARGETED_SOURCE_REPAIR_001/FINAL_EVIDENCE_COMPLETION_001`

## 0. 本轮边界

```text
SOURCE MODIFICATIONS IN THIS EVIDENCE TASK: NONE
NEW MIGRATION EXECUTION: NONE
NEW DATABASE OPERATIONS: NONE
ORIGINAL LOG OVERWRITE / REWRITE: NONE
REAL PROVIDER: NOT CONNECTED
REAL FUNDS / REFUND / SETTLEMENT: NOT TOUCHED
PRODUCTION DATABASE: NOT CONNECTED
```

本轮仅从本轮已完成任务目录提取、比对、索引原始证据，并新增证据提取文件与本报告。原始日志保持原样；当前 SHA-256 与本轮 `SHA256_MANIFEST.txt` 中记录一致。

## 1. 最终状态

```text
PAY-EI-001 SOURCE REPAIR: PASS（此前任务完成，本轮未改源码）
OFFLINE TESTS: PASS
PG16 TARGETED REVALIDATION: PASS（SAVEPOINT 修复后）
MIGRATION 0023 STATUS: UP CURRENT / LEDGER STATE UNCHANGED
FROZEN SHA STATUS: 3/3 UNCHANGED / 0 MISMATCH
P0 BACKUP VERIFICATION: PASS
COMMERCIAL RELEASE STATUS: NOT READY
```

## 2. 原始日志完整性

| 原始文件 | SHA-256 | 状态 |
|---|---|---|
| `OFFLINE_VALIDATION.log` | `c69e782b86f18e17a14119629506ca4e96c2a9156481b229c36a4a26c067ba8a` | 未覆盖、未重写 |
| `PG16_TARGETED_REVALIDATION.log` | `2b5266ae54758ed8a11d9b469eb631ddf371ff1c77f0e3c130e6d3787261e007` | 未覆盖、未重写 |
| `PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log` | `4e381fae01b37ce7f4d349eed4ceb172932bfcf2ed025fea37426983f16f7386` | 未覆盖、未重写 |
| `P0_BACKUP_RUN.log` | `afaaf3e5258901d31c074656b3ba8558e2ca3659b678f8e5a6838382b7e466fe` | 未覆盖、未重写 |
| `BACKUP_RESULT.md` | `20c05c2d808781e581f20e143f628d8a976bdfaa4cc67d1589ee8e4c2c53bb19` | 未覆盖、未重写 |

上述 SHA 与本轮 `SHA256_MANIFEST.txt` 一致。

## 3. 首次失败与最终结果必须区分

### 3.1 首次失败（SAVEPOINT 修复前）

```text
LOG: PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log
status: FAIL
started_at: 2026-12-02T12:58:47.066Z
finished_at: 2026-12-02T12:58:47.134Z
显式 PASS 检查：2（db_identity、ledger_before）
失败：PKEY_DUPLICATE_KIND_MISMATCH
```

结论：首次运行必须保留为 FAIL。`provider_event_inbox_pkey` 已被命中，但 PostgreSQL 23505 后事务进入 aborted 状态，原 adapter 在恢复事务前读取首次摘要，导致整笔 `ROLLED_BACK`。不得将首次运行写成 PASS。

### 3.2 最终结果（SAVEPOINT 修复后）

```text
LOG: PG16_TARGETED_REVALIDATION.log
status: PASS
started_at: 2026-12-02T13:04:57.061Z
finished_at: 2026-12-02T13:04:57.145Z
显式 status=PASS 检查：9
另有结果块：1（operation_side_effect = CONFIRMED_COMMITTED / side_effect_status=NONE）
顶层失败：0
```

最终 PASS 是 SAVEPOINT 修复后的独立复验结果，不覆盖首次失败事实。

## 4. 实际测试数量与 PASS/FAIL

| 项目 | 实际数量 | PASS | FAIL / 失败 | SKIP | 判定 |
|---|---:|---:|---:|---:|---|
| PAY-EI 定向测试 | 4 files / 37 tests | 37 | 0 | 0 | PASS |
| API 全量测试 | 49 files / 546 tests | 387 | 0 | 159 | PASS（exit 0） |
| API typecheck | 1 command | 1 | 0 | — | PASS |
| 全仓 typecheck | 6 workspace projects | 6 | 0 | 0 | PASS |
| 全仓 build | 6 components | 6 | 0 | 0 | PASS |
| PG16 首次定向复验 | 2 显式 PASS checks + 1 failure | 2 | 1 | — | FAIL（历史事实） |
| PG16 最终定向复验 | 9 显式 PASS checks + 1 结果块 | 9 | 0 | — | PASS |
| 最终 SHA 清单 | 17 entries | 17 | 0 | — | PASS |
| 冻结文件 SHA | 3 files | 3 | 0 | — | PASS |
| P0 备份验证 | CRC + 12 抽样 + 缺失检查 | CRC PASS / 12 / 0 missing | 0 | — | PASS |

说明：PG16 `operation_side_effect` 原始字段为 `CONFIRMED_COMMITTED` 与 `side_effect_status=NONE`，不是字面 `status=PASS`，因此按原始值列出，不改写为 PASS。

## 5. PG16 目标数据库身份与关键结果

```text
host=127.0.0.1
port=55432
database=gcos_mvp05_rt_down_test
user=gcos_test_admin
server_version=16.6 (Debian 16.6-1.pgdg120+1)
db_identity.status=PASS
```

### 5.1 相同摘要 → DUPLICATE_NOOP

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

证明：相同摘要的真实重复投递返回 `DUPLICATE_NOOP`，且命中真实 `provider_event_inbox_pkey`。

### 5.2 不同摘要 → EVENT_ID_CONFLICT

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

证明：不同摘要的同 `external_event_id` 返回 `EVENT_ID_CONFLICT`，落 `needs_review`，告警入队，无履约。

### 5.3 首次摘要不变与 fulfillment_signal=NONE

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

证明：首次摘要与首次 summary 均保留；duplicate 不写 audit；conflict 的 `fulfillment_signal=NONE`；`settlement_calls=0`。

## 6. Migration Ledger 前后快照

| 字段 | before | after | 结论 |
|---|---:|---:|---|
| registry | 50 | 50 | 一致 |
| current | 18 | 18 | 一致 |
| applied | 52 | 52 | 一致 |
| attempts | 38 | 38 | 一致 |
| blocking_attempts | 0 | 0 | 一致 |
| 0023 direction | UP | UP | 一致 |
| 0023 generation | 1 | 1 | 一致 |
| 0023 file_sha256 | `7aee7f8f...75268ee8` | `7aee7f8f...75268ee8` | 一致 |

Migration 0023 前后均为：

```json
{
  "migration_id": "0023_payment_event_intake",
  "direction": "UP",
  "generation": 1,
  "file_sha256": "7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8"
}
```

结论：Migration 0023 仍为 `UP CURRENT`；本轮定向复验未改变 Ledger 状态；本证据补充未执行任何数据库操作。

## 7. 冻结文件 SHA 对比

| 文件 | 修复前 / 最终 SHA-256 | 结果 |
|---|---|---|
| `0023_payment_event_intake.sql` | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` | UNCHANGED |
| `0023_payment_event_intake.down.sql` | `82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4` | UNCHANGED |
| `payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | UNCHANGED |

冻结文件 3/3 未变，0 mismatch。

## 8. P0 备份验证

```text
BACKUP_ID: GCOS_BACKUP_20261202_210717
MODE: NON_DESTRUCTIVE / --no-prune
FILE_COUNT: 13414
TOTAL_BYTES: 1562289430
ZIP_COUNT: 22
CRC: PASS
RESTORE_SAMPLE: 12/12 PASS
MISSING_FILES: 0
PRUNE: PRUNE_SKIPPED
OLD_BACKUPS_DELETED: 0
```

本轮未重新执行备份。补充证据目录中的新文件不在该备份快照内；未擅自执行新备份。

## 9. 未验证 / 未执行项目

以下项目不得写为 PASS：

- Migration 0023 Down：本轮未执行。
- 新的 Migration：本轮未执行。
- 生产数据库：本轮未连接。
- 真实 Provider Live API：本轮未连接。
- 真实资金、退款、结算：本轮未触碰。
- 生产部署、邮件、云部署、S6–S8：本轮未执行。
- PAY-EI 全量生产验收：未声明完成。
- 本证据补充目录下的新文件进入备份：未执行新备份，未声明。

## 10. 最终结论

PAY-EI-001 的本轮证据链完整：首次失败被保留，SAVEPOINT 修复后最终 PG16 定向复验为 PASS；相同摘要返回 `DUPLICATE_NOOP`，不同摘要返回 `EVENT_ID_CONFLICT`；首次摘要不变，`fulfillment_signal=NONE`；Migration 0023 仍为 `UP CURRENT`；冻结文件 SHA 未变；P0 备份验证通过。

```text
PAY-EI-001 EVIDENCE COMPLETION: PASS
COMMERCIAL RELEASE STATUS: NOT READY
```
