# S1 Findings Repair Final

**任务编号：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-FINDINGS-REPAIR-001`  
**任务性质：** S1 独立审计阻断问题定向修复  
**架构依据：** `FOUNDER_DECISIONS_FINAL.md — FINAL-1.0`  
**审计依据：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-INDEPENDENT-REVIEW-001`  
**日期：** 2026-12-01  
**最终状态：** `SOURCE REPAIR PARTIAL — IR-S1-002..005 CLOSED IN SOURCE; IR-S1-001 BLOCKED PENDING FOUNDER DECISION; S1 FINAL PASS NOT CLAIMED`

---

## 1. 修复边界

本轮只修复 S1 Buyer / Guest Session 相关源码与测试：

```text
修改应用源码: 3
新增/重写测试: 3
新增 Migration: 0
执行 SQL / Migration: 否
连接 PostgreSQL / Redis: 否
修改 0006 / 0013 / 0014: 否
修改 finalize 签名 / intent 白名单 / owner / ACL: 否
修改 PRD / 历史决策文件: 否
Credgen / T-08 / 真实凭证: 否
真实邮件 / 支付 / 资金操作: 否
启动 S2–S8: 否
删除或清理备份: 否
```

修改前基线：`S1_FINDINGS_REPAIR_PRE_SHA256.txt`，51 项。冻结决策文件、原 S1 实施报告、原 S1 独立审计报告、0016/0017 Migration 均未改写。

---

## 2. 逐项发现结论

| 发现 | 结论 | 说明 |
|---|---|---|
| IR-S1-001 | **BLOCKED / NOT CLOSED** | 当前 `customer_order` 无 `buyer_ref`、认领状态或订单创建时可信 Guest Principal 锚点；不能用 orderNo+email 弱比较绕过。已提交 `S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md`。 |
| IR-S1-002 | **CLOSED IN SOURCE** | buyer_ref 与 order_no 均使用 namespaced transaction advisory lock；identity link 改为普通 INSERT + `RETURNING`，不再 `ON CONFLICT DO NOTHING` 后返回成功；session 绑定与 link/token 写入处于同一事务；23505 映射为领域错误。真实 DB 并发未运行。 |
| IR-S1-003 | **CLOSED IN SOURCE** | 轮换通过单条受保护 UPDATE 消费旧 token，新会话继承原 `expires_at`，不再使用 `Date.now()+30d`；过期 session 无法轮换恢复。 |
| IR-S1-004 | **CLOSED IN SOURCE** | 旧 token 的撤销由 `UPDATE ... WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > now() AND risk_state=$2 RETURNING` 原子完成；只有 winner 能插入新 token。并发失败方得到明确的 revoked/expired/risk/invalid 错误。真实 DB 并发未运行。 |
| IR-S1-005 | **CLOSED IN SOURCE** | token_hash 改为请求绑定摘要 `claim-token:${requestId}`，不再使用确定性 `claim:${buyerRef}:${orderNo}`；重复请求返回同一有效 requestId 且不重发验证码；已使用/撤销 token 仅在同一 buyer_ref 已绑定同一 app_user 且验证码匹配时幂等成功；业务冲突不再落入通用 500。 |

“CLOSED IN SOURCE”仅表示源码与离线测试层面的发现关闭，不等同于 S1 最终验收通过，也不等同于真实 PostgreSQL 并发语义已验证。

---

## 3. IR-S1-001 阻塞证据

`infrastructure/db/0006_orders_delivery.sql:85-109` 中 `customer_order` 包含：

```text
id, tenant_id, order_no, store_id, product_id, status,
buyer_email, amount_minor, pricing_currency, product_name_snapshot,
is_mock_payment, paid_at, created_at, updated_at
```

没有：

```text
buyer_ref / claimed_by / claim_verified_at / verification_method / claim anchor
```

`infrastructure/db/0013_quote_fee.sql:620,682-685` 中 `gcos_quote_order_finalize` 接收 `p_buyer_email` 并写入 `customer_order.buyer_email`，该值来自调用方参数；`order_access` 只能证明 bearer token 与订单匹配，不能证明订单属于某个 Guest Principal。

因此，在禁止修改冻结 Migration、禁止重开 finalize、禁止启动 S2/S5 的边界内，无法建立“订单原本属于该 Guest Principal”的可信事实。本轮未加入弱校验。

---

## 4. 已实施修复

### 4.1 认领并发与幂等

文件：

```text
apps/api/src/buyer/buyer-claim.service.ts
```

关键变化：

```text
+ acquireClaimLocks(client, buyerRef, orderNo)
  SELECT pg_advisory_xact_lock(int4,int4)  // 先 buyer_ref，后 order_no，固定顺序
+ requestClaim 使用 request-bound tokenHash: claim-token:${requestId}
+ 重复请求查询仍有效 claim_token，返回原 requestId，不重发验证码
+ confirmClaim 普通 INSERT buyer_identity_link ... RETURNING id
- ON CONFLICT (buyer_ref) DO NOTHING 后仍返回成功
+ 23505 UNIQUE violation -> BuyerDomainError，不返回通用 500
+ 已使用 token 仅在 code 匹配且 link 已绑定同一 app_user 时幂等成功
```

### 4.2 会话轮换

文件：

```text
apps/api/src/buyer/buyer-session.service.ts
```

关键变化：

```text
- resolveSession() 在事务外读取旧 session，再 INSERT 新 session
+ 单条 UPDATE ... RETURNING 原子消费旧 token
+ WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > now() AND risk_state=$2
+ 新 session 的 expires_at = new Date(row.expires_at)
- new Date(Date.now() + BUYER_SESSION_TTL_MS)
```

### 4.3 正式账户认证边界

文件：

```text
apps/api/src/buyer/buyer.controller.ts
```

关键变化：

```text
confirm:
  若 req.buyer.appUserId 非 null，必须等于 req.auth.userId 才能继续。

identity-links:
  Buyer Session 必须存在且 appUserId === req.auth.userId。
  不再仅凭 Merchant Session 列出 Buyer identity links。
```

没有使用 `req.auth.tenantId`、`req.auth.role` 作为 Buyer 身份；没有挂载 PlatformGuard。

---

## 5. 认证边界评估

### 5.1 Merchant Session

现状仍保留 `SessionGuard` 作为正式账户 app_user 的窄桥：只读取 `req.auth.userId`，不读取 tenant/role 作为 Buyer 身份。该桥接仍依赖 Merchant Session 与 tenant membership 可用，属于架构耦合，已列入 Open Issues，并在 HTTP 层测试中被明确验证。

### 5.2 Platform Session

`PlatformGuard` 使用 `gcos_platform_session`，其角色来自平台管理域，面向平台管理员，不是 Buyer/正式账户登录凭证。将其直接作为 Buyer 正式账户认证会扩大管理面权限，不采用。需要独立 Buyer Account Session 时须提交架构决策请求。

### 5.3 决策请求

`S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md` 已提交，状态 `PENDING FOUNDER DECISION`，不授权实施。

---

## 6. 验证结果

```text
typecheck: PASS
Buyer 定向测试: 9 files / 53 tests PASS
全量离线 API 测试: 28 passed files / 11 skipped files
                   298 passed / 155 skipped / 453 total PASS
静态检查: 56 checks / 56 PASS / 0 FAIL
```

证据：

```text
FULL_API_TESTS.log
S1_FINDINGS_REPAIR_STATIC_CHECK.log
S1_FINDINGS_REPAIR_STATIC_CHECK_FINAL.log
S1_FINDINGS_REPAIR_TEST_MATRIX.md
```

测试分类与真实运行边界见 `S1_FINDINGS_REPAIR_TEST_MATRIX.md`。特别是：

```text
REAL-DB CONCURRENCY: NOT RUN
RUNTIME POSTGRESQL: NOT RUN
RUNTIME REDIS: NOT RUN
REAL EMAIL / PAYMENT: NOT RUN
```

Fake Pool 的并发竞争测试只是序列化状态模拟，不得解释为真实 PostgreSQL 并发验收。

---

## 7. 变更文件

### 应用源码

```text
apps/api/src/buyer/buyer-claim.service.ts
apps/api/src/buyer/buyer-session.service.ts
apps/api/src/buyer/buyer.controller.ts
```

### 测试

```text
apps/api/src/buyer/buyer-claim.service.test.ts
apps/api/src/buyer/buyer-session.service.test.ts
apps/api/src/buyer/buyer-http-wiring.test.ts        （新增）
```

### 报告与证据

```text
docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_FINDINGS_REPAIR_001/
```

SHA-256 清单：`S1_FINDINGS_REPAIR_CHANGE_MANIFEST.sha256`

---

## 8. 最终裁决边界

```text
IR-S1-001: BLOCKED PENDING FOUNDER DECISION
IR-S1-002: CLOSED IN SOURCE
IR-S1-003: CLOSED IN SOURCE
IR-S1-004: CLOSED IN SOURCE
IR-S1-005: CLOSED IN SOURCE

S1 FINAL PASS: NOT CLAIMED
INDEPENDENT REVIEW: REQUIRED
S2–S8: NOT AUTHORIZED
```

完成后停止，等待创始人审阅和下一步指示。不得将本报告解释为 S1 最终通过，也不得解释为真实数据库运行态验收。
