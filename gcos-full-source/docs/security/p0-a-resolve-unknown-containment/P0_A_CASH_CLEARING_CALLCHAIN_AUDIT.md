# P0-A `GCOS_CASH_CLEARING` 过账链路独立审计

任务编号：`GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`  
报告时间：2026-12-05T08:56:00Z  
审计性质：只读源码与调用链核验。

---

## 1. 核心结论

```text
UNKNOWN_RECOVERY_TO_CASH_CLEARING_IN_CURRENT_SOURCE: BLOCKED
UNKNOWN_RECOVERY_TO_LEDGER_POSTING_IN_CURRENT_SOURCE: BLOCKED_BY_FAIL_CLOSED_EVIDENCE
NORMAL_MOCK_REFUND_CASH_CLEARING_FIELD: PRESENT
STALE_DIST_UNKNOW_RECOVERY_CASH_CLEARING: PRESENT
SYSTEM_LEVEL_UNQUALIFIED_BLOCK: NOT_GRANTED
```

当前 TypeScript 源码中，`resolveUnknown()` 已不再设置 `providerFundSource: 'GCOS_CASH_CLEARING'`。生产默认证据适配器 fail-closed，因此当前默认配置下 UNKNOWN 恢复不能进入 `finalizeSuccess()`，也不会触发 Ledger posting 或 entitlement revocation。

但旧 `dist` 编译产物仍保留旧分支。本次只读任务未重建构建产物，也未修改或删除任何历史产物。

---

## 2. 当前源码中所有 `GCOS_CASH_CLEARING` 出现位置

搜索范围：`apps/api/src`，结果共 13 处。

| 文件 | 性质 | 与 UNKNOWN 恢复关系 |
|---|---|---|
| `financial-ledger/domain/refund-policy.ts:66` | 类型枚举 | 仅定义合法 fund source |
| `financial-ledger/tests/posting-services.test.ts:281,284,287` | 测试 | 不进入生产调用链 |
| `financial-ledger/adapters/in-memory-ledger.store.ts:137` | 类型约束 | 仅类型 |
| `financial-ledger/adapters/postgres-ledger.store.ts:189` | 类型约束 | 仅类型 |
| `refund/adapters/postgres-refund.repository.ts:45` | 持久化枚举 | 仅类型 |
| `refund/adapters/mock-refund.adapter.ts:32,41,59` | Mock 正常退款执行 | 不是 `resolveUnknown()` 的 UNKNOWN 恢复路径 |
| `refund/tests/refund-ledger-integration.test.ts:90` | 测试 | 不进入生产调用链 |
| `refund/tests/refund-test-helpers.ts:236,288` | 测试夹具 | 不进入生产调用链 |

关键判定：当前生产 `refund.service.ts` 中没有任何 `GCOS_CASH_CLEARING` 写入。

---

## 3. 正常 Mock 退款与 UNKNOWN 恢复必须区分

`MockRefundAdapter` 仍包含：

```ts
case 'SUCCESS':
  return {
    providerStatus: 'SUCCEEDED',
    providerRefundReference,
    evidenceDigest: digest,
    providerFundSource: 'GCOS_CASH_CLEARING',
    providerRefundConfirmed: true,
    reasonCode: 'MOCK_REFUND_SUCCESS',
  };
```

该路径属于 `requestRefund()` 的正常 Mock 退款执行链路。P0-A 的唯一目标是阻断“未经完整证据验证的 UNKNOWN 恢复成功及其后续过账链路”，并未授权重构正常 Mock 退款语义。

因此本次审计不将该字段本身判为 P0-A 失败，但明确记录：真实 Provider 接入后必须重新评估该字段是否代表真实资金事实来源。

---

## 4. 当前 `resolveUnknown()` 过账链路

```text
PlatformRefundController.resolveUnknown()
  -> RefundService.resolveUnknown()
    -> withOrderItemLock(tenantId, orderItemId)
      -> re-read refund record
      -> status/generation/transition checks
      -> bindingLookup.getAuthoritative()
      -> assertBindingAuthority()
      -> evidenceLookup.retrieve()
      -> assertAuthoritativeEvidence()
      -> finalizeSuccess() (only if all checks pass)
        -> ledger.postRefundSucceeded()
        -> entitlement.revokeAllForFullRefund() (only full refund)
```

`finalizeSuccess()` 的实际调用：

```ts
const posted = await this.ledger.postRefundSucceeded({
  tenantId: record.tenantId,
  refundId: record.refundId,
});
```

失败门禁：

```ts
if (evidenceResult.kind !== 'AUTHORITATIVE') {
  return this.denyUnknownRecovery(evidenceResult.reasonCode);
}
```

`denyUnknownRecovery()`：

```ts
throw new RefundDomainError(
  'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
  `REFUND_UNKNOWN_RECOVERY_DENIED:${reason}`,
  422,
);
```

生产默认适配器：

```ts
return { kind: 'UNAVAILABLE', reasonCode: 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING' };
```

结论：当前默认运行配置下，`resolveUnknown()` 无法到达 `finalizeSuccess()`。

---

## 5. Binding 与 Context 权威校验

`assertBindingAuthority()` 实际覆盖：

```text
factMode / status / journalId
tenant / order / orderItem / orderNo
evidenceMode / bindingId / bindingEvidenceSha256
paymentEventRef / financialEventId
quoteId / quoteHash
currency / amount / cumulative amount
ULID shape / 64-hex digest / policyVersion / currency shape
canonical Binding digest recomputation
```

`assertAuthoritativeEvidence()` 实际覆盖：

```text
evidence digest == request digest
evidence tenant / order / orderItem / binding / paymentEventRef
evidence currency / amount
evidence refundReference == stored providerRefundReference
status not UNKNOWN / CONFLICT
status matches requested resolution
```

`mockOrderBindingDigest()`使用 Binding 专用 canonical serializer，避免 PostgreSQL `json_build_object(...)::text` 的空格格式与 `JSON.stringify` 紧凑格式不一致导致 digest 误判。

---

## 6. Ledger posting 隔离

`RefundLedgerIntegrationService` 的 Binding-only 路径：

```ts
if (context.evidenceMode === 'MOCK_ONLY_ORDER_BINDING') {
  ...
  return { kind: 'OBSERVED_ONLY', journalId: null };
}
```

验证失败时：

```ts
return {
  kind: 'POSTING_REJECTED',
  reason: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
  journalId: null,
};
```

`FinancialLedgerPostingService.postRefundSucceeded()` 仍保留：

- Digest 格式校验；
- policy `NEEDS_REVIEW` fail-closed；
- idempotency conflict 判定；
- `DUPLICATE_NOOP` 处理；
- 冲突不重复过账。

结论：即使测试 stub 提供 `AUTHORITATIVE` 证据，Binding-only 退款仍保持 observation-only，不创建真实 reversal journal。

---

## 7. 并发与重复请求

生产仓储 `PostgresRefundRepository.withOrderItemLock()` 使用 PostgreSQL advisory transaction lock：

```ts
await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}:${orderItemId}`]);
```

这不是单纯进程内锁。测试仓储使用进程内 Promise lock，只能证明业务逻辑串行化，不能替代跨进程 PG16 运行态验收。

P0-A 负向测试包含重复/并发恢复场景，断言最多一次 posting 与 revocation。

---

## 8. 陈旧构建产物风险

| 文件 | 当前是否含旧 `GCOS_CASH_CLEARING` 分支 | 与备份一致 |
|---|---:|---:|
| `apps/api/dist/refund/refund.service.js` | 是 | 是 |
| `apps/api/dist_pre_final_20261204/refund/refund.service.js` | 是 | 是 |

哈希：

```text
e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134
```

`apps/api/package.json` `start` 脚本：

```json
"start": "node dist/main.js"
```

风险表述：

- 当前源码调用链已阻断；
- 当前 `dist` 产物未同步；
- 若部署直接运行 `start` 且未先重新 build，则旧逻辑可能被加载；
- 本任务只读且未授权构建/部署，因此未重建、未删除、未修正 `dist`。

---

## 9. 最终判定

```text
CURRENT_SOURCE_CALLCHAIN_STATUS: CONTAINED
DEFAULT_PRODUCTION_ADAPTER_STATUS: FAIL_CLOSED
LEDGER_POSTING_FROM_UNKNOWN_RECOVERY: NOT_REACHABLE_IN_CURRENT_SOURCE
STALE_DIST_RUNTIME_RISK: OPEN
P0_04_FINAL_CLOSURE: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

该审计只说明当前源码差异后的逻辑状态，不构成部署验收、Provider 权威证据合同验收或商业发布就绪证明。
