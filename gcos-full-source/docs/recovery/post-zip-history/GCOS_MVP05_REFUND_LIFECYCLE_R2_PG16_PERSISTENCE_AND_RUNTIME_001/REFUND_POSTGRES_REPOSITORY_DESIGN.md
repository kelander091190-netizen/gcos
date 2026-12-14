# PostgreSQL Refund Repository Design — GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001

生成时间：2026-12-03  
性质：**设计与授权准备**。本文件不修改 R1 已验收业务语义，不新增源码实现，不连接数据库。

---

## 0. 目标

实现 `RefundRepositoryPort`，把 R1 的 in-memory 行为替换为真实 PostgreSQL 持久化，同时保持：

1. `RefundService` 业务规则不变。
2. `RefundLedgerPort` 仍只接受 `tenantId + refundId`。
3. generation 只由业务状态转换推进。
4. 累计额由服务端从持久化退款记录计算。
5. 状态转换、transition、audit、ledger posting、revoke task 在同一 DB 事务内闭合。

建议新增文件（仅授权后创建）：

```text
apps/api/src/refund/adapters/postgres-refund.repository.ts
apps/api/src/refund/adapters/postgres-entitlement-revocation.adapter.ts
apps/api/src/refund/refund-postgres.test.ts（或等价定向测试）
apps/api/src/refund/refund-postgres-it.test.ts（隔离 PG16 集成测试，授权后）
```

允许的接线修改（授权后）：

```text
apps/api/src/refund/refund.module.ts
apps/api/src/app.module.ts（若 DI 绑定必须在此完成）
```

不得修改：

```text
refund.service.ts
refund.state-machine.ts
refund.evidence.ts
refund.types.ts
refund.ports.ts（除新增实现不需要改端口）
financial-ledger/** 冻结业务语义
packages/contracts/** 冻结语义
```

---

## 1. 连接与租户上下文

### 1.1 连接身份

- 使用应用既有 `APP_DB_PASSWORD` 唯一规范键加载凭证。
- 禁止 `psycopg2 password=...` 明文或把密码写入源码/日志/测试夹具。
- 使用隔离 PG16 测试库；目标数据库名必须由创始人授权书明确指定。
- 连接后断言 `current_database()` 等于授权目标；不一致立即 fail-closed。
- 迁移使用库级 advisory lock；Repository 运行态不得自解锁、不得调用 `pg_terminate_backend`、不得代他人解锁。

### 1.2 租户上下文

每个租户请求必须经既有 `withTenant(tenantId, ...)` 建立：

```sql
SET LOCAL app.tenant_id = <tenantId>;
```

Repository 不得接受调用方传入的 tenantId 作为信任根；平台操作另行使用 `app.refund_platform='1'` 和专用平台 session。

---

## 2. `RefundRepositoryPort` 映射总表

| 端口方法 | PostgreSQL 实现 | 事务要求 |
|---|---|---|
| `seedOrderContext` | 测试夹具专用；向现有订单/商品/entitlement 表插入合法上下文 | 仅测试环境，生产路径禁用 |
| `getOrderContext` | `SELECT gcos_refund_load_order_context($1,$2)` | 租户上下文已建立 |
| `findOrderContextByOrderId` | 平台/内部路径先解析 tenant_id，再调用上述函数；禁止无 tenant 跨库扫描 | 平台上下文或可信内部调用 |
| `withOrderItemLock` | `BEGIN; SELECT id FROM public.order_item WHERE tenant_id=$1 AND id=$2 FOR UPDATE; work(); COMMIT/ROLLBACK` | 同一事务；锁序最前 |
| `findByRequestIdempotency` | `SELECT gcos_refund_get_by_request_idem(key)` | 只读 |
| `findByEvidenceIdempotency` | 查 `refund_evidence_identity`；返回绑定 refund + first digest | 只读 |
| `indexEvidenceIdempotency` | `gcos_refund_record_evidence()` 的索引分支 | 确认阶段同事务 |
| `getFirstEvidence` | `SELECT first_evidence_sha256 FROM refund_evidence_identity WHERE refund_id=$1 AND provider_refund_reference=$2` | 只读 |
| `setFirstEvidence` | 插入 `refund_evidence_identity`；冲突时由函数检测同/不同 digest | 同事务；首摘要不可变 |
| `get` | `SELECT gcos_refund_get(refund_id, tenant_id)` | 只读；租户/平台上下文 |
| `insert` | `SELECT gcos_refund_insert_request(JSONB)` | 同事务；含初始 audit |
| `update` | `SELECT gcos_refund_transition(JSONB)` | CAS；generation +1 |
| `updateMetadata` | `SELECT gcos_refund_update_metadata(JSONB)` | generation 不变 |
| `listByTenant` | `SELECT gcos_refund_list_by_tenant(tenant_id)` | 只读 |
| `listByBuyer` | `SELECT gcos_refund_list_by_buyer(tenant_id, buyer_ref)` | 只读 |
| `appendAudit` | `SELECT gcos_refund_append_audit(JSONB)` | 与状态转换同事务 |

> `findOrderContextByOrderId` 是 R1 为买家无 tenantId 路径保留的端口。PG adapter 必须通过 server-side order → tenant 解析（例如受控 DEFINER 函数）完成，不得让调用方指定 tenantId。

---

## 3. `RefundOrderContext` 派生

`gcos_refund_load_order_context(tenant_id, order_id)` 必须返回 R1 所需字段：

| 字段 | 来源 |
|---|---|
| `tenantId` | 参数 + `public.gcos_tenant_id()` 断言 |
| `buyerRef` | `order_access` / guest trust anchor 的 server-derived buyer 引用 |
| `orderId` / `orderNo` | `customer_order` |
| `orderItemId` / `productId` | `order_item` |
| `orderStatus` | `customer_order.status`；必须 `paid` |
| `amountMinor` / `currency` | `order_item.amount_minor` / `pricing_currency` |
| `quoteSnapshot` | 可信 quote snapshot；来自 0024 journal/policy 允许来源，不接受 API 传入 |
| `originalJournalId` | 支付原始 journal |
| `arOutstandingMinor` | 可信账务上下文 |
| `entitlementId` / `entitlementStatus` | `delivery_entitlement` |
| `fulfillmentSignal` | 既有履约信号；`CANDIDATE` 不可退款 |

若 `fulfillmentSignal='CANDIDATE'`、订单不是 `paid`、币种不一致或 entitlement 上下文缺失，函数在事务内 fail-closed。

---

## 4. 申请退款：`requestRefund()`

事务步骤：

1. `withOrderItemLock(tenantId, orderItemId)`：锁定 `order_item` 行。
2. 查询 `findByRequestIdempotency(key)`：
   - 存在且金额/币种/理由一致 → 返回首次记录。
   - 存在但内容不同 → `REFUND_STATE_CONFLICT`。
3. 派生 `context`，校验订单可退、买家绑定、币种。
4. 计算 `occupied = gcos_refund_occupancy(tenantId, orderItemId)`。
5. 检查：
   - `occupied + amount <= order_item.amount_minor`
   - `occupied + amount <= principal_minor`
6. 插入 `refund_request`（status=`REQUESTED`, generation=1, reserved_minor=0）。
7. 写初始 `refund_audit_log`（action=`REQUEST`）。
8. 提交。

失败路径整体回滚，不保留预留、不产生审计半成品。

---

## 5. 状态转换：`update()` / `gcos_refund_transition()`

输入 JSONB 建议字段：

```text
refund_id, tenant_id, from_status_expected, to_status,
actor_type, actor_id, reason_code, evidence_sha256, idempotency_key
```

原子步骤：

1. `SELECT ... FROM public.refund_request WHERE refund_id=$1 AND tenant_id=$2 FOR UPDATE`。
2. 校验 `status = from_status_expected`。
3. 校验 `generation = expected_generation`（若调用方提供）。
4. 查 `refund_allowed_transition`，确认 `from → to` 允许；`manual_only` 要求 `actor_type='PLATFORM'`。
5. 若目标占用额度：
   - 重新计算同 order item 的占用；
   - `occupied + amount <= order_item.amount_minor` 且 `<= principal_minor`；
   - 失败抛 `REFUND_NOT_ALLOWED` / `REVERSAL_LIMIT_EXCEEDED`。
6. 更新 `refund_request`：
   - `status=to`
   - `generation=generation+1`
   - `reserved_minor=amount_minor` for `APPROVED/PROCESSING/UNKNOWN`，否则 0
   - `updated_at=now()`
7. 插入 `refund_status_transition` 与 `refund_audit_log`。
8. 返回新 `RefundRecord`。

重复转换由唯一键和 CAS 拒绝，错误码统一 `REFUND_STATE_CONFLICT`。

---

## 6. 元数据写入：`updateMetadata()`

`submitRefund()` 与 `finalizeSuccess()` 在状态转换后写 Provider/Ledger 字段。该函数必须：

- 不做 `generation + 1`。
- 使用 `WHERE generation = record.generation` 保证不覆盖更晚状态。
- 只允许更新白名单字段：
  ```text
  provider_status, provider_refund_reference, provider_fund_source,
  evidence_digest, ledger_status, ledger_journal_id,
  is_full_refund, entitlement_revoked, cumulative_refund_minor,
  updated_at
  ```
- 禁止更新 `status`、`amount_minor`、`principal_minor`、`idempotency_key`、`tenant_id`、`order_item_id`。

这修复 R1 曾出现的“transition 后 generation 已推进，却用旧 generation 写 metadata 被 CAS 拒绝”问题。

---

## 7. Evidence 幂等与冲突

### 7.1 键语义

R1 `refundEvidenceIdempotencyKey()`：

```text
refund-evidence:<tenantId>:<refundId>:<providerRefundReference>
```

**不含 digest**。有效幂等身份由“键 + 首次摘要”组成：

- 同键同摘要 → DUPLICATE_NOOP。
- 同键不同摘要 → `EVENT_ID_CONFLICT`；业务层转 `UNKNOWN` / `needs_review`；首摘要保持不变。

### 7.2 DB 写入顺序

1. `findByEvidenceIdempotency(key)`。
2. 命中且摘要一致 → 返回首次 refundId，不写新事件。
3. 命中但摘要不同 → 抛冲突，不改首摘要，不记账、不撤销。
4. 未命中 → 检查 `(refund_id, provider_refund_reference)` 首摘要：
   - 有且不同 → 冲突；
   - 无 → 插入 identity。
5. 之后才允许确认状态转换与 posting。

---

## 8. 累计额与账务集成

### 8.1 服务端累计

`gcos_refund_occupancy(tenantId, orderItemId)`：

```sql
SELECT COALESCE(SUM(amount_minor), 0)
FROM public.refund_request
WHERE tenant_id = $1
  AND order_item_id = $2
  AND status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED');
```

`RefundLedgerIntegrationService.postRefundSucceeded()` 只允许把该函数结果传给 0024 posting，不接受 API caller 的累计金额。

### 8.2 与 0024 一致性

- 0024 `financial_reversal_state.Rcum` 是已入账累计。
- 退款业务占用额是申请/确认时的可信累计。
- 两者不一致时：
  - 若业务累计 > 账务累计且尚未 posting：允许继续 posting；
  - 若业务累计 < 账务累计，或 generation 落后：fail-closed `REFUND_LEDGER_STATE_MISMATCH` / `POSTING_REJECTED`。
- 账务 posting 使用 0024 幂等键，与 `refundId` 同源。

---

## 9. Entitlement Revoke Adapter

`PostgresEntitlementRevocationAdapter.revokeAllForFullRefund()`：

1. 断言 `refund_request.status='SUCCEEDED'` 且 `is_full_refund=true`。
2. 查询或创建 `entitlement_revoke_task`，`UNIQUE(refund_id)` 保证一退款一任务。
3. 在事务内：
   ```sql
   UPDATE public.delivery_entitlement
      SET status='revoked'
    WHERE tenant_id=$1 AND order_id=$2 AND id=$3
      AND status='active';
   ```
4. 0 行更新视为 `alreadyRevoked=true`，不写第二条 revoke 审计。
5. 1 行更新写 task DONE 与 revoke audit。
6. 失败进入 `DEAD_LETTER` 或重试，不改变退款业务状态。

不得：

- 部分退款撤销。
- `APPROVED` / `PROCESSING` / `UNKNOWN` 撤销。
- 宣称已下载文件被收回。
- 宣称 presigned URL 立即失效。

---

## 10. 错误映射

| DB / Adapter 错误 | API 结果 |
|---|---|
| `REFUND_NOT_FOUND` | 404 |
| `REFUND_STATE_CONFLICT` / generation conflict | 409 |
| `REFUND_NOT_ALLOWED` / `REVERSAL_LIMIT_EXCEEDED` | 422 |
| `EVENT_ID_CONFLICT` | 409 + needs_review / UNKNOWN |
| `FINANCIAL_IDEMPOTENCY_CONFLICT` | needs_review |
| `REFUND_TENANT_MISMATCH` / platform context invalid | 403 |
| `REFUND_EVIDENCE_INVALID` | 422 |
| DB 连接/身份断言失败 | 500 fail-closed，不降级为 mock |

---

## 11. 测试策略

### 11.1 源码级

- 端口契约测试：所有 14 个方法存在且签名不变。
- SQL/函数白名单测试：更新字段不越界。
- 错误映射测试：上表逐项覆盖。
- SHA 边界测试：冻结文件与 R1 业务语义文件不变。

### 11.2 PG16 集成

- 真实 `SET LOCAL app.tenant_id` 与跨租户 0 行断言。
- 并发两事务申请同 order item 全额退款。
- 同键不同 digest 冲突。
- 重复确认不重复 posting / revoke。
- UNKNOWN 人工恢复证据与审计。
- 非空 Down fail-closed。
- 备份恢复后读取退款记录与审计链。

---

## 12. 设计结论

```text
POSTGRES REFUND REPOSITORY DESIGN: COMPLETE
R1 PORT COMPATIBILITY: FULL
R1 BUSINESS SEMANTICS CHANGE: NONE
GENERATION CAS: DESIGNED
SERVER-SIDE CUMULATIVE: DESIGNED
EVIDENCE FIRST-DIGEST IMMUTABILITY: DESIGNED
ENTITLEMENT REVOKE IDEMPOTENCY: DESIGNED
SOURCE FILES CREATED IN DESIGN PHASE: 0
DATABASE CONNECTION: NONE
```
