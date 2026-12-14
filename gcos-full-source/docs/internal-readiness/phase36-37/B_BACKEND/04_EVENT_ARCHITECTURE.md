# Phase36/37 B 组 04 — 事件架构（异步闭环收敛）

TASK_ID: `GCOS-PHASE36-37-B-EVENT-ARCH-004`
性质: 收敛确认 + 聚焦回归；复用既有闭环，未改生产源码。

## 1. 闭环主链路（真实源码）

```
Provider/Mock 事件
  → PaymentEventNormalizer（类型别名 + canonicalEventKey digest）
  → PaymentIntakeService.ingest()  [TenantGate → normalize → ExpectedEvidence(本地可信源) → reducePayment(冻结) → commitIntake 事务]
  → 依 fact.to==='succeeded' && CANDIDATE && APPLIED
  → SettlementPort.markPaidOnce()  [FOR UPDATE + 状态 CAS + ON CONFLICT DO NOTHING]
  → customer_order.status='paid' + delivery_entitlement + order_fulfillment_bridge
  → 账务观察/对账只读投影
```

## 2. 关键事件语义

- 事件规范化（`payment-event-normalizer.ts`）：L1 身份 `(provider, external_event_id)`；L2 内容摘要直接取冻结 PAY-SM 的 `canonicalEventKey`，确保 intake 层去重/冲突判定与 reducer 不漂移。`from` 字段不接受调用方传入。
- 期望证据（`order-expected-evidence.provider.ts:32-42`）：金额/币种/订单号来自已提交的 `checkout_attempt`+`customer_order`+`quote` 快照，服务端在 RLS 作用域内读取；**绝不回退事件自带证据**（防自证）。
- 审计与告警：`commitIntake` 事务内原子写 state/audit/alert/operation；`EVIDENCE_MISMATCH_QUARANTINE` 与 `EVENT_ID_CONFLICT` 均 `requires_alert=true`。

## 3. 崩溃恢复 / 重试 / 死信（本轮重点固化）

- Worker generation fencing（`payment-worker.ts:24-76`）：`claimTask` 以 generation 栅栏；崩溃 worker 持有过期 lease 无法 `completeTask`；只有 `tReap()` 能以新 generation 回收。
- 告警 Outbox（`alert-outbox.relay.ts`）：告警意图与业务事实同事务持久化；外部 IO 在事务/锁之外；失败 `maxAttempts`(默认3) 后 `DEAD_LETTER`；dedupe 只防重复入队，不声称非幂等通道 exactly-once。
- 固定恢复顺序（`recovery-orchestrator.ts:27-32`）：`T_REAP_THEN_TICK_THEN_RELAY` —— 栅栏先于 handler，外部投递不混入业务事务。
- 外部 IO 隔离：`NoopAlertTransport`（mode=`NOOP_NO_EXTERNAL_IO`），runtime 生产文件静态断言无 fetch/nodemailer/https.request（`runtime-static.test.ts`）。

## 4. 本轮聚焦回归（新增 `phase36-async-closure.test.ts`，6/6 PASS）

| # | 场景 | 断言 | 结果 |
|---|---|---|---|
| 1 | fact.to 唯一出口 | 仅 succeeded+CANDIDATE 结算 1 次；intent 阶段 0 次 | PASS |
| 2 | 重复投递 | 同 event id 重放 → DUPLICATE_NOOP，结算仍 1 次 | PASS |
| 3 | 迟到消息 | succeeded 后迟到成功/失败 → REJECTED_ILLEGAL，终态与结算不变 | PASS |
| 4 | 证据隔离 | 金额不一致 → EVIDENCE_MISMATCH_QUARANTINE=unknown_review，0 结算 | PASS |
| 5 | 重试/死信 | 失败先 RETRY_SCHEDULED，恢复后 SENT 恰好 1 次；超上限 DEAD_LETTER | PASS |
| 6 | 崩溃恢复 | T-reap 新 generation 回收，ghost completion 被拒；顺序 reap→tick→relay | PASS |

原始日志：`B_PHASE36_ASYNC_CLOSURE_TEST.log`（SHA256 `70edb781…da0b9903`）。

## 5. Webhook 事件架构（B-02 写入点契约）

- 写入点顺序（`provider-webhook.service.ts:66-169`）：resolveAdapter → verifyWebhook（验签）→ 服务端解析 tenant → `insertWebhookEvent`（业务去重）→ `append` 审计。**每次尝试都写审计，含失败**。
- 审计语义（重要，已纠正转 db-lead）：append-only，同一 providerEventId 允许多条（首次 RECORDED_PENDING_REVIEW + 重放 DUPLICATE_SUPPRESSED，测试 `provider-webhook-security.test.ts:86-113` 明确断言 2 条）。去重只在业务事件表，不在审计表。
- 当前审计默认 InMemory（`InMemoryWebhookAuditStore`）；PG 持久化（0054）已由 db-lead 实装并在 `providers.module.ts:35-46` 接线，我负责的写入点契约/幂等/去重行为不变。

### 5.1 B-02 稳定性只读复核（2026-12-13，交叉引用）
按 team-lead 通知对 0054 修正版做只读复核，确认以下不变量由源码/迁移落实（我未改任何 adapter/migration/DI 源码）：
- **同 event 审计多行**：`provider-webhook.service.ts` 对每次 ingest 调用 `auditStore.append()` 一次（验签失败 `:84`、租户未解析 `:114`、成功/重放 `:145`），重放不合并；`0054_phase36_webhook_audit.sql:67-72` 为**非唯一**索引 `(provider_id,provider_event_id,created_at)`，无 UNIQUE、无 ON CONFLICT；adapter `INSERT_SQL`(`:32-39`) 每行独立 ULID PK。测试 `provider-webhook-security.test.ts:107-112` 断言同 event 审计恰 2 条（RECORDED_PENDING_REVIEW + DUPLICATE_SUPPRESSED）。
- **业务事件只处理一次**：去重仍在 `store.insertWebhookEvent`（0036 `provider_webhook_event` 的 `(provider,event)` 唯一键），返回 `duplicate` 驱动审计 status；db-lead 隔离 PG16 §8 实测审计 2 行 / 业务事件 1 行。
- **gcos_app RLS**：`0054:87-104` ENABLE+FORCE RLS，tenant 分支 + fail-closed platform 双 GUC（USING=WITH CHECK 同谓词），`0054:109-111` gcos_app 仅 SELECT+INSERT，无 BYPASSRLS。
- **append-only**：`0054:80-82` BEFORE UPDATE/DELETE guard trigger；adapter 无 UPDATE/DELETE 路径；`authoritative` 由 `INSERT_SQL` 恒写 FALSE 且迁移 CHECK 约束强制（`:61-62`），仅存 payload SHA-256。
- 复核 SHA256：`0054_phase36_webhook_audit.sql`=`9c867174…3fc4ccb80`；`provider-webhook.service.ts`=`0404da8a…84010739`。db-lead 报告隔离 PG16 PASS=61 FAIL=0、adapter 单测 5/5、module 21 文件 111/111。

## 6. BullMQ 边界

BullMQ 仅用于文件扫描队列（`files/scan-queue.ts`，`new Queue('scan')`），与支付异步闭环不是同一套机制。支付闭环用 DB 任务表 + generation fencing，无真实队列进程、无网络出口。

## 7. 硬边界

所有事件产物 authoritative=false / NOT_LIVE / INTERNAL_SIMULATION / OBSERVATION_ONLY；无真实 Provider、无真实资金扣划、无钱包、无二清。
