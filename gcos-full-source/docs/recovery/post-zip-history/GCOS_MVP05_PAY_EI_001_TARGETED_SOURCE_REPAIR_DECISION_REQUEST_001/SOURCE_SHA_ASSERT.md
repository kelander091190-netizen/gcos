# PAY-EI-001 决策请求 — 源码未变更核验

核验时间：本决策请求生成时。  
方法：对当前工作区文件计算 SHA-256，并与 `GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_POSTGRES_001/SHA256_MANIFEST.txt` 中已批准源码交付基线比对。

```text
f24ff43b757d19fe624c0957ea2329e7fad4384ee0cc5a91d5d5e18ef11e9093  apps/api/src/payment-intake/postgres-payment-intake.store.ts  MATCH
93586b5a1d886632b55de0856031d412a3ad9d1acf75c536c98254709978bc7b  apps/api/src/payment-intake/postgres-payment-intake.store.test.ts  MATCH
3e4bb4569048a200707145f01c3fa1e1a1bb5d632def1b3482148816accb2a16  apps/api/src/payment-intake/payment-event-normalizer.ts  BASELINE REFERENCE
7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8  infrastructure/db/0023_payment_event_intake.sql  MATCH
82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4  infrastructure/db/0023_payment_event_intake.down.sql  MATCH
```

说明：

- `payment-event-normalizer.ts` 在源码交付 manifest 中未作为独立条目列出，本轮只记录当前 SHA 作为决策请求基线参考。
- 决策请求生成过程中未修改上述源码、Migration 或冻结文件。
- PG16 runtime finding 中列出的根因位置仍可在当前源码中复现。
