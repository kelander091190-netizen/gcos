# Phase A/B Evidence — S1 收尾（IR-S1-001）与 S2 Buyer 路由边界

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`
**阶段：** Phase A（S1 收尾）+ Phase B（S2 Buyer 路由与身份边界）
**证据性质：** 源码层离线验证；真实 DB/Redis 未运行

---

## 1. 实施前基线

```text
基线文件: I:/.gcos_cont_pre_sha256.txt
基线条目: 2294
基线 SHA(清单自身): 6d8d59bafa54e2af48fa05123e518261f20d358dc47664014799510bd6a24c25
```

## 2. 冻结文件核验（实施前后一致）

| 文件 | SHA-256 | 状态 |
|---|---|---|
| infrastructure/db/0006_orders_delivery.sql | 365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627 | UNCHANGED |
| infrastructure/db/0013_quote_fee.sql | a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb | UNCHANGED |
| infrastructure/db/0014_cart.sql | 5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97 | UNCHANGED |
| infrastructure/db/0015_security_definer_owner_hardening.sql | 9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7 | UNCHANGED |

`finalize` 10 参数签名与 `CONSUME`/`HISTORY_READ` intent 白名单：未改。

## 3. 变更文件 SHA-256（BEFORE → AFTER）

新文件 BEFORE 标记为 NOT-IN-BASELINE。

| 文件 | BEFORE | AFTER |
|---|---|---|
| apps/api/src/buyer/guest-order-trust-anchor.service.ts | (new) | 2cf4398ccdbeeeae20f0778c2a6a6cd7a1a5ebf16aa10d4ffded87b3ab0d0f44 |
| apps/api/src/buyer/buyer-order.service.ts | (new) | 82ab48fd38dff5da9d8bad851f09dee4f05aaf915ecfac37522a4a023cb7ef9a |
| apps/api/src/buyer/buyer-claim.service.ts | f7acb38d8bb5a5c24b5d45182d2ceb7cd2c1f1300cc31f8b7470867f97fbc229 | b8925268c555a4d87ca44118483beb25323458e0cff5e04df5f19448e2035114 |
| apps/api/src/buyer/buyer.controller.ts | 0095d0d8350aabfe70c0fdb65207ee9f7ce21332280968a991a9d492db6d10e4 | 1624c0b65efc3020eb94001e5136d320b40692d14d13fc079a7f4817233bfee6 |
| apps/api/src/buyer/buyer.dto.ts | e9486883f906fe987bc8c0d48b3a6eec5b05865b5456510bd465ec5f299ef751 | b81749d3ab1ef470eaecae52f6215bd897916bf451b4b53c5999d91988aa5237 |
| apps/api/src/buyer/buyer.rate-limit.ts | 730c558ba2c0bc8f4fdec624f73e934906c0d83151111d1a3964a21b42afabd4 | 881c36ec1bc3f77db440efdf93f6533bd2c2bb7e329f838207abcd78c6afe588 |
| apps/api/src/buyer/buyer.module.ts | 7ab6df7393ad888463d43470f0acb5e2c27108197cc1f410974bb986c9871a91 | 9923005c10fa04b31cd56f145c7da68db0230b22693c8c66f388cc72652a0437 |
| apps/api/src/buyer/buyer-claim.service.test.ts | 74162b6e6cd878e0d520dd99069472d6aabdb77cfcc0cf3890bfc4496ba78200 | 73babb92b04e90e1d013b8c55ba971f8a14e92a8eb386933219d8e8302ab46d7 |
| apps/api/src/buyer/buyer-wiring.test.ts | 0bed28aca8b10acfb0e02cafba54ab8cee7b26f7f6b6d368434f341a90ca15e2 | af25b410d5de9de89b62dd80536c65578f31aef471f8259c3f43533dff2c03f0 |
| apps/api/src/buyer/buyer-http-wiring.test.ts | ed71ca251fb1aeb402e74b4e02bf9d91a566a9d642146780f88b6db9691d07b0 | c239a1913ed77bee5b69fce3eec9d2e2dcbea19a934caf14ec396a33a7cb5f07 |

## 4. 实施内容摘要

### Phase A（S1 收尾 / IR-S1-001 源码闭合）
- 新增 `GuestOrderTrustAnchorService`：`assertClaimable()` 在 `requestClaim()`（发码前）与 `confirmClaim()`（绑定账户前）强制查询 `public.gcos_guest_order_trust_anchor_lookup($1,$2)`，要求恰好 1 行、`anchor_state='ACTIVE'`、email digest 匹配。
- 不再以客户端 `orderNo + email` 作为认领可信依据；无可信锚点即 fail-closed，`BUYER_CLAIM_INVALID`，不发码、不写 `claim_token`、事务回滚。
- 测试 `buyer-claim.service.test.ts` 新增 IR-S1-001 用例：无 ACTIVE 锚点时 notifier.messages=0 且无 claim_token INSERT。

### Phase B（S2 Buyer 路由与身份边界）
- 新增 `BuyerOrderService.createOrder()`：`withTenant` 同事务按序写 `customer_order → order_item → order_access → trust anchor → order_fulfillment_bridge`。
- 新增 `POST /buyer/orders`：`BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard`；`buyerRef` 与 `appUserId` 均来自 session 服务端派生。
- 独立复审 F-01 修复：原实现检查 `req.auth.userId === buyer.appUserId`，但 `BuyerSessionGuard` 会清空 `req.auth` 且该路由无 `SessionGuard`，导致已绑定账户下单分支恒为死代码。修正为直接透传 `buyer.appUserId`（该值由 `bindIdentityOnClient` 在邮箱验证认领后写入 DB，`resolveSession` 从 DB 读取，本身即为可信绑定）；不要求 Merchant Session，避免破坏匿名 Guest 结账并防止 Merchant 身份污染 Buyer 路由。新增 HTTP 回归测试覆盖 bound 场景。
- 新增 `CreateBuyerOrderDto`（不含 buyerRef/appUserId）、`BUYER_ORDER_CREATE_RATE_LIMIT`（限流 20/5min，ip/principal/business/endpoint 独立 bucket，failClosed）。
- `BuyerModule` 接线新增两个 provider，并导出 `GuestOrderTrustAnchorService`。

## 5. 离线验证

| 项目 | 结果 | 日志 |
|---|---|---|
| API typecheck | PASS | I:/cont_typecheck_phaseA.log |
| Buyer 定向测试 | 9 文件 / 56 测试 PASS | I:/cont_buyer_targeted2.log |

真实 Nest HTTP 测试分类：
- `buyer-http-wiring.test.ts`：TestingModule + 真实 Guard + stub cookie，**无 DB/Redis**。
- 覆盖：无 Buyer Session → 401；有 Cookie 无 CSRF → 403；正确 Cookie+CSRF → 201 且 buyerRef 来自 session。
- 分类：`OFFLINE HTTP WIRING — DB/REDIS NOT USED`。

## 6. 边界声明

```text
REAL POSTGRESQL: NOT RUN
REAL REDIS: NOT RUN
SQL / MIGRATION EXECUTION: NOT RUN
0016/0017 账本登记与执行: NOT AUTHORIZED
S1 FINAL PASS: NOT CLAIMED (须阶段独立复审)
S2–S5 后续阶段: 按连续授权推进
COMMERCIAL RELEASE: NOT READY
```
