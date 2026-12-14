# 冻结文件 SHA 对比结果

来源：
- `../PRE_REPAIR_BASELINE.md`（修复前基线）
- `../OFFLINE_VALIDATION.log`（修复后离线核验）
- `../SHA256_MANIFEST.txt`（最终交付清单）

本文件仅做证据对比，不修改源码或冻结文件。

## 1. 冻结文件

| 文件 | 修复前基线 SHA-256 | 修复后 / 最终清单 SHA-256 | 结果 |
|---|---|---|---|
| `infrastructure/db/0023_payment_event_intake.sql` | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` | `7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8` | UNCHANGED |
| `infrastructure/db/0023_payment_event_intake.down.sql` | `82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4` | `82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4` | UNCHANGED |
| `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | UNCHANGED |

统计：冻结文件 3/3 未变，0 mismatch。

## 2. 本轮允许修改文件

| 文件 | 修复前 SHA-256 | 修复后 SHA-256 | 结果 |
|---|---|---|---|
| `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | `f24ff43b757d19fe624c0957ea2329e7fad4384ee0cc5a91d5d5e18ef11e9093` | `b722d6328d7587925a8f2e8fea6a8d11f547182195ae77429c60ef6e086263ea` | MODIFIED — 授权范围内 |
| `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts` | `93586b5a1d886632b55de0856031d412a3ad9d1acf75c536c98254709978bc7b` | `21b80c9e9ff9c69631d67a0f32e2f7ef7032674e623c9eb216754b7e936c246d` | MODIFIED — 授权范围内 |

统计：2 个文件在授权范围内修改；未列为冻结文件变更。

## 3. 本轮证据补充未修改项

本次“FINAL EVIDENCE COMPLETION”仅新增证据提取与报告文件，未修改上述源码或冻结文件。
