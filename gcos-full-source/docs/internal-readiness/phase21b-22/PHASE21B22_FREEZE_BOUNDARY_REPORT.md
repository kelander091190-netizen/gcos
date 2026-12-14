# Phase 21B+22 冻结边界报告

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 三哈希（实施前 = 实施后）
| 文件 | SHA-256 | 结论 |
|---|---|---|
| packages/contracts/src/payment-state-machine.ts | b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9 | 未变 |
| apps/api/src/auth/session.guard.ts | ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de | 未变 |
| apps/api/src/platform/platform.guard.ts | 1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81 | 未变 |

## 语义边界
- payment.ts / webhook.ts / amount.ts：未改。
- Migration 0006/0013/0014 与 PAY-SM finalize 签名：未改。
- intent 白名单、退款语义、DR-REF 001~013、ADR-REF-010：未改。
- `fact.to` 唯一履约出口、CANDIDATE 非授权：未改。
- 冻结 DEFINER 函数（含 `gcos_platform_audit_list`、`gcos_buyer_fulfillment_view`）：未改；平台审计过滤在其返回行集上做内存谓词，不直接读基表。

`FREEZE_BOUNDARY: PASS`
