# P0-A Security Test Report

任务编号：`GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`  
报告生成时间：2026-12-05T08:39:55Z

---

## 1. 测试结论

```text
TARGETED_TEST_STATUS: PASS
FROZEN_BOUNDARY_TEST_STATUS: PASS
FULL_API_SOURCE_SUITE_STATUS: PARTIAL_WITH_DISCLOSED_UNRELATED_FAILURE
INDEPENDENT_ACCEPTANCE_STATUS: NOT_GRANTED
```

定向退款与 Binding 测试：

```text
Test Files  8 passed (8)
Tests       61 passed (61)
```

完整 API 源码套件（排除历史构建目录）：

```text
Test Files  1 failed | 54 passed | 12 skipped (67)
Tests       5 failed | 530 passed | 159 skipped (694)
```

5 个失败均位于 `src/buyer/buyer-http-wiring.test.ts`，不属于 P0-A 调用链。该目录下 28 个源文件与 P0-A 前置完整备份逐字节一致，P0-A 未修改 Buyer 模块。失败保持原样披露，未为了得到 PASS 而修改测试或放宽断言。

---

## 2. 执行过的命令与结果

### 2.1 TypeScript 类型检查

```bash
pnpm -C "GCOS_WORKSPACE_20261127" --filter @gcos/api typecheck
```

结果：PASS，退出码 0。

### 2.2 定向退款与 Binding 测试

```bash
pnpm -C "GCOS_WORKSPACE_20261127" --filter @gcos/api exec vitest run src/refund src/order-binding
```

结果：

```text
✓ src/refund/tests/refund-flow.test.ts (19 tests)
✓ src/refund/tests/refund-unknown-containment.test.ts (15 tests)
✓ src/refund/tests/refund-ledger-integration.test.ts (6 tests)
✓ src/refund/tests/refund-policy-b.test.ts (7 tests)
✓ src/refund/tests/refund-controller.test.ts (4 tests)
✓ src/refund/tests/refund-evidence.test.ts (4 tests)
✓ src/order-binding/order-binding.domain.test.ts (2 tests)
✓ src/refund/tests/refund-state-machine.test.ts (4 tests)
```

### 2.3 全量 API 源码套件

```bash
pnpm -C "GCOS_WORKSPACE_20261127" --filter @gcos/api exec vitest run \
  --exclude "dist/**" \
  --exclude "dist_pre_final_20261204/**"
```

结果：530 passed / 5 failed / 159 skipped。失败项为 Buyer HTTP wiring 中 5 个既有断言，返回 500 而非预期的 401/403；与 P0-A 源码差异无关。

历史构建目录 `dist_pre_final_20261204` 中的旧 `.test.js` 会被 Vitest 默认扫描并报 0-test 文件错误；本次通过显式 exclude 排除，未删除任何历史构建产物。

### 2.4 独立目录编译

```bash
pnpm -C "GCOS_WORKSPACE_20261127" --filter @gcos/api exec tsc \
  -p tsconfig.json \
  --outDir dist_p0a_20261205
```

结果：PASS，退出码 0。输出目录已移动到工作区外 `GCOS_P0A_BUILD_OUTPUT_20261205`。

### 2.5 定向 ESLint

对 10 个 P0-A 变更文件运行 ESLint，结果 PASS，退出码 0，无 error/warning。

---

## 3. 新增安全负向测试矩阵

新增文件：

```text
apps/api/src/refund/tests/refund-unknown-containment.test.ts
```

| # | 场景 | 预期 | 结果 |
|---:|---|---|---|
| 1 | 记录不存在 | `REFUND_NOT_FOUND`，不调用证据端口 | PASS |
| 2 | 非 UNKNOWN 状态 | `REFUND_STATE_CONFLICT`，不新增 posting/revocation | PASS |
| 3 | generation 冲突 | `REFUND_STATE_CONFLICT`，证据端口零调用 | PASS |
| 4 | 生产 fail-closed 证据适配器 | `PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING` deny | PASS |
| 5 | Binding 缺失 | `NO_AUTHORITATIVE_BINDING` deny | PASS |
| 6 | 跨租户 Binding | `BINDING_TENANT_MISMATCH` deny | PASS |
| 7 | 订单不匹配 Binding | `BINDING_ORDER_MISMATCH` deny | PASS |
| 8 | Refund Context 与 Binding 不一致 | `BINDING_ID_MISMATCH` deny | PASS |
| 9 | 金额不一致 | `AMOUNT_MISMATCH` deny | PASS |
| 10 | 币种不一致 | `CURRENCY_MISMATCH` deny | PASS |
| 11 | Binding digest 无法重算 | `BINDING_DIGEST_UNVERIFIABLE` deny | PASS |
| 12 | 权威证据 digest 与请求 digest 不一致 | `EVIDENCE_DIGEST_MISMATCH` deny | PASS |
| 13 | 权威证据绑定不同 Binding | `AUTHORITATIVE_EVIDENCE_CONTEXT_MISMATCH` deny | PASS |
| 14 | 权威状态与 resolution 不一致 | `RESOLUTION_AUTHORITATIVE_STATUS_MISMATCH` deny | PASS |
| 15 | 重复/并发恢复（测试 stub 权威证据） | 仅一次成功、一次冲突；posting 1 次、revocation 1 次；后续 replay 仍为冲突 | PASS |

所有失败路径统一断言：

```text
business status remains UNKNOWN
ledgerStatus remains NOT_ATTEMPTED
providerFundSource remains UNKNOWN
ledger posting calls == 0
entitlement revocation calls == 0
```

正向并发测试使用测试专用 stub，不接真实 Provider、不代表 Provider API 能力；用于证明即使有权威证据 stub，order-item 锁也阻止重复 posting。生产适配器仍 fail-closed。

---

## 4. 冻结退款语义回归

| 测试文件 | 结果 |
|---|---|
| `refund-flow.test.ts` | 19/19 PASS |
| `refund-state-machine.test.ts` | 4/4 PASS |
| `refund-policy-b.test.ts` | 7/7 PASS |
| `refund-ledger-integration.test.ts` | 6/6 PASS |
| `refund-evidence.test.ts` | 4/4 PASS |
| `refund-controller.test.ts` | 4/4 PASS |
| `order-binding.domain.test.ts` | 2/2 PASS |

覆盖的既有语义包括：

- `REQUESTED -> UNDER_REVIEW -> APPROVED -> PROCESSING -> SUCCEEDED/FAILED/UNKNOWN`
- UNKNOWN 占用退款额度
- DUPLICATE 不改变业务状态
- 同 provider reference / 不同 digest 进入 `EVENT_ID_CONFLICT` / `UNKNOWN` / `NEEDS_REVIEW`
- Ledger v1 observation-only，无 reversal journal
- full refund 才撤销 entitlement
- Policy B 缺失权威证据时 422 fail-closed
- Binding canonical digest PostgreSQL/TypeScript 一致

---

## 5. 披露但不归因于 P0-A 的失败

`src/buyer/buyer-http-wiring.test.ts` 的 5 个失败均表现为请求返回 500 而非预期 401/403。P0-A 未修改 Buyer 目录、Session/CSRF Guard、RateLimit Guard 或 Buyer Controller。

哈希核对：

```text
current buyer files: 28
backup buyer files: 28
missing_in_backup: []
missing_in_current: []
diff: []
```

因此这些失败不作为 P0-A 回归失败，也不被静默忽略；记录为当前工作区既有/环境相关失败，需另行授权调查。

---

## 6. 测试结论

P0-A 所需的安全负向矩阵和冻结退款语义回归全部通过。完整 API 套件存在 5 个 Buyer HTTP wiring 失败，已披露且与 P0-A 源码 diff 无交集。未修改任何测试以放宽安全标准。
