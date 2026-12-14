# Refund Transaction Consistency Design — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
性质：**R2 实施设计**。本文件逐项回答任务书要求的 10 个技术问题；不包含已执行操作。

---

## 0. 一致性目标

R2 必须把 R1 的源码级一致性提升为真实 PostgreSQL 运行态一致性：

```text
退款业务状态 + Provider/Mock 事实 + 账务 posting + 状态转换 + 审计 + entitlement revoke
```

除事务后告警/通知外，核心写入必须同成功、同失败、同回滚。

---

## 1. PROCESSING 与 UNKNOWN 退款额度占用

权威占用状态集合沿用 R1：

```text
OCCUPYING = APPROVED, PROCESSING, UNKNOWN, SUCCEEDED
```

规则：

1. `APPROVED`：预留额度；不可退余额立即扣减。
2. `PROCESSING`：继续占用；不释放。
3. `UNKNOWN`：继续占用；禁止超时自动释放。
4. `SUCCEEDED`：转为实际累计占用。
5. `FAILED`：只有可信失败证据 + SHA-256 + 审计后才释放。
6. `REJECTED` / `CANCELLED`：释放。

禁止：

- `UNKNOWN → FAILED / SUCCEEDED` 自动迁移。
- 无证据失败释放。
- 因 24h 处理目标超时自动改状态。

DB 约束通过 `refund_allowed_transition.occupies_credit` 与 `gcos_refund_transition()` 检查实现。

---

## 2. 并发退款不得超过原始支付金额

### 2.1 锁序

所有涉及退款额度的写事务使用固定锁序：

```text
1. order_item 行锁（SELECT ... FOR UPDATE）
2. refund_request 行锁（SELECT ... FOR UPDATE）
3. refund_status_transition 插入
4. refund_audit_log 插入
5. 0024 financial_reversal_state / journal（仅 SUCCEEDED posting 路径）
6. delivery_entitlement（仅全额成功 revoke 路径）
```

禁止反向持有：

```text
entitlement -> refund_request
financial_reversal_state -> refund_request
audit -> refund_request
```

告警/通知通过事务后 outbox 投递，不在事务内跨模块等待。

### 2.2 上限检查

申请与批准均执行同一检查：

```text
occupied = SUM(amount_minor) over OCCUPYING states for this order_item
occupied + candidate.amount_minor <= order_item.amount_minor
occupied + candidate.amount_minor <= principal_minor
```

`principal_minor` 来自可信 quote snapshot / 原始 journal P0，不是调用方传入。

### 2.3 并发结果

两个事务同时对同一 order item 申请全额退款：

- 事务 A 获得 `order_item` 行锁，检查通过，创建 REQUESTED。
- 事务 B 阻塞；获得锁后重新读取占用，发现余额不足，抛 `REFUND_NOT_ALLOWED`。
- 不出现两笔占用同一本金。

两个事务同时确认同一 refund：

- `refund_request` 行锁 + generation CAS。
- 一者成功；另一者返回 DUPLICATE_NOOP 或 `REFUND_STATE_CONFLICT`。
- 不产生第二条 journal / observation / revoke task。

---

## 3. 累计退款额必须从可信持久化记录计算

唯一权威：

```sql
SELECT COALESCE(SUM(amount_minor), 0)
FROM public.refund_request
WHERE tenant_id = $tenant
  AND order_item_id = $order_item
  AND status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED');
```

约束：

- API caller 只传 `refundId`。
- `RefundLedgerIntegrationService` 从 repository 派生 cumulative。
- PostgreSQL adapter 调用 `gcos_refund_occupancy()`。
- 不接受 caller 提供的 `cumulativeRefundMinor`、`providerRefundConfirmed`、`providerFundSource`、`arOutstandingMinor` 等财务输入。
- `quoteSnapshot` 从服务端订单/账务上下文读取，不取请求体。

`financial_reversal_state.Rcum` 用于对账：

- Rcum 表示已入账冲回累计。
- 业务占用累计表示已批准/执行/成功的退款义务。
- 二者不一致时 fail-closed，禁止继续 posting。

---

## 4. 同幂等键不同 evidence digest 冲突隔离

### 4.1 键与摘要分离

R1 已经修正了“把 digest 拼入幂等键”的错误路径。R2 保持：

```text
idempotency_key = refund-evidence:<tenant>:<refundId>:<providerRefundReference>
```

摘要不进入 key。有效身份为：

```text
(idempotency_key, first_evidence_sha256)
```

### 4.2 冲突处理

| 场景 | 结果 |
|---|---|
| 键不存在 | 插入首摘要，继续确认 |
| 键存在，摘要一致 | DUPLICATE_NOOP，返回首次记录 |
| 键存在，摘要不同 | EVENT_ID_CONFLICT；首摘要不变；业务转 UNKNOWN；ledgerStatus=NEEDS_REVIEW；无 posting、无 revoke |
| 同 refund + providerRef 已有不同首摘要 | 同上，隔离 |

冲突必须：

- 写 `refund_audit_log`（action=`EVIDENCE_CONFLICT`）。
- 写 `refund_status_transition` 到 UNKNOWN。
- 产生告警 outbox（事务后）。
- 保留首次摘要与首次 journalId。

---

## 5. Ledger posting 与退款业务状态一致

### 5.1 事务边界

`PROCESSING → SUCCEEDED` 确认路径的核心事务：

```text
BEGIN
 1. lock refund_request + order_item
 2. derive cumulative from refund_request (server-side)
 3. resolve v1 posting policy (DR-REF-012)
 4. check cumulative <= principal_minor
 5. call 0024 posting with trusted inputs
 6. transition refund_request to SUCCEEDED (generation +1)
 7. append transition + audit
 8. if full refund: create/complete entitlement_revoke_task
 9. COMMIT
```

任一步失败：

```text
ROLLBACK
```

不得出现：

- 已 posting 但业务仍 PROCESSING。
- 业务 SUCCEEDED 但 posting 失败。
- 先撤销 entitlement 后 posting 失败。
- 只写审计不写状态，或只写状态不写审计。

### 5.2 v1 policy 强制

退款路径必须调用 `resolveV1PostingPolicy()`：

- 零费用 quote → `OBSERVED_ONLY`（无 reversal journal）。
- 带费用 quote → `POSTING_REJECTED / V1_REAL_REVENUE_POLICY_MISSING`。
- 业务层映射为 `NEEDS_REVIEW` / UNKNOWN。
- DR-M1A2-002 继续 OPEN。

### 5.3 账务状态独立

三套状态不得互相替代：

| 层 | 字段 |
|---|---|
| 资金事实 | `provider_status` |
| 业务状态 | `status` |
| 账务结果 | `ledger_status` |

---

## 6. 全额退款成功后 entitlement revoke 可靠

触发条件必须全部满足：

```text
status = SUCCEEDED
is_full_refund = true
occupied cumulative >= principal_minor
posting succeeded or OBSERVED_ONLY（无 needs_review / reject）
```

同事务动作：

1. `INSERT INTO entitlement_revoke_task ... ON CONFLICT (refund_id) DO NOTHING`。
2. 领取 task（如需要 worker 异步处理，则 task 必须已持久化为 PENDING）。
3. `UPDATE delivery_entitlement SET status='revoked' WHERE status='active'`。
4. 写 revoke audit。
5. task → DONE。

幂等：

- 0 行 entitlement 更新 = alreadyRevoked，不写第二条撤销审计。
- task `UNIQUE(refund_id)` 保证一退款一任务。
- 重复确认不会重复触发。

限制：

- 部分退款不撤销。
- UNKNOWN 不撤销。
- 不承诺收回已下载文件。
- 不承诺 presigned URL 立即失效；仅 900s TTL 自然收敛。

---

## 7. 重复事件不重复记账或撤销权限

四层防护：

| 层 | 机制 |
|---|---|
| 申请 | `UNIQUE(tenant_id, order_item_id, idempotency_key)` |
| Evidence | `refund_evidence_identity` 首摘要不可变 |
| 账务 | 0024 financial idempotency scope + refundId 同源 |
| Revoke | `UNIQUE(refund_id)` task + `UPDATE ... WHERE status='active'` |

结果：

- 重复申请 → 首次 refundId。
- 重复确认 → DUPLICATE_NOOP + 首次 journalId。
- 重复事件不同摘要 → EVENT_ID_CONFLICT，不重复 posting。
- 重复 revoke → alreadyRevoked，不产生第二条审计。

---

## 8. UNKNOWN 恢复保留证据与完整审计

### 8.1 进入 UNKNOWN

以下情况进入 UNKNOWN：

- Provider/Mock 结果不可判定。
- evidence digest 冲突。
- ledger posting 返回 needs_review。
- fund source 未决。

进入时：

- `status='UNKNOWN'`。
- `reserved_minor=amount_minor`。
- 无 posting、无 revoke。
- 写 transition + audit，包含 reason code 与 evidence（若有）。

### 8.2 人工恢复

仅平台：

```text
resolveUnknown(refundId, resolution, evidenceSha256, reasonCode, actorId)
```

要求：

- evidence SHA-256 格式合法。
- 权威证据来源由平台操作者核验；系统不伪造信任。
- `actor_type=PLATFORM`。
- 状态转换白名单只允许 `UNKNOWN → PROCESSING / SUCCEEDED / FAILED`。
- 写不可变 transition + audit。
- 恢复 SUCCEEDED 时重新走 §5 事务路径。
- 24h 为目标 SLA，超时不改变状态。

---

## 9. RLS 与最小权限

见 `REFUND_RLS_AND_PERMISSION_DESIGN.md`。核心：

- 6 张新表 ENABLE + FORCE RLS。
- 平台双门槛 `session_user` 成员 + `app.refund_platform='1'`。
- `gcos_app` / `gcos_test_app` 无直接表 DML。
- 所有 DEFINER 固定 `search_path`，REVOKE PUBLIC。
- 商户无审批路径；worker 不改业务状态。

---

## 10. Migration Up/Down 安全

见 `MIGRATION_0025_FINAL_DESIGN.md`。核心：

- Up 幂等，可重放。
- Down 非空 fail-closed：`REFUND_DOWN_REFUSED_NONEMPTY`。
- 空库 Down 严格逆序。
- 不改 0001–0024、不改冻结控制 SQL。
- 隔离注册 extension step_order 27；不声称权威注册。
- 备份恢复验证在隔离库执行。

---

## 11. 全局失败矩阵

| 故障点 | 期望 |
|---|---|
| 申请时余额不足 | 回滚；无退款单、无预留 |
| evidence 冲突 | UNKNOWN + audit；无 posting/revoke |
| 重复确认 | DUPLICATE_NOOP；首次结果 |
| v1 policy 拒绝 | UNKNOWN/needs_review；无 REAL journal |
| 累计超限 | REVERSAL_LIMIT_EXCEEDED；无状态推进 |
| posting 事务失败 | 整体回滚；无 SUCCEEDED、无 revoke |
| revoke 失败 | task 保留 PENDING/DEAD_LETTER；退款状态不回滚为 PROCESSING |
| worker 重复领取 | lease CAS；只有一个成功 |
| 跨 tenant 访问 | 0 行或 permission denied |
| 平台无 GUC | context required |
| Down 非空 | REFUND_DOWN_REFUSED_NONEMPTY |
| 备份恢复后 | 状态、generation、审计链、evidence 首摘要一致 |

---

## 12. 设计结论

```text
REFUND TRANSACTION CONSISTENCY DESIGN: COMPLETE
TEN TECHNICAL QUESTIONS: ALL ADDRESSED AT DESIGN LEVEL
CORE WRITE ATOMICITY: DESIGNED
POST-FAILURE ROLLBACK: DESIGNED
DUPLICATE POSTING / REVOKE PREVENTION: DESIGNED
UNKNOWN FAIL-CLOSED RECOVERY: DESIGNED
SQL / MIGRATION / DB EXECUTION: NONE
REAL PROVIDER / REAL FUNDS: NOT AUTHORIZED
```
