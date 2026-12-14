# Migration Ledger 前后快照提取

来源：`../PG16_TARGETED_REVALIDATION.log`
原始日志 SHA-256：`2b5266ae54758ed8a11d9b469eb631ddf371ff1c77f0e3c130e6d3787261e007`

本文件仅从原始日志提取 `ledger_before` 与 `ledger_after`，不执行新的数据库操作，不修改 Ledger。

## 1. 前后快照对照

| 字段 | ledger_before | ledger_after | 结论 |
|---|---:|---:|---|
| registry | 50 | 50 | 一致 |
| current | 18 | 18 | 一致 |
| applied | 52 | 52 | 一致 |
| attempts | 38 | 38 | 一致 |
| blocking_attempts | 0 | 0 | 一致 |
| 0023 direction | UP | UP | 一致 |
| 0023 generation | 1 | 1 | 一致 |
| 0023 file_sha256 | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` | 一致 |

## 2. Migration 0023 状态证明

```json
{
  "migration_id": "0023_payment_event_intake",
  "direction": "UP",
  "generation": 1,
  "file_sha256": "7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8"
}
```

前后快照中均出现上述同一对象。日志中 `ledger_after.status=PASS`，且原始复验脚本断言 `ledger_after == ledger_before` 后才输出顶层 `status=PASS`。

结论：Migration 0023 仍为 `UP CURRENT`，本轮定向复验未改变 Migration Ledger 状态。

## 3. 未执行 / 未验证

- 本轮未执行 0023 Down。
- 本轮未执行任何新的 Migration。
- 本轮未连接生产数据库。
- 本轮未删除证据。
- 本文件不把“未执行”项写成 PASS。
