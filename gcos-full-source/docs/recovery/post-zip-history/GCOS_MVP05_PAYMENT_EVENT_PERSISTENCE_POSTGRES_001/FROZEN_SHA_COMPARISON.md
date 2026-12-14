# 冻结文件 SHA-256 对比

基线来源：`docs/recovery/post-zip-history/GCOS_MVP05_PAYMENT_EVENT_INTAKE_IMPLEMENTATION_001/05_FROZEN_SHA.log`
账本控制基线：`docs/recovery/post-zip-history/GCOS_MIGRATION_LEDGER_HISTORICAL_BASELINE_RECONCILIATION_001/SHA256_MANIFEST.txt`

| 文件 | 基线 SHA-256 | 当前 SHA-256 | 判定 |
|---|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | MATCH |
| `packages/contracts/src/payment.ts` | `fda2df1748438add559a8d6991119ad7a5d528c18f7a60c32adced86582e8d09` | `fda2df1748438add559a8d6991119ad7a5d528c18f7a60c32adced86582e8d09` | MATCH |
| `packages/contracts/src/webhook.ts` | `0e4a98e207a31ca223c92f9b5fbe57e7958cac36a2d86069eecddf8af03ee722` | `0e4a98e207a31ca223c92f9b5fbe57e7958cac36a2d86069eecddf8af03ee722` | MATCH |
| `packages/contracts/src/amount.ts` | `608a46c926c73fe00452b82434a3b87ef2843a6ef5d215117012acd1b816eb07` | `608a46c926c73fe00452b82434a3b87ef2843a6ef5d215117012acd1b816eb07` | MATCH |
| `apps/api/src/order/order.service.ts` | `9436e9f3ce0a0fd2d25e046540fae2e827ac46847413e8c343a2fac52fa881a2` | `9436e9f3ce0a0fd2d25e046540fae2e827ac46847413e8c343a2fac52fa881a2` | MATCH |
| `infrastructure/db/postgres_migration_ledger_control_v2.sql` | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` | `a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2` | MATCH |
| `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql` | `caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5` | `caf9dd9e708a1ebe8cd323d04552f2ad9378e51ee8b01b5d54734097628784b5` | MATCH |

**结果：** 7/7 MATCH。冻结 Migration 0001–0022 共 46 个 Up/Down 文件未改动；0023 未加入冻结 registry。
