# P0-A 安全负向测试独立核验报告

任务编号：`GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`  
报告时间：2026-12-05T08:56:00Z  
核验性质：只读重跑与证据审查；未修改任何测试或源码。

---

## 1. 独立重跑结果

### 1.1 定向安全与冻结语义测试

命令：

```bash
pnpm -C "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" --filter @gcos/api exec vitest run \
  src/refund/tests/refund-unknown-containment.test.ts \
  src/refund/tests/refund-flow.test.ts \
  src/refund/tests/refund-ledger-integration.test.ts \
  src/order-binding \
  src/financial-ledger/tests/posting-services.test.ts \
  src/financial-ledger/tests/domain.test.ts \
  --exclude "dist/**" \
  --exclude "dist_pre_final_20261204/**"
```

结果：

```text
Test Files  6 passed (6)
Tests       67 passed (67)
Duration    2.78s
```

### 1.2 新增 P0-A 负向测试

```text
apps/api/src/refund/tests/refund-unknown-containment.test.ts
15 / 15 PASS
```

### 1.3 当前完整 API 源码套件

命令：

```bash
pnpm -C "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127" --filter @gcos/api exec vitest run \
  --exclude "dist/**" \
  --exclude "dist_pre_final_20261204/**" \
  --reporter verbose
```

结果：

```text
Test Files  55 passed | 12 skipped (67)
Tests       535 passed | 159 skipped (694)
Duration    38.06s
```

---

## 2. 失败后统一状态断言

`expectStillUnknown()` 实际断言：

```ts
expect(after).toMatchObject({
  status: 'UNKNOWN',
  ledgerStatus: 'NOT_ATTEMPTED',
  providerFundSource: 'UNKNOWN',
});
expect(harness.stubLedger?.calls).toHaveLength(0);
expect(harness.entitlement.getCalls()).toHaveLength(0);
```

含义：

- 业务状态保持 `UNKNOWN`；
- 不写 `GCOS_CASH_CLEARING`；
- 不触发 Ledger posting；
- 不触发 entitlement revocation；
- 不产生重复 posting。

---

## 3. 任务书要求的 14 类场景逐项核验

| # | 场景 | 当前证据 | 判定 |
|---:|---|---|---|
| 1 | Binding 缺失 | `denies recovery when the authoritative binding is missing`，断言 `NO_AUTHORITATIVE_BINDING` 且零证据调用 | PASS |
| 2 | 跨 tenant | `denies a cross-tenant binding`，断言 `BINDING_TENANT_MISMATCH` | PASS |
| 3 | order 不匹配 | `denies a binding for a different order`，断言 `BINDING_ORDER_MISMATCH` | PASS |
| 4 | Refund Context 不匹配 | `denies a refund context that disagrees with the binding` | PASS |
| 5 | amount 不匹配 | `denies an amount mismatch between context and binding` | PASS |
| 6 | currency 不匹配 | `denies a currency mismatch` | PASS |
| 7 | Evidence Digest 不匹配 | `denies an authoritative evidence digest that does not match the request digest` | PASS |
| 8 | Provider 权威证据缺失 | 生产 `FailClosedUnknownRecoveryEvidenceAdapter` + `denies recovery when ... production fail-closed` | PASS |
| 9 | generation 不匹配 | `rejects a stale generation before authoritative evidence retrieval`，证据端口零调用 | PASS |
| 10 | 状态不允许 | `rejects a non-UNKNOWN refund without financial side effects` | PASS |
| 11 | 重复请求 | 重复/并发测试使用 stub 权威证据；第二次以 generation/状态冲突拒绝 | PASS |
| 12 | 并发恢复 | `serialises duplicate recovery and posts at most once when evidence is authoritative` | PASS in test harness |
| 13 | 事务失败和重试 | 幂等、`DUPLICATE_NOOP`、`FINANCIAL_IDEMPOTENCY_CONFLICT` 与 replay 测试间接覆盖 | INDIRECT_ONLY |
| 14 | 过账成功但调用响应丢失 | idempotency/replay 测试间接覆盖，无独立故障注入 | INDIRECT_ONLY |

### 3.1 未取得直接证据的两项

任务书特别要求“事务失败和重试”和“过账成功但调用响应丢失”。当前 P0-A 15 项测试没有以这两个名称单独出现。现有证据来自：

- `refund-flow.test.ts` 的 idempotency / replay 断言；
- `financial-ledger/tests/posting-services.test.ts` 的 `DUPLICATE_NOOP`、`FINANCIAL_IDEMPOTENCY_CONFLICT`；
- P0-A 并发测试中的最多一次 posting；
- `FinancialLedgerPostingService` 的幂等键与冲突处理源码。

因此判定为 `INDIRECT_ONLY`，不得升级为直接 PASS。需要后续在隔离 PG16 或故障注入环境中补充专项用例。

---

## 4. 并发安全解读

生产实现：

```ts
PostgresRefundRepository.withOrderItemLock()
  -> pg_advisory_xact_lock(hashtext(`${tenantId}:${orderItemId}`))
```

测试实现：

```text
in-memory repository Promise lock
```

结论：

- 业务逻辑层面，并发测试证明同一 order item 的恢复被串行化；
- 生产代码层面，advisory transaction lock 提供跨进程串行化设计证据；
- 本次未连接 PG16，未执行数据库运行态并发故障注入，不能把测试 Promise lock 当作跨进程并发安全证明。

---

## 5. Buyer HTTP wiring 失败与全量套件当前状态

实施阶段曾报告：

```text
Test Files  1 failed | 54 passed | 12 skipped (67)
Tests       5 failed | 530 passed | 159 skipped (694)
```

本次独立验收在同一源码基线上重跑：

```text
Test Files  55 passed | 12 skipped (67)
Tests       535 passed | 159 skipped (694)
```

同时单独重跑 `src/buyer/buyer-http-wiring.test.ts`：

```text
Test Files  1 passed (1)
Tests       8 passed (8)
Duration    1.46s
```

因此历史失败在当前独立环境下不可复现。详见 `P0_A_BUYER_FAILURE_ATTRIBUTION.md`。

---

## 6. 测试结论

```text
TARGETED_NEGATIVE_TEST_STATUS: PASS
UNKNOWN_RECOVERY_FAILURE_ASSERTIONS: PASS
CONCURRENCY_TEST_STATUS: PASS_IN_TEST_HARNESS
CROSS_PROCESS_CONCURRENCY_RUNTIME_STATUS: NOT_VERIFIED
TRANSACTION_RETRY_FAILURE_INJECTION: INDIRECT_ONLY
POSTING_SUCCESS_RESPONSE_LOST_INJECTION: INDIRECT_ONLY
FULL_API_SOURCE_SUITE_CURRENT_STATUS: PASS
INDEPENDENT_ACCEPTANCE_UNQUALIFIED_PASS: NOT_GRANTED
```

定向负向测试充分证明当前源码中的失败门禁不会推进金融状态；两项故障注入场景仅间接覆盖，旧 `dist` 产物仍未同步。因此不授予无保留 PASS。
