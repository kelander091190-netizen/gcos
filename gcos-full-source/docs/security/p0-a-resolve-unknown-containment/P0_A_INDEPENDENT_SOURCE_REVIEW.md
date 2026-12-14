# P0-A 独立源码复核报告

任务编号：`GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`  
关联实施任务：`GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`  
报告时间：2026-12-05T08:56:00Z  
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`  
对照备份：`I:/GCOS/GCOS_BACKUP_20261205_160933`  
复核性质：只读；未修改源码、测试、Migration、数据库、Provider 配置或生产部署。

---

## 1. 复核结论

```text
CURRENT_TYPESCRIPT_SOURCE_CONTAINMENT: EFFECTIVE
PRODUCTION_DI_DEFAULT_PATH: FAIL_CLOSED
ALTERNATE_SOURCE_PATHS_FOUND: NO_IN_CURRENT_SRC
STALE_COMPILED_ARTIFACT_RISK: YES
INDEPENDENT_UNQUALIFIED_PASS: NOT_GRANTED
```

独立复核确认：当前 TypeScript 源码中的 `resolveUnknown()` 已将 Binding、Context、金额、币种、Evidence Digest、权威状态、generation 与 order-item 锁纳入成功恢复前置条件，生产默认证据适配器返回 `UNAVAILABLE`。当前源码中不存在“任意 64-hex digest + 平台角色即可触发 `SUCCEEDED` 并写 `GCOS_CASH_CLEARING`”的路径。

但 `apps/api/dist/refund/refund.service.js` 与 `apps/api/dist_pre_final_20261204/refund/refund.service.js` 仍保留修改前的旧分支，且 `apps/api/package.json` 的 `start` 脚本为 `node dist/main.js`。因此，若直接运行既有 `dist` 而不重新构建并验证，旧风险逻辑仍可能被加载。这不影响“当前源码 containment 有效”的结论，但阻止本次独立验收给出无保留 PASS。

---

## 2. 复核范围与方法

本次复核不采用实施报告作为结论依据，而是独立执行以下检查：

1. 枚举当前 `apps/api/src` 中所有 `resolveUnknown` 调用点。
2. 读取 `refund.service.ts`、`refund.module.ts`、`platform-refund.controller.ts`、`refund.ports.ts`、`refund.tokens.ts`、新增 evidence 类型与两个新 adapter。
3. 逐行比对 P0-A 前置完整备份与当前源码的差异。
4. 搜索所有 `GCOS_CASH_CLEARING`、`providerFundSource`、`postRefundSucceeded`、`revokeAllForFullRefund` 写入/触发位置。
5. 搜索状态转换与 ledger posting 入口，确认是否存在绕过 `resolveUnknown()` 的替代路径。
6. 独立重跑定向负向测试与全量 API 源码测试。
7. 独立核对冻结边界文件哈希与 Buyer 失败归因。

---

## 3. `resolveUnknown()` 调用点

当前源码中的生产调用链只有一个：

```text
POST /api/v1/platform/refunds/:refundId/resolve-unknown
  -> PlatformRefundController.resolveUnknown()
  -> RefundService.resolveUnknown()
  -> repository.withOrderItemLock()
  -> bindingLookup.getAuthoritative()
  -> evidenceLookup.retrieve()
  -> finalizeSuccess() / transition()
```

源码调用点：

| 路径 | 性质 |
|---|---|
| `apps/api/src/refund/platform-refund.controller.ts:154` | 生产 HTTP 入口 |
| `apps/api/src/refund/platform-refund.controller.ts:162` | 生产调用 `RefundService.resolveUnknown()` |
| `apps/api/src/refund/refund.service.ts:410` | 生产实现 |
| `apps/api/src/refund/tests/refund-flow.test.ts` | 测试 |
| `apps/api/src/refund/tests/refund-unknown-containment.test.ts` | 测试 |

未发现 Worker、内部服务、异常处理分支或其他 Controller 直接调用 `resolveUnknown()`。

---

## 4. 当前生产实现的关键门禁

`RefundService.resolveUnknown()` 当前流程：

1. 先按 `refundId` 读取初始记录。
2. 使用 `repository.withOrderItemLock(initial.tenantId, initial.orderItemId)` 串行化。
3. 在锁内重新读取记录，避免 TOCTOU。
4. 检查：
   - 记录仍为 `UNKNOWN`；
   - `expectedGeneration` 匹配；
   - `assertRefundTransition()` 允许 `UNKNOWN -> resolution`；
   - evidence digest 为安全 64-hex；
   - `mustContext()` 返回退款上下文；
   - Binding 存在且 `factMode=MOCK_ONLY`、`status=ACTIVE`、`journalId=null`；
   - tenant、order、orderItem、orderNo、quote、paymentEvent、financialEvent、金额、币种一致；
   - Binding digest 可由 `mockOrderBindingDigest()` 重算一致；
   - 权威证据端口返回 `AUTHORITATIVE`；
   - 证据 digest、tenant、order、item、binding、paymentEventRef、refundReference、币种、金额与请求一致；
   - 权威状态不是 `UNKNOWN` / `CONFLICT` 且与 resolution 一致。
5. 任一失败调用 `denyUnknownRecovery()`，抛出 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`，状态保持 `UNKNOWN`。
6. 成功路径明确不再写 `providerFundSource: 'GCOS_CASH_CLEARING'`。

关键代码事实：

```ts
// Deliberately do NOT set providerFundSource here. Mock binding evidence
// and a platform decision are not a fund-source fact.
```

---

## 5. 生产默认适配器

`apps/api/src/refund/refund.module.ts` 当前装配：

```ts
imports: [FinancialLedgerModule, OrderBindingModule, PlatformModule]
```

新增 provider：

```ts
{ provide: REFUND_UNKNOWN_RECOVERY_BINDING, useClass/factory: OrderBindingUnknownRecoveryAdapter }
{ provide: REFUND_UNKNOWN_RECOVERY_EVIDENCE, useClass: FailClosedUnknownRecoveryEvidenceAdapter }
```

`FailClosedUnknownRecoveryEvidenceAdapter.retrieve()` 当前无条件返回：

```ts
{
  kind: 'UNAVAILABLE',
  reasonCode: 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
}
```

因此，在当前生产默认配置下，UNKNOWN 恢复无法取得 `AUTHORITATIVE` 证据，无法进入 `finalizeSuccess()`。

---

## 6. 源码差异核验

当前工作区与前置备份相比，P0-A 共涉及 10 个源码/测试文件：

| 类型 | 文件 |
|---|---|
| NEW | `apps/api/src/refund/refund-unknown-evidence.ts` |
| NEW | `apps/api/src/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts` |
| NEW | `apps/api/src/refund/adapters/order-binding-unknown-recovery.adapter.ts` |
| NEW | `apps/api/src/refund/tests/refund-unknown-containment.test.ts` |
| MODIFIED | `apps/api/src/refund/refund.module.ts` |
| MODIFIED | `apps/api/src/refund/refund.ports.ts` |
| MODIFIED | `apps/api/src/refund/refund.service.ts` |
| MODIFIED | `apps/api/src/refund/refund.tokens.ts` |
| MODIFIED | `apps/api/src/refund/tests/refund-flow.test.ts` |
| MODIFIED | `apps/api/src/refund/tests/refund-test-helpers.ts` |

未发现 P0-A 修改扩散到 Buyer、Payment Intake、Financial Ledger、Migration 或 Provider 配置目录。

---

## 7. 替代路径检查

已检查以下可能绕过点：

- `platform-refund.controller.ts`：仍要求 `RequirePlatform('platform:refund:resolve')` 与 step-up，但二者只作为操作授权，不能替代权威资金证据。
- `refund.state-machine.ts`：仍保留冻结的 `UNKNOWN -> PROCESSING / SUCCEEDED / FAILED` 转换边；P0-A 未扩边，只在 `resolveUnknown()` 上加前置门禁。
- `finalizeSuccess()`：仍会调用 `ledger.postRefundSucceeded()`，但仅能从 `resolveUnknown()` 或正常退款成功路径到达。
- `MockRefundAdapter`：仍写入 `providerFundSource: 'GCOS_CASH_CLEARING'`，但属于 Mock 正常退款执行链路；UNKNOWN 恢复路径不再使用它。
- `RefundLedgerIntegrationService`：Binding-only 退款路径返回 `OBSERVED_ONLY`，不创建真实 reversal journal。
- Worker / 异常处理：未发现直接修改退款业务状态为 `SUCCEEDED` 且写 `GCOS_CASH_CLEARING` 的替代路径。

---

## 8. 陈旧构建产物风险

以下文件仍包含旧逻辑：

```text
apps/api/dist/refund/refund.service.js
apps/api/dist_pre_final_20261204/refund/refund.service.js
```

旧片段：

```js
providerFundSource: input.resolution === 'SUCCEEDED' ? 'GCOS_CASH_CLEARING' : record.providerFundSource
```

独立哈希：

| 文件 | SHA-256 |
|---|---|
| `apps/api/dist/refund/refund.service.js` | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` |
| `apps/api/dist_pre_final_20261204/refund/refund.service.js` | `e4d3d7f36af175ac25beb41776541b3c69f0e22847d3cda5e027806d8ff4d134` |
| `apps/api/package.json` | `62ea5570064a2c70fefffa09b83fdffc40db65ad67b63b96850a29296a075b1e` |

`package.json` 的 `start` 脚本：

```json
"start": "node dist/main.js"
```

结论：当前源码已隔离，但既有部署产物未同步。任何以 `dist` 为运行入口的部署都必须重新构建并重新验证后才能声称系统级隔离。

---

## 9. 独立复核判定

```text
SOURCE_REVIEW_STATUS: PASS_WITH_LIMITATION
CURRENT_SOURCE_BYPASS_FOUND: NO
STALE_RUNTIME_ARTIFACT_BYPASS_FOUND: YES
PROVIDER_AUTHORITATIVE_CONTRACT_CLOSED: NO
P0_04_FINAL_CLOSURE: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

该结论仅说明当前源码层面的 containment 有效，不代表 P0-04 最终关闭，不代表 F/G/H 已授权，不代表商业发布 READY。
