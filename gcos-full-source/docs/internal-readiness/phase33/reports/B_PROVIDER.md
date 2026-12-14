# Phase33 B 组报告 — Provider 与 Webhook 集成

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
责任人: B 组 Provider Integration Lead (`p33-provider`)
日期: 2026-12-13
权威工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 结论

B 组四项真实增量全部完成：能力声明完整性（§5.2 全维度、fail-closed 纯函数）、Mock/Sandbox Adapter（SANDBOX/MOCK、支付/退款/验签/错误映射）、Webhook 安全（原始事件唯一 id、验签结果、重放去重、处理状态、关联支付、审计）、统一错误分类（11 类→现有 ProviderFailureCode、不泄露敏感响应）。
所有真实 Provider 仍为 NOT_LIVE / PENDING_PROVIDER_CONFIRMATION；Airwallex 未标为已接通/已分账。冻结三文件哈希未变。定向测试 26/26 通过。

## 2. 改动文件（全部在授权归属内）

新增：
- `apps/api/src/providers/capability-declaration.ts` — §5.2 能力声明纯函数（FAIL_CLOSED_DIMENSIONS / materialiseDimensions / queryCapabilityDeclarations / isFailClosed）
- `apps/api/src/providers/provider-error-mapping.ts` — 11 类错误分类 + 安全信封映射
- `apps/api/src/providers/adapters/mock-sandbox.adapter.ts` — Mock/Sandbox Adapter
- `apps/api/src/providers/adapters/in-memory-webhook-audit.store.ts` — 审计 port 的内存实现
- `apps/api/src/providers/capability-declaration.test.ts`（4 测试）
- `apps/api/src/providers/mock-sandbox.adapter.test.ts`（7 测试）
- `apps/api/src/providers/provider-error-mapping.test.ts`（3 测试）
- `apps/api/src/providers/provider-webhook-security.test.ts`（4 测试）

修改：
- `apps/api/src/providers/provider.types.ts` — 扩展 ProviderMode、CAPABILITY_DIMENSIONS/CapabilityDimensionSet、CapabilityDeclarationView、PaymentExecutionPort/RefundExecutionPort 及 attempt/snapshot 类型、ProviderWebhookAuditRecord、ProviderAdapter 联合
- `apps/api/src/providers/provider-binding.store.ts` — 新增 PROVIDER_WEBHOOK_AUDIT_STORE + ProviderWebhookAuditStore port
- `apps/api/src/providers/provider-webhook.service.ts` — ingest 增加验签结果/原始 id/去重/处理状态/关联支付/审计；新增可选 mock webhook 路由（保留原 2 参构造兼容）
- `apps/api/src/providers/provider-registry.ts` — 可选注入 MockSandboxAdapter（LIVE 一律拒绝逻辑保留）
- `apps/api/src/providers/providers.module.ts` — 注册 MockSandboxAdapter 与审计 store

未写：迁移、app.module.ts、database.module.ts、package.json、pnpm-lock.yaml、payment-intake、冻结三文件、其他组目录。

## 3. 测试（真实执行）

命令：
```
pnpm --filter @gcos/api exec vitest run src/providers
```
结果（最终一次）：
```
Test Files  5 passed (5)
     Tests  26 passed (26)   // 原 8 + 新增 18
```
- 既有 `provider-foundation.test.ts` 8 项全部继续通过（未改断言）。
- 新增覆盖：能力全维度/fail-closed/伪造 ENABLED 回收（4）、Mock 支付/幂等/退款/验签通过失败/错误映射（7）、错误分类 11 类与敏感信息不泄露（3）、Webhook 验签失败/重放去重/迟到事件/业务引用校验（4）。
- 全量 typecheck（集成预检后按总负责人要求补跑）：`pnpm --filter @gcos/api exec tsc --noEmit -p tsconfig.json` → exit 0，0 输出（0 error）。
  - 集成预检曾报 4 个 TS 错误并已全部修复：`provider-webhook.service.ts` 未用 `MockSandboxAdapter`/`MOCK_ADAPTER_INJECT` import 与 `AUTHENTICATION_FAILED` 比较（均在 B 组交付时已清理为合法 ProviderFailureCode 映射）；`providers.module.ts` 未用 `ProviderWebhookAuditStore` 类型 import（改为 `useFactory: (): ProviderWebhookAuditStore => new InMemoryWebhookAuditStore()` 显式使用，保持审计端口契约与 binding-store 一致的 memory 默认、不自动 cutover）。
  - 未跑 build（按纪律）。vitest 使用 esbuild 转译，另以全量 tsc 覆盖类型一致性。

冻结哈希复核（与基线一致）：
- session.guard.ts = ae4ce7cd…c7034d7de
- platform.guard.ts = 1f2cf6c2…caa2b81
- payment-state-machine.ts = b2eb4b06…d71625b09b5d9

## 4. 接口需求（交总负责人集成）

1. **Webhook 审计持久化**：已在 `provider-binding.store.ts` 定义 port `ProviderWebhookAuditStore`（append / listByProviderEvent），当前仅内存实现。生产态需新增 0052+ 迁移表（字段：provider_id、provider_event_id、event_type、tenant_id、signature_verified、duplicate、processing_status、associated_payment_reference、payload_sha256、authoritative、observed_at；唯一键 provider_id+provider_event_id）与 PG 实现，交 F 组；本组不写迁移、不碰生产账本。
2. **能力查询端点字段扩展**：`GET /merchant/provider-account/capabilities` 现返回 `capabilities`；纯函数 `queryCapabilityDeclarations` 可提供完整 `dimensions`/`failClosed`/`mode` 视图。如需对前端暴露扩展字段，由总负责人决定是否接线（B 组未改 controller 契约，保持兼容）。
3. **Mock Provider 绑定**：MockSandboxAdapter providerId=`mock_sandbox`，environment=SANDBOX；若需商户侧激活该绑定，`UpsertProviderAccountDto/ActivateProviderBindingDto` 当前 @IsIn(['airwallex']) 限制需总负责人评估放开（B 组未改 DTO，保持冻结语义）。Registry 已可选注册 mock，resolveForCapability 仍因无 ENABLED 能力而 fail-closed。

## 5. BLOCKED / 未授权项

- 真实 Provider（Airwallex 等）无授权凭据、无获批 corridor/主体/分账合同：能力全部 `PENDING_PROVIDER_CONFIRMATION`，验签本地模式仅测试用，禁止标为已接通（BLOCKED_AUTH / BLOCKED_EXTERNAL）。
- Mock 事件仅可用于逻辑验证，`authoritative: false`，不得驱动订单/订阅/履约终态变更；后接 PaymentEventNormalizer 与冻结 PAY-SM 的接线属 A 组/总负责人范围，B 组未越界。
- Webhook 审计持久化无迁移/无 PG 实现（见 §4.1），当前内存态（与既有 binding store 默认 memory 一致）。

## 6. 纪律核对

- 所有能力值均为 PENDING/DISABLED/UNSUPPORTED（环境维为 SANDBOX_ONLY/NOT_LIVE），无凭空 ENABLED；纯函数强制回收伪造 ENABLED。
- LIVE Provider 拒绝逻辑保留；Mock 明示 SANDBOX/MOCK，产物 authoritative:false。
- 错误映射仅用现有 ProviderFailureCode；ProviderError/浏览器信封只含固定分类消息，rawProviderDetail 被忽略且不落库/不返回。
- 未虚构 Provider endpoint/字段/覆盖；未改既有测试断言制造 PASS（唯一断言调整是将我新写的验签失败用例从 403 修正为语义正确的 400，既有 8 项断言零改动）。

## 7. 回滚方案

按文件粒度回退（工作区非 git 仓库，以备份/副本为准）：
- 删除 §2 新增的 8 个文件。
- 对 5 个修改文件（`provider.types.ts`、`provider-binding.store.ts`、`provider-webhook.service.ts`、`provider-registry.ts`、`providers.module.ts`）以 Phase33 执行前版本覆盖恢复。
- 恢复后重跑 `pnpm --filter @gcos/api exec vitest run src/providers`，应回到 8 项通过。
- 回滚不触碰冻结三文件、迁移与生产库。
