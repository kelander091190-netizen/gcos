# S1 Findings Repair Open Issues

**任务：** `GCOS-MVP05-S1-BUYER-GUEST-SESSION-FINDINGS-REPAIR-001`  
**状态：** `PARTIAL SOURCE REPAIR; S1 FINAL PASS NOT CLAIMED`

---

## O-01 — IR-S1-001 未闭合（P0，阻断）

当前 `customer_order` 无 `buyer_ref`、认领状态或订单创建时可信 Guest Principal 锚点。禁止修改冻结 `0006/0013/0014` 与启动 S2/S5 的前提下，不能建立“订单原本属于该 Guest Principal”的可信事实。

```text
状态: BLOCKED PENDING FOUNDER DECISION
决策请求: S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md
本轮是否实施弱校验: NO
```

---

## O-02 — 真实数据库并发未验收

advisory lock、原子 UPDATE、UNIQUE violation 映射均通过 Fake Pool 与静态断言，但没有真实 PostgreSQL 并发运行。

```text
RUNTIME-DB: NOT RUN
风险: 真实锁命名空间碰撞、事务隔离级别、死锁顺序需独立复核
```

---

## O-03 — Buyer 正式账户认证机制待裁决

当前 `confirm` 与 `identity-links` 仍需要 Merchant `SessionGuard` 提供 app_user id。本轮只增加“Buyer Session 必须已绑定同一 app_user”的边界检查，未把 Merchant tenant/role 当作 Buyer 身份，也未采用 Platform Session。

```text
PlatformGuard 评估: 平台管理域，不适合作为 Buyer 正式账户凭证
新增 Buyer Account Session: 需架构决策，不在本任务授权内
```



---

## O-04 — Merchant Session 耦合仍是架构债

`SessionGuard` 会要求 active tenant membership。因此 suspended tenant 的商户即使有 Buyer Session，也无法完成认领或列出 identity links。该行为未在 S1 内改写，因为会触碰正式账户认证架构。

---

## O-05 — 真实验证码通知器未启用

`NoopBuyerClaimNotifier` 仍 fail closed。本轮所有 claim 测试使用 Fake Notifier，没有真实邮件、短信或第三方投递。

---

## O-06 — 0016/0017 Migration 未登记/未执行

本轮没有新增 Migration，也没有执行任何 SQL。`buyer_session` / `claim_token` / `buyer_identity_link` 的真实表结构、列级 GRANT、RLS/权限与并发语义未在运行态验收。

---

## O-07 — 全量测试中的 DB-gated 用例仍跳过

全量离线 API 测试为 `298 passed / 155 skipped / 453 total`。skipped 项不代表通过；真实数据库相关验收仍需独立授权。

---

## O-08 — 独立复核仍必需

本任务不是独立审计。按任务书要求，修复证据必须提交独立复核，不得自行宣告 S1 最终通过。

```text
S1 FINAL PASS: NOT CLAIMED
INDEPENDENT REVIEW: REQUIRED
S2–S8: NOT AUTHORIZED
```
