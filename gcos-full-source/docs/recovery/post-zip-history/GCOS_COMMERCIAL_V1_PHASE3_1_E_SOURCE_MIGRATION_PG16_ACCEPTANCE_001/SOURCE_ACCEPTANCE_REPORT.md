# GCOS Commercial V1 Phase 3.1 E — Source Acceptance Report

任务：`GCOS-COMMERCIAL-V1-PHASE3-1-E-IMPLEMENTATION-AUTHORIZATION-001`  
验收包：`GCOS-COMMERCIAL-V1-PHASE3-1-E-SOURCE-MIGRATION-PG16-ACCEPTANCE-001`  
执行时间：2026-12-04（Asia/Shanghai）  
结论适用范围：仅限已获授权的 E 阶段源码与 0027 Migration。

## 1. 最终源码门禁

| 门禁 | 结果 | 证据 |
|---|---|---|
| 全仓 `pnpm typecheck` | PASS | `evidence/FINAL_TYPECHECK.log` |
| API 全量 Vitest | PASS：520 passed / 159 skipped / 0 failed（54 test files passed、12 skipped） | `evidence/FINAL_API_TESTS.log` |
| Web 全量 Vitest | PASS：113 passed / 0 failed（12 test files） | `evidence/FINAL_WEB_TESTS.log` |
| 全仓 `pnpm build` | PASS：shared、contracts、scan-core、web、api、worker 全部 Done | `evidence/FINAL_BUILD.log` |
| `pnpm verify:migration-ledger` | PASS：34 migration files verified OK | `evidence/FINAL_MIGRATION_LEDGER.log` |
| E 阶段变更 API 文件 ESLint | PASS：0 error | `evidence/FINAL_CHANGED_API_ESLINT.log` |
| 0027 源文件 SHA 与 Registry | PASS：UP/DOWN 两个 SHA 完全一致 | `evidence/0027_REGISTRY_EXTENSION_V2.sql`、本报告第 3 节 |

构建过程中曾命中两次沙箱批量删除保护：第一次为 `apps/web/.next`，第二次为 `apps/api/dist`。两次均未通过绕过安全阈值删除文件，而是把旧目录更名为 `*.next_pre_final_20261204` / `*.dist_pre_final_20261204`，随后在干净输出目录重跑，最终 build PASS。旧构建产物按 POLICY-004 保留，未由助手清理或删除。

## 2. E 阶段实际源码范围

### 2.1 权威证据链与 Binding

- 新增 `apps/api/src/order-binding/` 模块，提供 Binding domain、canonical digest、PostgreSQL 只读 Repository、Service 与 NestJS module。
- `apps/api/src/app.module.ts` 注册 `OrderBindingModule`。
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts` 在权威支付结算路径中：
  - 读取 `order_item_id` 与 `provider_event_inbox.first_digest`；
  - 写 `financial_event` 与两条 `MEMO_OBSERVATION` observation；
  - 写 `MOCK_ONLY_ORDER_BINDING`；
  - 不写 Journal，`journal_id` 保持 NULL；
  - `fact.to` 的唯一权威出口语义未改变。
- `apps/api/src/financial-ledger/ports/settlement-transaction.port.ts` 只追加接口方法，未改既有签名。
- Binding digest 使用与 PostgreSQL `json_build_object(...)::text` 逐字符一致的专用 serializer；`order-binding.domain.test.ts` 覆盖 PostgreSQL 格式与 compact JSON 拒绝路径。

### 2.2 退款 Binding-only 权威链

- `refund.types.ts`、`refund.service.ts`、`postgres-refund.repository.ts`、`refund-ledger-integration.service.ts` 支持 `MOCK_ONLY_ORDER_BINDING`。
- 退款上下文调用 `gcos_refund_load_order_context_v2()`；无 Binding 订单返回 `NO_AUTHORITATIVE_BINDING`，不得 fallback 到 Journal 或模糊匹配。
- `quoteSnapshot` 改为可空；在 Binding 模式下由 Binding 关联 Quote 快照。缺失快照、跨租户、金额/币种不一致、摘要不匹配均 fail-closed。
- `refund-ledger-integration.service.ts` 在 Binding 模式返回 `{ kind: 'OBSERVED_ONLY', journalId: null }`，不执行 Journal reversal posting。
- 前端 DTO 与商户/平台退款页面同步展示 Binding 证据模式；买家订单页新增退款资格状态。

### 2.3 冻结边界

- 未修改 `PAY-SM` 冻结文件、`PAY-EI` 冻结语义、Financial Ledger v1 的 Journal/双重记账约束、Refund R2 已冻结语义。
- 未修改 0001–0026 Migration 与 V2 权威控制 SQL。
- 未创建 `MOCK_ONLY` Journal；`journal`、`journal_line`、`financial_event` 均无 `fact_mode` 或 `mock_only` 字段。
- `DR-M1A2-002` 继续 OPEN，未因本阶段关闭。

## 3. 0027 源文件 SHA-256

| 文件 | SHA-256 |
|---|---|
| `infrastructure/db/0027_mock_order_binding.sql` | `67eb053b567d025cf3c39c2b2c64ed09379a45e0b4f4d49bdb663bf2c30820cb` |
| `infrastructure/db/0027_mock_order_binding.down.sql` | `6cc8259224d1c57a8db34602f7e1c89dce1c8db1ad164fbccecb4c75d6659ca9` |

Registry 扩展中的 `v_up_sha` / `v_down_sha` 与上述值一致。

## 4. 分层静态检查

以下失败项不是 E 阶段新增源码失败，但不得包装为 PASS：

- 全仓 `pnpm lint`：FAIL，3 个历史错误，集中在 `apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts` 与 `apps/api/src/common/security-wiring.test.ts`。E 阶段变更文件定向 ESLint 为 0 error。
- 全仓 `pnpm format:check`：FAIL，944 个历史格式警告（其中含本次为保护旧产物而更名保留的 `dist_pre_final_*` 目录）；未为了包装 PASS 而全量格式化。
- `pnpm verify:baseline`：NOT_RUN / `MANIFEST MISSING`（工作区根目录缺少 `GCOS_M0_BASELINE_MANIFEST.md`）。
- 当前工作区不是 Git 仓库，无法伪造 Git HEAD/diff；本报告使用文件级 SHA-256 与任务范围清单作为证据。

## 5. 结论

```text
E SOURCE IMPLEMENTATION: COMPLETE
E SOURCE TEST ACCEPTANCE: PASS
E TARGETED ESLINT: PASS
REPOSITORY-WIDE LINT: FAIL — PRE-EXISTING
REPOSITORY-WIDE FORMAT CHECK: FAIL — PRE-EXISTING
BASELINE VERIFY: NOT_RUN — MANIFEST MISSING
F/G/H: NOT AUTHORIZED
COMMERCIAL RELEASE STATUS: NOT READY
```
