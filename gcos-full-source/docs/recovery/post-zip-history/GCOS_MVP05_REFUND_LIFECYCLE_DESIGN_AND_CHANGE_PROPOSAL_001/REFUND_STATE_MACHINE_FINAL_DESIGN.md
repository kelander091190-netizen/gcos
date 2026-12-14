# Refund State Machine — Final Design — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
性质：**设计完成（DESIGN COMPLETE），未实现（NOT IMPLEMENTED）**。本状态机是提案，不授权实现，不修改冻结 PAY-SM。
状态表示：退款业务状态（refund request 生命周期），与 PAY-SM 的支付事件状态、Financial Ledger 账务 kind 是**三个不同维度**，不得混同。

## 0. 三层状态边界（防止语义混淆）

| 层 | 状态集合 | 权威载体 | 本任务关系 |
|----|----------|----------|-----------|
| L1 支付事件层 | PAY-SM `fact.to` / `needs_review` 等（冻结） | `packages/contracts/src/payment-state-machine.ts` | **不改**；退款事件当前 UNSUPPORTED，解禁需 Decision Request |
| L2 账务层 | `POSTED` / `OBSERVED_ONLY` / `DUPLICATE_NOOP` / `REVERSAL_LIMIT_EXCEEDED` / `NEEDS_REVIEW` / `POSTING_REJECTED` | Financial Ledger `postRefundSucceeded` | **复用**；`APPROVED` / `SUCCEEDED` 不得直接等同 `POSTED` |
| L3 退款业务层 | 本文 9 状态 | 新增退款单表（Migration 0025 提案） | **本设计对象** |

原则：`APPROVED` = 业务批准，**不等于资金已退回**；`SUCCEEDED` = Provider 权威确认退款成功，此时才触发账务 POST 与 entitlement revoke。本地 Mock 退款不得宣称为真实资金退款。

## 1. 九状态定义

| 状态 | 含义 | 进入条件 | 资金语义 |
|------|------|----------|----------|
| `REQUESTED` | 买家已提交申请 | 买家凭证通过、订单可退、金额/累计校验通过、幂等新建 | 无资金动作 |
| `UNDER_REVIEW` | 商户/平台处理中 | 受理人认领，进入人工/规则审核 | 无资金动作 |
| `APPROVED` | 已批准退款 | 授权主体批准；锁定退款额度（预留累计上限） | **无资金动作**，仅承诺 |
| `REJECTED` | 已拒绝 | 授权主体拒绝，附理由 | 无资金动作 |
| `PROCESSING` | 退款执行中 | 已向 Provider 提交退款指令（或 Mock 通道执行中） | 已发起，**终局未定** |
| `SUCCEEDED` | 退款成功 | Provider 权威 confirmed evidence 通过验签与一致性核验 | 资金已退回（真实通道时）／Mock 为模拟成功（必须标记 `is_mock_refund`） |
| `FAILED` | 退款失败 | Provider 权威失败回执，明确终局 | 资金未退回，可重新申请 |
| `UNKNOWN` | 执行结果未知 | 结果不可判定／evidence 冲突／超时未决 | **fail-closed**，禁止自动重试/自动冲回 |
| `CANCELLED` | 申请取消 | 仅在规则允许（见 §3）由申请人在终局前取消 | 无资金动作 |

## 2. 合法转换矩阵

| from \ to | REQUESTED | UNDER_REVIEW | APPROVED | REJECTED | PROCESSING | SUCCEEDED | FAILED | UNKNOWN | CANCELLED |
|-----------|:---------:|:------------:|:--------:|:--------:|:----------:|:---------:|:------:|:-------:|:---------:|
| **REQUESTED** | — | ✓ 受理 | ✓ 直接批准（快速通道） | ✓ 拒绝 | — | — | — | — | ✓ 申请人撤回 |
| **UNDER_REVIEW** | — | — | ✓ 批准 | ✓ 拒绝 | — | — | — | — | — |
| **APPROVED** | — | — | — | — | ✓ 提交 Provider | — | — | — | ✓ 执行前撤回（额度释放） |
| **REJECTED** | — | — | — | — | — | — | — | — | — |
| **PROCESSING** | — | — | — | — | — | ✓ 权威成功 | ✓ 权威失败 | ✓ 结果不可判定 | — |
| **SUCCEEDED** | — | — | — | — | — | — | — | — | — |
| **FAILED** | ✓ 新申请（新 refundId） | — | — | — | — | — | — | — | — |
| **UNKNOWN** | — | — | — | — | ✓ 仅人工权威核验后恢复 | ✓ 仅人工权威核验后确认 | ✓ 仅人工权威核验后确认 | — | — |
| **CANCELLED** | — | — | — | — | — | — | — | — | — |

终态：`SUCCEEDED` / `REJECTED` / `FAILED` / `CANCELLED`。`UNKNOWN` 不是终态，但**只允许人工恢复路径**（§5）。
禁止：任何状态直接跳到 `SUCCEEDED`（必须经 PROCESSING）；`APPROVED → SUCCEEDED` 直跳（禁止，因为批准≠资金到账）；`REJECTED/FAILED/CANCELLED` 复活为同一 refundId。

## 3. 权限主体（RBAC 矩阵）

| 动作 | 买家（持 order token） | 商户（tenant session） | 平台（platform session） |
|------|:---:|:---:|:---:|
| 提交 REQUESTED | ✓ 仅本人订单 | — | — |
| 查询本人退款状态 | ✓ 仅本人订单绑定 refund | — | — |
| 查询关联订单退款 | — | ✓ 仅本 tenant 订单 | ✓ 跨 tenant 只读 |
| REQUESTED→UNDER_REVIEW/APPROVED/REJECTED | — | ✓ 仅本 tenant（**仅在授权规则确认后开放**） | ✓ |
| APPROVED→PROCESSING | — | 待裁定 | ✓（或授权 Worker） |
| PROCESSING→SUCCEEDED/FAILED/UNKNOWN | — | — | 仅平台/可信 Worker，基于 Provider 权威事件 |
| UNKNOWN 恢复 | — | — | ✓ 仅平台，附权威核验证据 |
| CANCELLED | ✓ 仅 REQUESTED/APPROVED 且未提交 Provider | — | — |

所有写操作强制 tenant 边界：tenant session 的 `app.tenant_id` 必须与退款单 `tenant_id` 一致；平台跨租户操作走独立 platform context 且写平台审计。买家无 tenant session，凭 `order_access` token 解析出 tenant/order 后限定查询范围。

## 4. 幂等规则

1. **申请幂等**：唯一键 `(tenant_id, order_item_id, idempotency_key)`（买家提供或服务端按 order+amount+窗口生成）；重复申请返回首次 refundId，不新建。
2. **确认幂等**：`(refund_id, target_state, provider_refund_reference)` 唯一；重复确认返回 `DUPLICATE_NOOP` + 首次结果，不重复产生账务（Financial Ledger 已有 `refund-succeeded` 幂等键，必须传入同一 `refundId` 与 `providerRefundReference`）。
3. **状态 CAS**：每次转换带 `expected_status` + `generation` 乐观锁；不满足则 `REFUND_STATE_CONFLICT`，禁止覆盖。
4. **账务幂等桥接**：`PROCESSING→SUCCEEDED` 时调用 `postRefundSucceeded`，其 `refundId` 必须等于业务退款单 ID，保证业务与账务幂等键同源。
5. **revoke 幂等**：`UPDATE delivery_entitlement SET status='revoked' WHERE order_id=$1 AND status='active'`，0 行视为成功（已撤销），与 Quote revoke 的 `WHERE revoked_at IS NULL` 模式一致。
6. **UNKNOWN 幂等**：同一 external_event_id 重复到达按 PAY-EI `EVENT_ID_CONFLICT` 语义 fail-closed，不改变状态也不产生账务。

## 5. 失败恢复与 UNKNOWN fail-closed

- `FAILED`：允许以**新 refundId** 重新申请；原退款单保留审计，不复活。
- `UNKNOWN`：
  1. 自动动作**全部禁止**：不自动转 SUCCEEDED、不自动调用 `postRefundSucceeded`、不自动 revoke entitlement、不自动重试 Provider。
  2. 必须进入人工权威核验：平台通过 Provider 查询接口（未来）或凭据取证，核验结果记入不可变审计（引用 evidence SHA-256）。
  3. 核验成功 → 人工写 `PROCESSING→SUCCEEDED` 并携带权威 evidence digest 触发账务；核验失败 → `FAILED`。
  4. UNKNOWN 期间的退款额度**保持预留**，防止同一订单并发超额退款。
  5. 账务层 `NEEDS_REVIEW` 与业务层 `UNKNOWN` 是不同层状态，不得互相自动推进。

## 6. 审计要求

每笔状态转换写 append-only `refund_status_transition`（Migration 0025 提案），字段含：
`refund_id / from_status / to_status / actor_type(BUYER|MERCHANT|PLATFORM|WORKER) / actor_id / tenant_id / reason_code / evidence_sha256 / idempotency_key / created_at`。
- 触发器禁止 UPDATE/DELETE（参照 0024 immutable guard）。
- 拒绝/UNKNOWN 必须写 reason_code；UNKNOWN 恢复必须引用权威 evidence。
- 与 `financial_audit_log` 通过 `refund_id` 可关联，但两本账各自不可变。
- 平台跨租户动作写独立平台审计，含操作者身份与理由。

## 7. 与冻结边界的关系

- 不修改 PAY-SM；退款事件解禁是 Decision Request DR-REF-003。
- `PROCESSING` 的 Provider 提交在 v1 仅允许 **Mock 通道**（`is_mock_refund=true`），真实 Provider 接入需单独授权；Mock 成功必须在 UI/API 显示 `MOCK_REFUND` 标识，不得宣称真实资金。
- 部分退款/全额退款语义见 `REFUND_BUSINESS_RULES.md`；状态机不区分两者，仅通过金额字段体现。
