# PAY-EI-001 定向修复决策请求 — 证据索引

## 本目录交付物

1. `DECISION_REQUEST_PAY_EI_001.md` — 最小决策请求，含选项 A/B/C、授权范围、禁止事项与验收标准。
2. `STATUS.md` — 当前状态与授权边界。
3. `SOURCE_SHA_ASSERT.md` — 当前源码/Migration SHA 与既有源码交付基线比对。
4. `SHA256_MANIFEST.txt` — 本目录交付物 SHA-256 清单。
5. `BACKUP_RESULT.md` — 本轮 P0 非破坏性备份结果与验证摘要。

## 既有证据引用

- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/FOUNDER_APPROVAL_REGISTRATION.md`
- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/FINAL_ACCEPTANCE_REPORT.md`
- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/PG16_RUNTIME_FINDING_PAY_EI_001.md`
- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/PG16_PAY_EI_RUNTIME_TESTS.sql`
- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/PG16_PAY_EI_RUNTIME_TESTS.log`
- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/FINAL_SOURCE_SHA_CHECK.log`
- `../GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_POSTGRES_001/SHA256_MANIFEST.txt`

## 根因源码位置

- `apps/api/src/payment-intake/payment-event-normalizer.ts:151`
- `apps/api/src/payment-intake/postgres-payment-intake.store.ts:41-49`
- `apps/api/src/payment-intake/postgres-payment-intake.store.ts:671-709`
- `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts:202-211`
- `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts:234-259`
- `infrastructure/db/0023_payment_event_intake.sql`
