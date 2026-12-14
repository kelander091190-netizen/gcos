# P0 Source Baseline and Callsite Inventory

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 A  
性质：只读源码与调用链核查  
结论：**SOURCE BASELINE INVENTORY: PASS_WITH_LIMITATIONS**  
说明：本文件只记录现状，不实施修复。所有路径均相对于工作区根目录 `ROOT`。

```text
ROOT = E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127
```

---

## 1. 核查范围与证据口径

本轮核查覆盖：

- `apps/api/src/payment-intake/`
- `apps/api/src/refund/`
- `apps/api/src/order-binding/`
- `apps/api/src/financial-ledger/`
- `apps/api/src/platform/`
- `apps/api/src/order/`、`apps/api/src/buyer/`
- `apps/api/src/common/`
- `apps/worker/src/`
- `packages/contracts/src/`
- `infrastructure/db/`
- `.github/workflows/ci.yml`
- `package.json`、`.env.example`、`AGENTS.md`、`RELEASE_ACCEPTANCE_POLICY.md`
- Post-E 安全审计交付目录：`docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_POST_E_SECURITY_CLOSURE_AUDIT_001/`

证据只来自当前工作区源码、配置、迁移文件、测试文件与审计报告。未连接数据库，未执行 SQL/Migration，未调用 Provider，未修改任何文件。

---

## 2. E 阶段与 Post-E 基线对照

### 2.1 E 阶段已冻结事实

- E 源码实施完成。
- `infrastructure/db/0027_mock_order_binding.sql` 及 Down 已完成隔离 PG16 UP/DOWN 生命周期验证。
- E 阶段 PG16 Runtime 为 12/12 PASS，但报告使用 `PASS_WITH_DISCLOSED_HARNESS_ERROR`，不得包装为无瑕疵 PASS。
- 当前正式备份：`GCOS_BACKUP_20261204_170702`，为 CURRENT。
- PAY-SM、PAY-EI、Financial Ledger v1、Refund R2 冻结边界不变。
- F/G/H 未授权。

### 2.2 P0 缺口基线

| 编号 | 审计语义 | 审计判定 | 本轮源码复核 |
|---|---|---:|---|
| GAP-P0-01 / SEC-11 | M8 Go/No-Go 发布门禁 | FAIL | 复核一致：CI 不是发布门禁，缺 baseline manifest、Git/tag、浏览器 E2E、创始人签核 |
| GAP-P0-02 / SEC-07 | Provider Webhook 签名、时间窗口、重放保护、密钥轮换 | FAIL | 复核一致：仅有内部 token，无 Provider 验签、无时间窗、无密钥轮换 |
| GAP-P0-03 / SEC-03 | Provider Capability Registry 与全入口强制执行 | FAIL | 复核一致：无 Registry 表/服务/守卫；`PROVIDER_MODE`、`B_PATH_ENABLED` 无消费点 |
| GAP-P0-04 / SEC-02、SEC-10 | `resolveUnknown` 缺少 Binding 权威校验 | P0 风险 | 复核一致：仅校验 UNKNOWN 状态、generation、64-hex digest，即可写 `GCOS_CASH_CLEARING` |

P1 共 8 项、P2 共 3 项，均保持 OPEN，不因本设计阶段关闭。

---

## 3. SEC-07 / SEC-02：Webhook 与支付事件入口现状

### 3.1 真实入口

| 入口 | 方法/符号 | 文件与位置 |
|---|---|---|
| `POST /api/v1/internal/payment-events` | `PaymentInternalController.ingest()` → `PaymentIntakeService.ingest()` | `apps/api/src/payment-intake/payment-internal.controller.ts:22-33`；`apps/api/src/payment-intake/payment-intake.service.ts:54` |
| `POST /api/v1/internal/payment-events/worker/tick` | `PaymentInternalController.tick()` → `PaymentRecoveryWorker.tick()` | `payment-internal.controller.ts:35-39`；`apps/api/src/payment-intake/payment-worker.ts:24-72` |
| `POST /api/v1/internal/payment-events/worker/treap` | `PaymentInternalController.treap()` → `PaymentRecoveryWorker.tReap()` | `payment-internal.controller.ts:41-45`；`payment-worker.ts:74-76` |

全局前缀来自 `apps/api/src/config.ts:24` 与 `apps/api/src/main.ts:19`。三个入口都调用 `assertToken()`。

### 3.2 当前鉴权真实实现

文件：`apps/api/src/payment-intake/payment-internal.controller.ts`

关键证据：

```ts
/**
 * Internal, token-gated event intake for the authorized integration scope.
 * There is no Provider signature verification here and no production secret is
 * accepted; real Provider webhooks remain outside the current authorization.
 */
@Controller('internal/payment-events')
```

```ts
private assertToken(value: string | string[] | undefined): void {
  const configured = process.env.PAYMENT_EVENT_INTAKE_TOKEN;
  if (!configured || typeof value !== 'string' || value.length === 0) {
    throw new ForbiddenException('PAYMENT_EVENT_INTAKE_FORBIDDEN');
  }
  const left = createHash('sha256').update(value).digest();
  const right = createHash('sha256').update(configured).digest();
  if (!timingSafeEqual(left, right)) {
    throw new ForbiddenException('PAYMENT_EVENT_INTAKE_FORBIDDEN');
  }
}
```

结论：

- 这是内部静态 token 的常量时间比较。
- 不是 Provider 签名验证。
- 没有签名 Header、签名算法、密钥版本、密钥轮换、时间戳窗口或防重放语义。
- `PAYMENT_EVENT_INTAKE_TOKEN` 未在 `.env.example` 中声明，缺失时 fail closed。

### 3.3 时间窗口与重放

文件：`apps/api/src/payment-intake/payment-event-normalizer.ts`

证据：

```ts
...(raw.occurred_at ? { occurred_at: raw.occurred_at } : {}),
```

`occurred_at` 仅从请求体透传，当前没有格式校验、freshness 校验或时间容差校验。

文件：`packages/contracts/src/payment-state-machine.ts`

```ts
// canonicalEventKey 不含 occurred_at（投递时间不是事件内容，避免时间戳差异误判冲突）
```

结论：当前幂等摘要刻意排除 `occurred_at`，不存在时间窗口防重放机制。

### 3.4 已有幂等与冲突处理

当前存在三层幂等/冲突机制：

| 层级 | 文件与符号 | 行为 |
|---|---|---|
| PAY-SM | `packages/contracts/src/payment-state-machine.ts:449-461` `reducePayment()` | 同一 `external_event_id` 且摘要一致 → `duplicate`；摘要不同 → `conflict` |
| DB | `apps/api/src/payment-intake/postgres-payment-intake.store.ts:687-757` | `SAVEPOINT` + `provider_event_inbox` 唯一约束；重复判定 `DUPLICATE` / `EVENT_ID_CONFLICT` |
| Service | `apps/api/src/payment-intake/payment-intake.service.ts:210-234` | `DUPLICATE_NOOP`；冲突进入 `needs_review`，`fulfillmentSignal=NONE`，`settlement=NOT_ATTEMPTED` |

结论：幂等与冲突处理是真实实现，但它只能证明本地事件身份一致/冲突，不等同于 Provider 签名验证或 Provider 权威状态回查。

### 3.5 UNKNOWN 与恢复路径

文件：`apps/api/src/payment-intake/payment-intake.service.ts`

UNKNOWN 摄入：

```ts
if (commit.transactionResult === 'UNKNOWN') {
  await this.options.store.createTask({
    task_id: `${operation.operation_id}-recover`,
    type: 'RECOVER_UNKNOWN',
    ...
  });
  return {
    kind: 'INTAKE_UNKNOWN',
    transactionResult: 'UNKNOWN',
    fulfillmentSignal: 'NONE',
    settlement: 'NOT_ATTEMPTED',
    reason: 'COMMIT_RESULT_UNKNOWN_RECOVERY_PENDING',
  };
}
```

恢复：

```ts
async recoverUnknownOperations(): Promise<number> {
  for (const operation of await this.options.store.listUnknownOperations()) {
    const event = await this.options.store.getProviderEvent(...);       // 本地 provider_event_inbox
    const audit = await this.options.store.findAuditByExternalEvent(...); // 本地 audit
    if (!event || !audit) continue;
    await this.applySettlementFromAudit(operation, audit, event.first_summary);
    operation.status = 'CONFIRMED_COMMITTED';
  }
}
```

结论：

- 摄入端 UNKNOWN fail-closed 成立。
- 恢复端只读本地 `provider_event_inbox` 与 audit。
- 恢复时没有 Provider retrieve/query。
- 恢复时未重新调用 `OrderExpectedEvidenceProvider` 复核金额、币种、订单。
- 审计报告中的 `recoverUnknownOperations()` 行号区间与本轮核查有轻微差异：实际函数约为 `payment-intake.service.ts:253-274`，不影响结论。

### 3.6 Expected evidence 来源

文件：`apps/api/src/payment-intake/integration/order-expected-evidence.provider.ts`

当前唯一生产实现从本地表读取：

```sql
SELECT o.tenant_id, o.order_no, o.amount_minor,
       q.pricing_currency, q.transaction_currency
  FROM public.checkout_attempt a
  JOIN public.customer_order o ON o.id = a.order_id AND o.tenant_id = a.tenant_id
  JOIN public.quote q ON q.id = a.quote_id AND q.tenant_id = a.tenant_id
 WHERE a.id = $1 AND a.tenant_id = $2 AND a.status = 'succeeded'
```

返回对象中包含：

```ts
is_authoritative: true
```

结论：这是平台本地 trusted snapshot，不是 Provider 权威事实。审计 SEC-02 相关判断成立。

### 3.7 Webhook 契约与实现差异

- `packages/contracts/src/webhook.ts:2-3` 明示只是 contract types，未实现签名验证、持久化、ACK/handler flow。
- `packages/contracts/openapi.m1a2.yaml:11-22` 明示 webhook processing flow 不在授权范围，`paths: {}`。
- `docs/07_OPENAPI_P0.yaml:342-352` 已声明 `POST /provider/webhooks/{provider}`，summary 含 "Verify signature, persist inbox, fast ACK, async process"，但 `apps/api/src` 下无对应 Controller/Handler。

结论：准确表述应为“P0 契约层曾声明，但运行时未实现且未授权”，不能表述为“已经有 Webhook 实现”。

---

## 4. P0-04：`resolveUnknown` 与 Binding 现状

### 4.1 当前输入契约

文件：`apps/api/src/refund/refund.service.ts:46-53`

```ts
export interface UnknownResolutionInput {
  readonly refundId: string;
  readonly resolution: 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  readonly evidenceSha256: string;
  readonly reasonCode: string;
  readonly actorId: string;
  readonly expectedGeneration?: number;
}
```

输入没有 tenantId、orderId、amount、currency、bindingId、providerRefundReference、capability 字段。

### 4.2 当前 `resolveUnknown`

文件：`apps/api/src/refund/refund.service.ts:389-418`

```ts
async resolveUnknown(input: UnknownResolutionInput): Promise<RefundRecord> {
  const record = await this.mustGet(input.refundId);
  if (record.status !== 'UNKNOWN') {
    throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund is not UNKNOWN');
  }
  this.assertGeneration(record, input.expectedGeneration);
  const digest = assertEvidenceDigestSafe(input.evidenceSha256);
  const withEvidence: RefundRecord = {
    ...record,
    evidenceDigest: digest,
    providerStatus:
      input.resolution === 'SUCCEEDED' ? 'SUCCEEDED'
      : input.resolution === 'FAILED' ? 'FAILED'
      : 'PENDING',
    providerFundSource: input.resolution === 'SUCCEEDED' ? 'GCOS_CASH_CLEARING' : record.providerFundSource,
  };
  if (input.resolution === 'SUCCEEDED') {
    return this.finalizeSuccess(withEvidence, input.actorId, input.reasonCode, digest);
  }
  return this.transition(withEvidence, input.resolution, 'PLATFORM', input.actorId, input.reasonCode, digest);
}
```

当前仅校验：

1. 退款记录存在。
2. 状态必须为 `UNKNOWN`。
3. generation 匹配。
4. digest 是 64 位小写 hex。

`assertEvidenceDigestSafe()` 调用 `assertEvidenceDigest()`，后者只检查 `EVIDENCE_SHA256_RE = /^[a-f0-9]{64}$/`。

结论：SHA 字符串格式正确不代表证据真实；本地记录存在不代表 Provider 交易已确认。

### 4.3 状态推进副作用

文件：`apps/api/src/refund/refund.service.ts:509-577` `finalizeSuccess()`

- 调用 `ledger.postRefundSucceeded()`。
- 调用 `transition(...,'SUCCEEDED',...)`。
- 调用 `entitlement.revokeAllForFullRefund()`。

因此 `resolveUnknown(SUCCEEDED)` 不只是状态字段变化，会触发过账与撤权路径。

### 4.4 调用链

| 层级 | 文件与符号 |
|---|---|
| Web | `apps/web/src/lib/platform-api.ts:237-248` `refundResolveUnknown()` |
| Controller | `apps/api/src/refund/platform-refund.controller.ts:151-174` `PlatformRefundController.resolveUnknown()` |
| Guard | `PlatformGuard`、`CommercialPlatformGuard`；`@RequirePlatform('platform:refund:resolve')` |
| Step-up | `platform.service.ts:85-99` `verifyStepUp()` |
| DTO | `apps/api/src/refund/refund.dto.ts:79-99` `PlatformUnknownResolutionDto` |
| Service | `apps/api/src/refund/refund.service.ts:389` `resolveUnknown()` |
| Repository | `apps/api/src/refund/adapters/postgres-refund.repository.ts:476-524` |
| DB | `infrastructure/db/0025_refund_lifecycle.sql` `gcos_refund_transition()`、`gcos_refund_update_metadata()` |

未在 `apps/worker/src` 或 `scripts/` 中发现 `resolveUnknown` / `resolve-unknown` 调用。

### 4.5 E 阶段 Binding 可用事实

文件：`apps/api/src/order-binding/order-binding.domain.ts`

- `MockOrderBindingDigestInput`：14 个规范字段。
- `canonical()`：逐字符匹配 PostgreSQL `json_build_object(...)::text`。
- `mockOrderBindingDigest()`：SHA-256 摘要。
- `assertMockOrderBindingInput()`：校验 ULID、digest、金额、币种、policy、factMode、journalId 与摘要一致。

文件：`apps/api/src/order-binding/order-binding.service.ts`

```ts
getAuthoritative(tenantId, orderId) {
  const binding = await this.repository.get(tenantId, orderId);
  if (!binding) return null;
  if (binding.factMode !== 'MOCK_ONLY') return null;
  if (binding.status !== 'ACTIVE') return null;
  if (binding.journalId !== null) return null;
  return binding;
}
```

关键事实：`OrderBindingService.getAuthoritative()` 当前源码中没有调用方；`RefundModule` 未注入 `OrderBindingService` 或 `PostgresOrderBindingRepository`。

文件：`infrastructure/db/0027_mock_order_binding.sql`

关键函数：

- `public.order_settlement_evidence_binding`
- `gcos_order_binding_insert_v1(JSONB)`
- `gcos_order_binding_get_v1(TEXT, TEXT)`
- `gcos_refund_load_order_context_v2(TEXT, TEXT)`
- `gcos_order_binding_verify_v1(TEXT, TEXT, TEXT, TEXT)`
- `gcos_refund_insert_request_v2(JSONB)`

关键约束：

```sql
CONSTRAINT order_binding_tenant_order_uq UNIQUE (tenant_id, order_id),
CONSTRAINT order_binding_fact_mode_chk CHECK (fact_mode = 'MOCK_ONLY'),
CONSTRAINT order_binding_status_chk CHECK (status = 'ACTIVE'),
CONSTRAINT order_binding_v1_no_journal_chk CHECK (journal_id IS NULL)
```

`gcos_order_binding_verify_v1()` 已存在，但源码中没有应用调用，注释明确为 Future-F verifier，当前不授权 F 实现。

### 4.6 Refund Context Binding-only

文件：`infrastructure/db/0027_mock_order_binding.sql:376-504`

`gcos_refund_load_order_context_v2()` 只读取当前订单自身 Binding：

```sql
SELECT to_jsonb(b) INTO v_binding
  FROM public.order_settlement_evidence_binding b
 WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
   AND b.order_id = p_order_id::CHARACTER(26)
   AND b.fact_mode = 'MOCK_ONLY'
   AND b.status = 'ACTIVE';
```

无 Binding 时设置 `NO_AUTHORITATIVE_BINDING` 或 legacy explanation，不 fallback 到 Journal。

文件：`apps/api/src/refund/adapters/postgres-refund.repository.ts:164-202,298-315`

映射 `evidenceMode`、`bindingId`、`bindingEvidenceSha256`、`paymentEventRef`、`financialEventId`。

注意：`refundRecord()` 中 `bindingEvidenceSha256` 取自退款记录自身的 `r.evidence_digest`，不是直接来自 binding 表。这是后续设计必须明确的字段来源风险。

---

## 5. SEC-03：Capability Registry 与入口现状

### 5.1 不存在 Registry

全量核查结论：

- 无 `provider_capability`、`capability_registry`、`provider_config`、`provider_account` 表。
- 无 `getCapabilities` 调用。
- 无 Provider capability service 或 guard。
- `PROVIDER_MODE=mock`、`B_PATH_ENABLED=false` 仅存在于 `.env.example:39-41`，源码零消费。
- `MOCK_PAYMENT_ENABLED=false` 有真实运行时消费，但只覆盖订单创建/模拟支付。

### 5.2 当前真实运行时强制点

| 强制点 | 文件与符号 | 覆盖 |
|---|---|---|
| Mock payment 双条件 | `apps/api/src/common/deployment-environment.ts:73-77` `mockPaymentAllowed()` | `order.service.ts:226,391`；`buyer-order.service.ts:43` |
| 租户 RLS | `apps/api/src/db/database.module.ts` + `infrastructure/db/0001_auth_tenant.sql:82-90` | 租户数据访问 |
| PAY-EI token | `payment-internal.controller.ts:47-57` | 3 个 internal 路由 |
| 平台 RBAC | `apps/api/src/platform/platform.guard.ts:63-109`、`commercial-platform.guard.ts` | 平台后台路由 |
| Rate limit | `apps/api/src/common/rate-limit/*` | 部分 auth/public-order 路由 |

### 5.3 Provider 身份现状

文件：`apps/api/src/payment-intake/types.ts:21`

```ts
export type ProviderId = string;
```

文件：`apps/api/src/payment-intake/payment-event-normalizer.ts:107`

```ts
const provider = nonEmpty(raw.provider, 'provider');
```

结论：Provider 只校验非空，无白名单，无能力检查，无环境匹配。

### 5.4 真实或潜在调用入口清单

| 类别 | 入口 | 当前门禁 |
|---|---|---|
| HTTP API | `public/orders`、`public/orders/:orderNo/pay`、`buyer/orders`、`buyer/checkout` | `mockPaymentAllowed()`、session/CSRF、RateLimit |
| 退款 API | `merchant/refunds`、`platform/refunds/:id/submit`、`platform/refunds/:id/resolve-unknown` | SessionGuard / 平台 RBAC / step-up |
| 内部事件 | `internal/payment-events*` | `PAYMENT_EVENT_INTAKE_TOKEN` |
| Worker | `PaymentRecoveryWorker`、`LedgerRecoveryWorker`、`AlertOutboxRelay` | 手动 HTTP 或外部调用；无 Provider capability |
| Scheduler | 无 `ScheduleModule`/cron | 不存在 |
| 脚本 | `scripts/*` | 无 Provider API 调用；仅本地健康检查/凭证生成 |
| 文档声明 | `docs/07_OPENAPI_P0.yaml:/provider/webhooks/{provider}` | 无运行时实现 |

结论：真实 Provider 外部 API 调用目前为 0；设计必须覆盖“未来启用时”的全部入口，不能把当前代码缺席误判为运行时强制。

---

## 6. M8 门禁与治理现状

### 6.1 CI

文件：`.github/workflows/ci.yml`

当前步骤：

```text
pnpm install --frozen-lockfile
pnpm verify:baseline
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
@gcos/contracts validate:openapi
pnpm build
git grep 密钥扫描
```

缺口：

- 无 PG16 Runtime。
- 无浏览器 E2E。
- 无截图/录屏证据。
- 无 Git commit/diff/tag 校验。
- 无 M8 Go/No-Go 步骤。
- 无 Provider 合同/能力审批检查。
- 无 MUST 规则保护检查。
- `verify:migration-ledger` 脚本存在但未进入 CI。

### 6.2 baseline manifest

文件：`scripts/verify-baseline.mjs`

```js
const manifestPath = path.join(root, 'GCOS_M0_BASELINE_MANIFEST.md');
...
console.error('[verify-baseline] MANIFEST MISSING');
process.exit(2);
```

工作区根没有 `GCOS_M0_BASELINE_MANIFEST.md`。当前 `verify:baseline` 必然失败，不能报告 PASS。

### 6.3 Git/tag

当前工作区无 `.git` 目录。实测 `git status`、`git tag -l` 均返回：

```text
fatal: not a git repository (or any of the parent directories): .git
```

无法提供 Commit、Tag、diff 证据。

### 6.4 浏览器 E2E

- 无 Playwright/Cypress/Puppeteer 配置或依赖。
- `tests/unit`、`tests/integration` 为空目录。
- 无截图/录屏文件。
- 归档报告明确服务层 E2E 未经过 HTTP controller。

### 6.5 SEC 编号冲突

来源 A：`docs/recovery/post-zip-history/CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md:148-160`

```text
SEC-09 | `\*:\*:\*:\*:` | 阻断（R-30）
SEC-10 | `send2trash` | 阻断
SEC-11 | `shutil\.copy(file\|2)?` 目标落在 `.gcos_secrets` | 阻断
```

来源 B：Post-E 审计赋予治理语义：

```text
SEC-09 Live Capability 审批证据链
SEC-10 AI Agent 修改资金及安全 MUST 规则治理约束
SEC-11 M8 Go/No-Go 上线证据门禁
```

结论：字面编号冲突，下游自动化会错配，必须拆分命名空间。

### 6.6 MUST 规则保护

文件：`AGENTS.md`

存在金融/安全 MUST 规则，例如：

```text
不建立 GCOS 可儲值、內部轉帳或自行代付的商戶錢包。
不得將真實 API Key、Secret、Webhook Secret、銀行資料或 KYB 原件放入 AI 聊天、文件、源碼、Git 或日誌。
涉及資金流、租戶邊界、認證、API 契約或定價的改動，先提交 Decision Request。
```

但：

- 无 MUST registry。
- 无哈希签署/冻结校验。
- CI 未检查 `AGENTS.md` 或 `RELEASE_ACCEPTANCE_POLICY.md` 变更。
- `CLAUDE.md`、`CONTRIBUTING.md` 不存在。
- D21 integrity 工具只保护特定 D21 决策包，不保护全局 MUST 规则。

---

## 7. 与 Post-E 审计报告的差异与限定

1. **行号差异**：`recoverUnknownOperations()` 实际约在 `payment-intake.service.ts:253-274`，审计报告部分位置写 `249-267`。结论不变。
2. **恢复端限定**：审计报告强调 UNKNOWN fail-closed；本轮进一步确认恢复路径没有重新调用 trusted expected evidence provider，也未做 Provider retrieve。
3. **Webhook 契约口径**：`docs/07_OPENAPI_P0.yaml` 已声明 webhook 路径，但没有运行时实现。应写“契约声明存在，运行时实现/授权不存在”。
4. **Binding digest 字段来源**：`refundRecord()` 的 `bindingEvidenceSha256` 来自退款记录自身 `evidence_digest`，不是直接读取 binding 表。后续设计必须显式核验其与 binding 表 digest 一致。
5. 其他 P0 判定未发现与审计结论冲突。

---

## 8. 本阶段结论

```text
SOURCE_BASELINE_INVENTORY: PASS_WITH_LIMITATIONS
SOURCE_MODIFIED: NO
DATABASE_MODIFIED: NO
MIGRATION_EXECUTED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
P0_REMAINING_OPEN: 4
```

限制：部分设计细节受正式 Provider 合同、API 文档、能力审批和密钥协议缺失阻断，不能在当前阶段确定具体算法、Header、endpoint 或状态枚举。
