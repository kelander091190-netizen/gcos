# S1 Findings Repair Test Matrix

**任务：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-FINDINGS-REPAIR-001`  
**原则：** 明确区分真实 HTTP、Fake Pool、Mock/Direct、静态断言与真实数据库测试。不得以 Fake Pool 结果冒充真实 PostgreSQL 并发验收。

---

## 1. 总览

```text
typecheck: PASS
Buyer 定向: 9 files / 53 tests PASS
全量离线 API: 28 passed files / 11 skipped files
              298 passed / 155 skipped / 453 total
静态检查: 56 / 56 PASS
```

Buyer 定向测试分类统计：

| 分类 | 测试数 | 说明 |
|---|---:|---|
| REAL-HTTP | 5 | 真实 Nest HTTP server + cookie-parser + 真实 BuyerSessionGuard/BuyerCsrfGuard；服务与 Merchant Guard 为 stub |
| FAKE-POOL | 25 | BuyerClaimService 11 + BuyerSessionService 14；记录 SQL/参数/事务，不打开 socket |
| MOCK/DIRECT | 14 | controller 直接调用 4、session guard 3、csrf guard 4、cookie 3 |
| REAL-PURE | 3 | buyer.ulid 纯函数 |
| STATIC | 6 | Migration/冻结边界静态断言 |
| RUNTIME-DB | 0 | 本任务禁止连接 PostgreSQL |
| RUNTIME-REDIS | 0 | 本任务禁止连接 Redis |
| RUNTIME-PAYMENT/EMAIL | 0 | 本任务禁止真实支付/邮件 |

---

## 2. 用户要求的九类测试

| # | 要求 | 状态 | 证据 | 证据等级 |
|---|---|---|---|---|
| 1 | Nest HTTP 层 Controller / Guard 接线测试 | PASS | `buyer-http-wiring.test.ts`：`Test.createTestingModule` + `app.listen(0)`，5 tests | REAL-HTTP（服务 stub） |
| 2 | Buyer Cookie 与 Merchant Cookie 隔离测试 | PASS | 仅 Merchant Cookie 不能访问 Buyer 路由；Buyer Cookie 决定 `req.buyer`；Merchant Cookie 只提供正式 app_user | REAL-HTTP |
| 3 | 订单不存在、归属不符、邮箱不符、已认领 | **BLOCKED / NOT TESTED** | `S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md`；IR-S1-001 未闭合，未实施弱校验 | DECISION REQUIRED |
| 4 | 两个账户竞争同一 buyer_ref | PASS（序列化模拟） | `buyer-claim.service.test.ts`：`winner/loser` stateful Fake Pool；advisory lock 调用断言 | FAKE-POOL SIMULATION；真实 DB 并发 NOT RUN |
| 5 | 同一旧 token 并发轮换 | PASS（失败方模拟） | `buyer-session.service.test.ts`：`concurrent rotation loser`；受保护 UPDATE rowCount=0 -> REVOKED | FAKE-POOL SIMULATION；真实 DB 并发 NOT RUN |
| 6 | 轮换绝对过期继承 | PASS | `rotates with one guarded UPDATE and inherits the original absolute expiry`；`expires_at` 参数/返回值均为原值 | FAKE-POOL + STATIC |
| 7 | Claim 重试与唯一键冲突恢复 | PASS | `replays an active request without issuing a second code`；`maps a UNIQUE violation to a domain conflict` | FAKE-POOL |
| 8 | 事务失败整体回滚 | PASS | wrong-code 与 UNIQUE violation 均断言 `ROLLBACK=1`、`COMMIT=0`、`INSERT identity link` 不发生 | FAKE-POOL |
| 9 | Buyer 身份与正式账户认证边界 | PASS | `identity-links` 需 Buyer Session 已绑定同一 app_user；`confirm` 拒绝绑定到不同 app_user | REAL-HTTP + STATIC |

---

## 3. 关键测试文件

```text
apps/api/src/buyer/buyer-claim.service.test.ts       11 tests / FAKE-POOL
apps/api/src/buyer/buyer-session.service.test.ts     14 tests / FAKE-POOL
apps/api/src/buyer/buyer-http-wiring.test.ts          5 tests / REAL-HTTP
apps/api/src/buyer/buyer-wiring.test.ts               4 tests / MOCK-DIRECT
apps/api/src/buyer/buyer-session.guard.test.ts       3 tests / MOCK-DIRECT
apps/api/src/buyer/buyer-csrf.guard.test.ts           4 tests / MOCK-DIRECT
apps/api/src/buyer/buyer-cookie.test.ts               3 tests / MOCK-DIRECT
apps/api/src/buyer/buyer.ulid.test.ts                 3 tests / REAL-PURE
apps/api/src/buyer/buyer-migrations.static.test.ts    6 tests / STATIC
```

---

## 4. 不能解释为通过的事项

```text
真实 PostgreSQL advisory lock 并发行为: NOT RUN
真实 PostgreSQL UNIQUE violation 语义: NOT RUN
真实 Buyer Claim 端到端邮件验证码: NOT RUN（NoopBuyerClaimNotifier fail closed）
真实 Platform Session 作为 Buyer 正式账户认证: NOT ADOPTED / DECISION REQUIRED
0016/0017 Migration 执行与结构验收: NOT RUN
订单存在性/归属/邮箱匹配/已认领测试: BLOCKED BY IR-S1-001
```

本轮离线测试全部通过仅证明源码与测试在离线环境中可执行，不证明 S1 最终验收通过。
