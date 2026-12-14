# PAY-EI-001 修复前源码基线

本文件记录本轮定向修复开始前的源码 SHA-256。冻结文件仅作比对，不在本轮修改。

| 类别 | 文件 | SHA-256 |
|---|---|---|
| 允许修改 | `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | `f24ff43b757d19fe624c0957ea2329e7fad4384ee0cc5a91d5d5e18ef11e9093` |
| 允许修改 | `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts` | `93586b5a1d886632b55de0856031d412a3ad9d1acf75c536c98254709978bc7b` |
| 冻结 | `infrastructure/db/0023_payment_event_intake.sql` | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` |
| 冻结 | `infrastructure/db/0023_payment_event_intake.down.sql` | `82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4` |
| 冻结 | `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` |

结论：允许修改的两个文件与 PAY-EI Postgres 源码实现交付基线一致；冻结文件与本轮授权前基线一致。
