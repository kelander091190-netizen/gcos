# Phase33 A 组报告：支付核心与交易集成（Payment Core Lead）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
权威工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
执行日期: 2026-12-13
结论: **A 组实施完成；定向测试 84 passed / 0 failed / 0 skipped；冻结边界未变。**

---

## 1. 冻结边界复核（实测 sha256sum）

执行前（与 `00_SHARED_BASELINE.md` §1 一致）:

| 文件 | SHA256（执行前） | SHA256（执行后） | 结论 |
|---|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 未变 ✅ |
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 未变 ✅ |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 未变 ✅ |

命令：
```
sha256sum packages/contracts/src/payment-state-machine.ts \
          apps/api/src/auth/session.guard.ts \
          apps/api/src/platform/platform.guard.ts
```

未修改 `payment.ts` / `webhook.ts` / `amount.ts`、0006/0013/0014/finalize 签名、intent 白名单、退款语义、Migration、`app.module.ts`、`database.module.ts`、`package.json`、`pnpm-lock.yaml`。未新增第二条“支付成功 → 履约”通道：`fact.to` 仍仅由 `payment-intake.service.ts` 消费，新增查询层只读投影其已写入的审计/状态记录。

---

## 2. 改动文件

### 新增（6 个）
| 文件 | 用途 |
|---|---|
| `apps/api/src/payment-intake/payment-core-phase33.test.ts` | 任务书 14.1 支付核心 16 个真实断言测试 |
| `apps/api/src/payment-intake/payment-query.service.ts` | 只读查询/时间线 service（getStatus / getTimeline / getDetail） |
| `apps/api/src/payment-intake/payment-query.dto.ts` | PaymentStatusDto / PaymentTimelineEntryDto / PaymentDetailDto |
| `apps/api/src/payment-intake/payment-query.controller.ts` | 【P33新增】只读路由控制器（待总负责人接线） |
| `apps/api/src/payment-intake/payment-query.service.test.ts` | 查询层 6 个测试（含只读性证明） |
| `apps/api/src/payment-intake/payment-query.controller.test.ts` | 控制器 3 个 token/参数门禁测试 |

### 修改（4 个，均为增量只读能力，不改冻结语义）
| 文件 | 改动 |
|---|---|
| `apps/api/src/payment-intake/payment-intake.store.ts` | Store 接口新增 `listAuditsByPaymentIntent(tenantId, paymentIntentId)` 只读方法 |
| `apps/api/src/payment-intake/in-memory-payment-intake.store.ts` | 实现该方法，按 `recorded_at_ms`+`audit_id` 升序返回审计副本 |
| `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | 实现该方法，`withTenant` RLS 作用域内查询既有 `public.payment_state_transition_audit`（0023 表，无新表/无 Migration） |
| `apps/api/src/payment-intake/index.ts` | 导出新增 DTO / service / controller |

---

## 3. 测试执行与真实结果

工作目录：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

### 3.1 新建核心测试单独执行
```
pnpm --filter @gcos/api exec vitest run src/payment-intake/payment-core-phase33.test.ts
```
结果：`Test Files 1 passed (1)`；`Tests 16 passed (16)`；exit 0。

### 3.2 定向全量（payment-intake 目录，最终一次）
```
pnpm --filter @gcos/api exec vitest run src/payment-intake
```
结果：`Test Files 13 passed (13)`；`Tests 84 passed (84)`；exit 0；**0 failed / 0 skipped**。

明细（vitest 输出）：
```
✓ src/payment-intake/postgres-payment-intake.store.test.ts (15 tests)
✓ src/payment-intake/payment-core-phase33.test.ts (16 tests)
✓ src/payment-intake/payment-intake.service.test.ts (10 tests)
✓ src/payment-intake/runtime/recovery-runtime.test.ts (7 tests)
✓ src/payment-intake/alert-outbox-worker.test.ts (5 tests)
✓ src/payment-intake/payment-query.service.test.ts (6 tests)
✓ src/payment-intake/payment-event-intake-migrations.static.test.ts (7 tests)
✓ src/payment-intake/integration/order-settlement.adapter.test.ts (5 tests)
✓ src/payment-intake/payment-query.controller.test.ts (3 tests)
✓ src/payment-intake/integration/order-expected-evidence.provider.test.ts (3 tests)
✓ src/payment-intake/payment-internal.controller.test.ts (3 tests)
✓ src/payment-intake/runtime/runtime-static.test.ts (3 tests)
✓ src/payment-intake/payment-internal.controller.di.test.ts (1 test)
```

按任务书要求，未跑全量 typecheck/lint/build（交 F 组集中回归）。

### 3.3 任务书 14.1 逐项映射（16 个真实断言）

| # | 场景 | 断言要点 | 结果 |
|---|---|---|---|
| 01 | 创建支付 | INTENT_CREATED → `processing`，不触发履约 | PASS |
| 02 | 重复创建（幂等键重复） | 同 `external_event_id` → `DUPLICATE_NOOP`，事件数仍为 1 | PASS |
| 03 | 幂等键内容冲突 | 同 key 不同金额 → `EVENT_ID_CONFLICT` → `needs_review` + 告警 + 首摘要不变 | PASS |
| 04 | 支付成功事件 | `PROVIDER_SUCCEEDED` → `succeeded` + `CANDIDATE` + 恰好 1 次 settlement | PASS |
| 05 | 支付失败事件 | `PROVIDER_FAILED` → `failed`，无履约，订单仍 unpaid | PASS |
| 06 | Webhook 验证失败（未映射类型） | `REJECTED` / `UNMAPPED_EVENT_TYPE`，不落库 | PASS |
| 07 | Webhook 验证失败（金额非法） | `REJECTED` / `INVALID_AMOUNT_MINOR` | PASS |
| 08 | Webhook 验证失败（缺币种） | `REJECTED` / `INVALID_EVENT_FIELD` | PASS |
| 09 | 重复 Webhook | 成功事件重放 `DUPLICATE_NOOP`，履约仍 1 次 | PASS |
| 10 | 迟到 Webhook 不覆盖终态 | succeeded 后迟到成功/失败均 `REJECTED_ILLEGAL`，状态/订单不变 | PASS |
| 11 | 金额不一致 | `EVIDENCE_MISMATCH_QUARANTINE` → `unknown_review`，审计 `EVIDENCE_INCONSISTENT` | PASS |
| 12 | 币种不一致 | 同上隔离，不履约，状态为 `unknown_review` | PASS |
| 13 | PAY-SM 冻结边界 | 直接调 `reducePayment`：mismatches 精确含 `CURRENCY` 不含 `AMOUNT_MINOR`；`stateOf(result) === fact.to` | PASS |
| 14 | Provider 超时不直接重付 | `TIMEOUT` → `unknown_review`，retrieve=processing 仍不履约；仅权威 retrieve=succeeded 后履约 1 次 | PASS |
| 15 | 支付状态非法转换 | 未创建即 failed → `REJECTED_ILLEGAL`，不落状态、不履约 | PASS |
| 16 | 支付状态与订单状态一致性 | succeeded↔paid；failed / unknown_review↔unpaid | PASS |

查询层另 9 个测试：Q1 未找到返回 `found=false/state=null`（不伪造状态）；Q2 状态反映冻结 PAY-SM；Q3 时间线按真实审计顺序投影；Q4 detail 汇总；Q5 跨租户三方法均被 TenantGate 拒绝；Q6 查询纯只读（store snapshot 不变）；C1 无 token fail-closed；C2 错 token/空 id 不查询；C3 正确 token 三路由均以 `(tenant_id, payment_intent_id)` 委托。

---

## 4. 接口需求（交总负责人集成，我未改 app.module.ts）

新增控制器 `PaymentQueryController`（`@Controller('internal/payments')`），对齐 `00_API_CONTRACT_AND_DEPENDENCY.md` §2.1 的 `【P33新增】` 登记：

| 方法 | 路径 | 返回 | 说明 |
|---|---|---|---|
| GET | `/internal/payments/:id` | `PaymentDetailDto` | 支付详情（状态 + 时间线） |
| GET | `/internal/payments/:id/status` | `PaymentStatusDto` | 支付状态（`found` + 可空 `state`） |
| GET | `/internal/payments/:id/timeline` | `PaymentTimelineEntryDto[]` | 状态转换时间线 |

- `:id` = `payment_intent_id`；`tenant_id` 取 query 参数；需 header `x-gcos-internal-token`（与 `PaymentInternalController` 同一 token gate）；TenantGate 在每次读前服务端校验。
- 建议在 `payment-intake.module.ts` 增加接线（此为共享接线，我未改）：
  - `controllers: [..., PaymentQueryController]`
  - providers 增：`{ provide: PaymentQueryService, inject: [PAYMENT_INTAKE_STORE, PAYMENT_TENANT_GATE], useFactory: (store: PaymentIntakeStore, gate: TenantGate) => new PaymentQueryService(store, gate) }`
  - `exports` 增 `PaymentQueryService`（如其他组需要）
- 无新增 Migration、无新表：`listAuditsByPaymentIntent` 只读既有 `payment_state_transition_audit`（0023）。
- 前端（E 组）如需展示，消费 `PaymentDetailDto.timeline` 即可，勿自行拼接支付成功语义。

---

## 5. BLOCKED / 未覆盖（如实披露）

1. `BLOCKED_SCOPE`：Provider 真实 Webhook HMAC 验签属 B 组；本组“Webhook 验证失败”仅覆盖 `PaymentEventNormalizer` 层字段/类型校验（未映射类型、非法金额、缺币种）。真实签名验证需 B 组 `provider-webhooks` 接线后由 F 组端到端验证。
2. `BLOCKED_INTEGRATION`：`PaymentQueryController` 尚未注册到 `app.module.ts`，路由当前不可通过 HTTP 访问；service/controller 已单测覆盖，需总负责人接线。
3. `BLOCKED_AUTH`：查询控制器 `tenant_id` 暂取 query 参数；生产应由 auth guard 注入租户上下文（TenantGate 已做服务端兜底校验）。
4. `BLOCKED_EXTERNAL`：`PostgresPaymentIntakeStore.listAuditsByPaymentIntent` 未连隔离 PG16 实跑（本组仅跑 InMemory + 定向单测）；SQL 镜像既有已审计的 `findAuditByExternalEvent`，请 F 组在隔离库回归时补跑。
5. 未跑全量 typecheck/lint/format/build（按任务书“只跑定向测试”约束），交 F 组集中回归。

---

## 6. 回滚方案

无数据库变更、无 Migration、无冻结文件改动。回滚步骤：

1. 删除 6 个新增文件（见 §2 新增列表，含本报告以外的测试/DTO/service/controller）。
2. 撤销 4 个修改文件的增量：
   - `payment-intake.store.ts`：删除 `listAuditsByPaymentIntent` 接口声明。
   - `in-memory-payment-intake.store.ts`：删除对应实现。
   - `postgres-payment-intake.store.ts`：删除对应实现。
   - `index.ts`：删除 3 行新增 export。
3. 若总负责人已接线，从 `payment-intake.module.ts` 移除 `PaymentQueryController` 与 `PaymentQueryService` provider/export。
4. 回滚后重跑 `pnpm --filter @gcos/api exec vitest run src/payment-intake` 确认恢复为原基线 59 passed / 10 文件。

数字核对（均以 vitest 实际输出为准，未虚构）：原基线 10 文件 59 测试；加入 `payment-core-phase33.test.ts`（16）与 `payment-query.service.test.ts`（6）后为 12 文件 81 测试；再加入 `payment-query.controller.test.ts`（3）后为最终 13 文件 84 测试。A 组净新增 25 个测试。
