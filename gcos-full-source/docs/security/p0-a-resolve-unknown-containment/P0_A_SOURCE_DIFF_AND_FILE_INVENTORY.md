# P0-A Source Diff and File Inventory

任务编号：`GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`  
比较基线：`I:/GCOS/GCOS_BACKUP_20261205_160933/source_code`  
当前工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`  
报告生成时间：2026-12-05T08:39:55Z

---

## 1. 变更文件清单

仅 `apps/api/src` 范围内发生源码变更。共 10 个文件：4 个新增、6 个修改。

| 类型 | 相对路径 | SHA-256 | Diff 行数 |
|---|---|---|---:|
| NEW | `apps/api/src/refund/refund-unknown-evidence.ts` | `fffdf4b7d483fa78c2fdb15d57699acfa853d928f56e8c04c8dbf2b8b01e163e` | 58 |
| NEW | `apps/api/src/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts` | `9fded3cca6568e35627e53e292e41111d77e564b42afababb2b1e5b47123265a` | 21 |
| NEW | `apps/api/src/refund/adapters/order-binding-unknown-recovery.adapter.ts` | `8283f66afb4973c8c493b9d73d1a5f986c7a0c1befd94b5ba155dc8aa9046ee1` | 22 |
| MODIFIED | `apps/api/src/refund/refund.module.ts` | `aa30cacd9040f9792912690095ac9e7604a852bcc57f7c3819f7cf1f040f7bad` | 92 |
| MODIFIED | `apps/api/src/refund/refund.ports.ts` | `01016ef0eab7f60f21947c4d994255f254405eabfd91595dee74ff58aee5f403` | 44 |
| MODIFIED | `apps/api/src/refund/refund.service.ts` | `569d9067a696a443ccac4e8441d05abc17030abb8710a3e40929bdf77158fcf6` | 327 |
| MODIFIED | `apps/api/src/refund/refund.tokens.ts` | `5f503265ffdbdffcd6a3eb51af60d96a56304b4575543f633df9c26577f96cd1` | 8 |
| MODIFIED | `apps/api/src/refund/tests/refund-flow.test.ts` | `e644081779608589d11c7a8b58c40a6ae0fade9bc01efdad1a08365dcdb2015c` | 108 |
| MODIFIED | `apps/api/src/refund/tests/refund-test-helpers.ts` | `06741c2def2dd2f370d369f1d9506b07d51fbea5191da0020806ce8f10b9ac1f` | 251 |
| NEW | `apps/api/src/refund/tests/refund-unknown-containment.test.ts` | `74f2f22c7ef19624b6b6f872c1ac88c30829ac789908dfad28ff75d36ee2a0a0` | 270 |

说明：

- `NEW` 表示备份基线中不存在、当前工作区新增的文件。
- `Diff 行数` 为 `diff -u` 输出行数，包含上下文和文件头，不是净新增行数。
- 没有 `apps/api/src` 之外的源码变更。

---

## 2. `resolveUnknown()` 关键差异

### 2.1 原实现核心行为

```ts
const record = await this.mustGet(input.refundId);
if (record.status !== 'UNKNOWN') throw ...
this.assertGeneration(record, input.expectedGeneration);
const digest = assertEvidenceDigestSafe(input.evidenceSha256);
const withEvidence = {
  ...record,
  evidenceDigest: digest,
  providerStatus: ...,
  providerFundSource: input.resolution === 'SUCCEEDED' ? 'GCOS_CASH_CLEARING' : record.providerFundSource,
};
if (input.resolution === 'SUCCEEDED') {
  return this.finalizeSuccess(...);
}
```

### 2.2 当前实现核心行为

```ts
const initial = await this.mustGet(input.refundId);
return this.repository.withOrderItemLock(
  initial.tenantId,
  initial.orderItemId,
  async () => {
    const record = await this.mustGet(input.refundId);
    if (record.status !== 'UNKNOWN') throw ...;
    this.assertGeneration(record, input.expectedGeneration);
    assertRefundTransition(record.status, input.resolution, 'PLATFORM');

    const digest = assertEvidenceDigestSafe(input.evidenceSha256);
    const context = await this.mustContext(record);
    const binding = await this.bindingLookup.getAuthoritative(record.tenantId, record.orderId);
    if (!binding) return this.denyUnknownRecovery('NO_AUTHORITATIVE_BINDING');

    this.assertBindingAuthority(record, context, binding);

    const evidenceResult = await this.evidenceLookup.retrieve({ ... });
    if (evidenceResult.kind !== 'AUTHORITATIVE') {
      return this.denyUnknownRecovery(evidenceResult.reasonCode);
    }
    this.assertAuthoritativeEvidence(record, binding, digest, evidenceResult, input.resolution);

    // providerFundSource is intentionally not written here.
    ...
  },
);
```

---

## 3. 新增验证点

`assertBindingAuthority()` 覆盖：

```text
factMode / status / journalId
tenant / order / orderItem / orderNo
evidenceMode / bindingId / bindingEvidenceSha256
paymentEventRef / financialEventId
quoteId / quoteHash
currency / amount / cumulative amount
ULID / digest / policy version / currency shape
canonical Binding digest recomputation
```

`assertAuthoritativeEvidence()` 覆盖：

```text
authoritative evidence digest == request digest
evidence tenant/order/orderItem/binding/paymentEventRef
evidence currency/amount
evidence refundReference == stored providerRefundReference
status not UNKNOWN / CONFLICT
status matches requested resolution
```

---

## 4. 冻结边界一致性

以下文件与前置完整备份逐字节一致：

| 文件 | 结果 |
|---|---|
| `apps/api/src/refund/refund.state-machine.ts` | OK |
| `apps/api/src/refund/refund.types.ts` | OK |
| `apps/api/src/refund/refund.errors.ts` | OK |
| `apps/api/src/refund/refund.evidence.ts` | OK |
| `apps/api/src/refund/refund.dto.ts` | OK |
| `apps/api/src/refund/platform-refund.controller.ts` | OK |
| `packages/contracts/src/payment-state-machine.ts` | OK |
| `apps/api/src/financial-ledger/domain/refund-policy.ts` | OK |
| `infrastructure/db/0027_mock_order_binding.sql` | OK |
| `infrastructure/db/0027_mock_order_binding.down.sql` | OK |
| `infrastructure/db/0025_refund_lifecycle.sql` | OK |

详见 `P0_A_FROZEN_BOUNDARY_REGRESSION_REPORT.md`。

---

## 5. 构建产物

独立编译输出目录最初生成为：

```text
apps/api/dist_p0a_20261205
```

为避免旧编译测试文件进入 Vitest 默认扫描范围，该目录已整体移动到工作区外：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_P0A_BUILD_OUTPUT_20261205
```

该移动不是备份删除，不涉及 `I:/GCOS`，不修改源码。
