# Phase D Evidence — S4 Checkout 幂等与 checkout_attempt

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`
**阶段：** Phase D（S4；D-4 APPROVED — A；D-10 不裁决）
**证据性质：** 纯状态机 + Migration 文件创建；pending 超时未冻结

---

## 1. 冻结边界与条件性冻结项

- D-4 pending 超时窗口**未冻结**：源码无默认值；`decideCheckoutAttempt()` 在缺少显式 `pendingTimeoutMs` 时 fail-closed（`CHECKOUT_PENDING_TIMEOUT_UNFROZEN`）。
- `DECISION_REQUEST_PENDING_TIMEOUT.md` 已生成，列出 5/15/30/60 分钟与禁用自动续做五类候选及风险，状态 `PENDING FOUNDER DECISION`。
- 未修改 0013 finalize 签名、intent 白名单；0019 不新增 SECURITY DEFINER 函数，0015 的 27/21 断言保持有效。
- D-10（DR-004）保持不裁决；状态机不改变不同 key 指向已消费 Quote 的历史行为。

## 2. 新增文件与 SHA-256

| 文件 | SHA-256 | 角色 |
|---|---|---|
| apps/api/src/order/checkout-fingerprint.ts | 2fc608d27994d9ea4059b646d2a91d78e24ced1adfe0913a96cd10839eec4108 | D-4 fingerprint 纯函数 |
| apps/api/src/order/checkout-attempt.ts | 710b0ac757db792cdd690e6ad6e1a83d7b051fc075935f8bc0f25ffc2773d34d | checkout 幂等状态机（pending fail-closed） |
| apps/api/src/order/checkout-attempt.test.ts | e377b5f71a952c3dbc61f575b161c96eba8b123c4d28d088f54c58612bc3f389 | 状态机测试 |
| apps/api/src/order/checkout-migrations.static.test.ts | 1b4b112c72627de2845cdbb6264ebc14ed5747563f88e6ee37e1345c432232b6 | 0019 静态结构测试 |
| infrastructure/db/0019_checkout_attempt.sql | 50cae28d27629e8c1966a2460e298c058f392e746c5614ff222255b98cf1b7fe | checkout_attempt Migration（未执行） |
| infrastructure/db/0019_checkout_attempt.down.sql | 5ed646677547e12f0051fa93e3aae278f4bfa8064b31a902837601fde52d15b2 | Down（未执行） |
| docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_CONTINUOUS_IMPLEMENTATION_001/DECISION_REQUEST_PENDING_TIMEOUT.md | bba1060c37e26e145489760a611677672aa5004c40cbb5cf97dd2dc6305c539c | pending 超时集中决策请求 |

## 3. 实现要点

### fingerprint（`checkout-fingerprint.ts`）
- `scope=(buyer_ref, idempotency_key)`；`fingerprint=sha256(canonical_json({cartId, quoteId, cartVersion, requestHashV2, termsVersion, regionCode, endpointVersion}))`。
- 不含 token、金额、支付状态、x-request-id；`assertIdempotencyKey()` 8–128 字符 fail-closed。

### 状态机（`checkout-attempt.ts`）
- 无 attempt → PROCEED；succeeded + 同指纹 → REPLAY_SUCCESS（仅返回已存摘要，绝不重签明文 token）；failed/conflict/abandoned 按状态返回；同 key 不同指纹在任意状态 → CONFLICT（409）；succeeded 无 orderId → fail-closed。
- pending：无显式冻结窗口 → `CHECKOUT_PENDING_TIMEOUT_UNFROZEN`；窗口内 → RECOVER_PENDING；超时 → ABANDON_PENDING（必须显式恢复，无自动重试）。

### Migration `0019_checkout_attempt.sql`
- `UNIQUE(tenant_id,buyer_ref,idempotency_key)`、`UNIQUE(tenant_id,quote_id) WHERE status='succeeded'`（一 Quote 一成功 attempt）。
- CHECK：fingerprint 64-hex、cart_version 范围、status 白名单、succeeded 必有 order_id + result_digest。
- RLS ENABLE+FORCE；`GRANT SELECT,INSERT,UPDATE`，`REVOKE DELETE`（D-13 无交易硬删）；expires_at 无默认值、无定时回收。

## 4. 离线验证

| 项目 | 结果 | 日志 |
|---|---|---|
| Phase D 测试（状态机 + 静态） | 17/17 PASS | I:/cont_phasec_s4test2.log |
| API typecheck | PASS | 同上命令内 |

测试覆盖：fingerprint 确定性/字段敏感性/key 校验、PROCEED、REPLAY_SUCCESS 无 token、任意状态不同指纹 CONFLICT、failed/conflict 重放、pending 无冻结值 fail-closed（含校验错误码）、显式窗口内续做、超时 abandoned、abandoned 不自动重试、succeeded 不一致 fail-closed；Migration 无默认超时/RLS/无 DELETE/无 DEFINER/不碰 finalize；决策请求 PENDING。

## 5. 边界声明

```text
MIGRATION 0019: FILE CREATED, NOT EXECUTED
D-4 PENDING TIMEOUT: PENDING FOUNDER DECISION (NO VALUE CHOSEN)
DEFAULT TIMEOUT IN SOURCE: NONE
REAL POSTGRESQL / REDIS: NOT RUN
SQL / MIGRATION EXECUTION: NOT RUN
PAYMENT PROVIDER (W5–W7): NOT AUTHORIZED
S6–S8: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```

注：本阶段实现可独立验证的幂等决策核心与 Migration 文件。将 fingerprint/状态机接入真实 `POST /buyer/checkout`（调用冻结 finalize、同事务补 order_item/order_access、attempt→succeeded）属于 S5 集成范畴，在 Phase E 与 Trust Anchor 同事务编排中完成；本阶段未启动该路由，未触碰支付。
