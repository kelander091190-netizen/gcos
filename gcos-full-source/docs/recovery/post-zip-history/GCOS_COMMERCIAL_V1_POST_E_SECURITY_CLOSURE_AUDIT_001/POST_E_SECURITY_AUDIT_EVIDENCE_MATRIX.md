# Post-E 安全闭环审计证据矩阵

任务编号：`GCOS-COMMERCIAL-V1-POST-E-SECURITY-CLOSURE-AUDIT-001`  
审计基线：`GCOS_BACKUP_20261204_170702`  
证据口径：路径均为工作区相对路径；行号对应审计时工作区版本。  
证据等级：`SOURCE` 实际源码、`CONFIG` 配置、`TEST` 既有测试资产或报告、`PROCESS` 制度/流程文档、`EXTERNAL` 外部依赖缺失、`GAP` 审计发现缺口。

---

## 0. 基线与一致性证据

| 证据 ID | 类型 | 证据 | 观察 | 用途 |
|---|---|---|---|---|
| BASE-01 | PROCESS | `<BACKUP_ROOT>/_backup_system/CURRENT.json` | `backup_id=GCOS_BACKUP_20261204_170702`，`mode=INCREMENTAL_UPDATE`，`updated_at=2026-12-04T09:21:20Z`。 | 锁定审计基线。 |
| BASE-02 | TEST | 工作区 vs CURRENT 19 个关键文件 SHA-256 比对 | `OK=19 / DIFF=0 / TOTAL=19`。 | 证明审计对象与 CURRENT 对应版本一致。 |
| BASE-03 | TEST | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_E_SOURCE_MIGRATION_PG16_ACCEPTANCE_001/FINAL_DELIVERY_REPORT.md:8-18,58-77,107-129` | E SOURCE PASS，PG16 PASS_WITH_DISCLOSED_HARNESS_ERROR；仓库级 lint/format、verify:baseline、Git 证据仍有缺口；`COMMERCIAL RELEASE STATUS: NOT READY`。 | 承接 E 阶段证据，并防止扩大结论。 |
| BASE-04 | PROCESS | `AGENTS.md:12-36,38-68` | 产品不变量、工程规则、任务流程、POLICY-004 固化。 | 冻结要求与治理规则来源。 |
| BASE-05 | PROCESS | `RELEASE_ACCEPTANCE_POLICY.md:39-87,119-123` | 测试、真实浏览器、Git commit/tag、创始人确认门禁。 | SEC-11 制度依据。 |
| BASE-06 | CONFIG | `.github/workflows/ci.yml:20-34` | 当前 CI 覆盖 install/verify:baseline/typecheck/lint/format/test/OpenAPI/build/secret scan。 | SEC-11 可执行门禁范围。 |
| BASE-07 | CONFIG | `.env.example:7-10,39-41` | `NODE_ENV=development`、`MOCK_PAYMENT_ENABLED=false`、`PROVIDER_MODE=mock`、`B_PATH_ENABLED=false`。 | SEC-05 默认安全策略。 |
| BASE-08 | GAP | 工作区无 `.git`；`FINAL_DELIVERY_REPORT.md:72-77` | 无法提供 Git HEAD/diff/commit/tag；`verify:baseline` 因 manifest 缺失 NOT_RUN。 | F/G/H 阻断证据。 |

> 本轮未重新执行测试套件。`TEST` 证据为 E 阶段已归档并通过源码哈希一致性核对的证据，不标记为本轮 TESTED。

---

## SEC-01 Ledger 与商户资金展示隔离

结论：`PASS`  
风险：P2（未来 Live 化需重新审计）

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC01-01 | PROCESS | `AGENTS.md:17-21` | 禁止平台代收本金、GCOS 内部钱包、自行代付；Payout Center 仅展示 Provider 来源状态。 |
| SEC01-02 | TEST | E `FINAL_DELIVERY_REPORT.md:33-40` | Binding 只关联证据，不生成 Journal；退款 Binding 路径返回 `OBSERVED_ONLY`，`journalId=null`。 |
| SEC01-03 | SOURCE | `apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts:134,234,281` | 三个返回点均为 `{ kind: 'OBSERVED_ONLY', journalId: null }`。 |
| SEC01-04 | SOURCE | `apps/api/src/financial-ledger/ports/ledger-posting.port.ts:25` | `OBSERVED_ONLY` 契约明确 `journalId: null`。 |
| SEC01-05 | SOURCE | `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts:132,197-201` | 写入 `factMode: MOCK_ONLY`、审计动作 `MOCK_ONLY_ORDER_BINDING_COMMITTED`。 |
| SEC01-06 | SOURCE | `apps/api/src/order-binding/order-binding.domain.ts:4,9,76` | `factMode` 只允许 `MOCK_ONLY`。 |
| SEC01-07 | SOURCE | `apps/web/src/app/dashboard/transactions/page.tsx:68` | 明示无钱包、可提现余额、资金池或 Ledger 修改入口。 |
| SEC01-08 | SOURCE | `apps/web/src/app/dashboard/page.tsx:208` | 入驻审核、制裁筛查、可提现余额等未开放维度不展示。 |
| SEC01-09 | SOURCE | `apps/api/src/merchant/merchant-operations.service.ts:155,171` | 交易视图 `ledger_journal_id` 为 null 或只读映射。 |
| SEC01-10 | TEST | `apps/api/src/financial-ledger/tests/posting-services.test.ts:100,152,166,177` | 既有测试断言 `OBSERVED_ONLY` 与 null journal。 |

判定理由：在授权 Mock 范围内，财务事实、Ledger 分录和商户资金展示被源码和 UI 文案双重隔离，无真实资金展示或钱包入口。PASS 不覆盖未来真实 Provider settlement/payout。

---

## SEC-02 Webhook 权威 Provider 回查

结论：`PARTIAL`（权威 Provider 回查子项 `FAIL`）  
风险：P1

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC02-01 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:27,30,33,169` | 要求 Provider response、webhook 后再次核对金额/币种/订单/account reference，乱序时 retrieve authoritative status。 |
| SEC02-02 | SOURCE | `apps/api/src/payment-intake/payment-intake.service.ts:171-194` | UNKNOWN 不结算、不履约，创建 `RECOVER_UNKNOWN` task。 |
| SEC02-03 | SOURCE | `apps/api/src/payment-intake/payment-intake.service.ts:196-233` | ROLLED_BACK、DUPLICATE、EVENT_ID_CONFLICT 均 fail-closed，`fulfillmentSignal=NONE`。 |
| SEC02-04 | SOURCE | `apps/api/src/payment-intake/payment-intake.service.ts:249-267` | `recoverUnknownOperations()` 从本地 `provider_event_inbox` 与 audit 读取，无 Provider API。 |
| SEC02-05 | SOURCE | `apps/api/src/payment-intake/integration/order-expected-evidence.provider.ts:32-56` | 从 `checkout_attempt + customer_order + quote` 本地快照构造证据，返回 `is_authoritative: true`。 |
| SEC02-06 | SOURCE | `apps/api/src/payment-intake/payment-internal.controller.ts:10-13` | 明言无 Provider signature verification，真实 webhook 不在授权范围。 |
| SEC02-07 | TEST | `docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_GAP_AUDIT_001/COMMERCIAL_GAP_MATRIX.md:74` | 历史缺口矩阵记录 Webhook 处理缺失、无验签/回调/结算数据源。 |
| SEC02-08 | GAP | `apps/**/*.ts`、`packages/**/*.ts` 只读检索 | 未发现 Provider retrieve/query adapter。 |

---

## SEC-03 Capability Registry 全入口强制执行

结论：`FAIL`  
风险：P0

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC03-01 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:86-98` | F.8 要求 capability registry、`capabilities`、证据引用、合同/API 文档版本与 SHA。 |
| SEC03-02 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:130-138` | F.10 要求 `getCapabilities(corridor, merchant, ...)`，无唯一可用 capability 时 fail closed。 |
| SEC03-03 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:765-774` | PAY-001 要求 capability discovery，仅正式批准且官方文档支持的 capability 可启用。 |
| SEC03-04 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:819-831` | PAY-003 要求 GCOS onboarding 与 Provider enabled 为独立状态；unknown/restricted/missing capability fail closed。 |
| SEC03-05 | GAP | `apps/**/*.ts`、`packages/**/*.ts` 只读检索 | 未发现 `getCapabilities`、`CapabilityRegistry`、`capability_registry`、`provider_capability` 或等价实现。 |
| SEC03-06 | CONFIG + GAP | `.env.example:40-41` 与 apps 源码检索 | `PROVIDER_MODE`、`B_PATH_ENABLED` 只有配置声明，无运行时消费点。 |
| SEC03-07 | SOURCE | `apps/api/src/platform/commercial-platform.guard.ts:29-59` | 仅平台权限 alias；注释明确 `platform:refund:resolve` 无 legacy alias；不等同 Provider Capability。 |

判定理由：当前不存在可执行 capability registry，也没有在任何支付/退款/Webhook 入口强制查询，属于明确 FAIL，而非外部不可验证。

---

## SEC-04 四类状态独立

结论：`PARTIAL`  
风险：P1

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC04-01 | SOURCE | `infrastructure/db/0001_auth_tenant.sql:47-58` | 独立 `tenant_status` enum 和 `tenant.status`。 |
| SEC04-02 | SOURCE | `infrastructure/db/0026_commercial_v1_operations.sql:76-107` | 独立 `merchant_review`，RLS/FORCE RLS，表注释：`APPROVED never auto-activates tenant.status`。 |
| SEC04-03 | SOURCE | `apps/api/src/merchant/merchant-operations.service.ts:182-191` | review status 从独立 `merchant_review` 表读取。 |
| SEC04-04 | SOURCE | `apps/api/src/identity/identity.service.ts:410-494` | 仅平台 OWNER/ADMIN 可记录 verification decision，包含状态转换校验。 |
| SEC04-05 | SOURCE | `apps/api/src/identity/identity.service.ts:63-69,567-570` | 明确 non-persistent、不连库、不调用 Provider、不授予支付/结算/payout 能力；`storage_mode=NON_PERSISTENT_MOCK`。 |
| SEC04-06 | SOURCE | `apps/api/src/identity/identity.repository.ts:110-114` | 进程内 Mock repository，重启丢失。 |
| SEC04-07 | GAP | 源码与 Migration 检索 | Provider onboarding 状态、Provider capability 状态模型不存在。 |
| SEC04-08 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:825,831` | PRD 明确 GCOS approved 与 Provider enabled 独立，缺失能力必须 fail closed。 |

---

## SEC-05 Mock / Live 全链路隔离

结论：`PARTIAL`  
风险：P1

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC05-01 | SOURCE | `apps/api/src/common/deployment-environment.ts:54-77` | 仅 development-like 且 `MOCK_PAYMENT_ENABLED=true` 才允许 Mock；production/preprod/unknown fail closed。 |
| SEC05-02 | TEST | `apps/api/src/common/deployment-environment.test.ts:16-107` | 覆盖 qa/staging/production/unknown/空值/显式 true/false。 |
| SEC05-03 | SOURCE | `apps/api/src/order/order.service.ts:226,391` | 订单路径实际调用 `mockPaymentAllowed()`。 |
| SEC05-04 | SOURCE | `apps/api/src/buyer/buyer-order.service.ts:43` | Buyer 订单路径调用 `mockPaymentAllowed()`。 |
| SEC05-05 | CONFIG | `.env.example:7-10,39-41` | 默认 Mock 关闭，Provider mode=mock，B path=false。 |
| SEC05-06 | SOURCE | `packages/contracts/src/webhook.ts:66-67` | 契约固定 `provider_mode:'mock'` 与 `is_test:true`。 |
| SEC05-07 | GAP | `payment-intake`、`refund.resolveUnknown`、Webhook 入口源码 | 未统一调用环境 gate。 |
| SEC05-08 | GAP | `PROVIDER_MODE`/`B_PATH_ENABLED` 源码检索 | 无运行时消费，不能视为强制隔离。 |

---

## SEC-06 Provider API 字段、枚举、状态变更管理

结论：`PARTIAL`  
风险：P1

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC06-01 | SOURCE | `packages/contracts/src/payment-state-machine.ts` | PAY-SM 冻结，哈希与 CURRENT 一致。 |
| SEC06-02 | SOURCE | `packages/contracts/src/webhook.ts:21-22` | 事件类型 `E-03/E-04/E-05` 固定为 M1-A.2 payment subset。 |
| SEC06-03 | SOURCE | `packages/contracts/src/webhook.ts:24-43` | `SIGNATURE_RESULTS`、`WEBHOOK_PROCESS_STATES` 明确 `CANDIDATE / NOT frozen (OPEN-M1A2-02)`。 |
| SEC06-04 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:106-120` | 要求 canonical field 到 request/response/webhook/scope/API version/source doc 的映射，且不得虚构 Airwallex 字段。 |
| SEC06-05 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:52-69` | F.6 settlement/payout 状态模型要求 Provider 事实来源与展示限制。 |
| SEC06-06 | GAP | 源码与配置检索 | 未发现字段映射 registry、枚举批准记录、状态变更版本治理。 |

---

## SEC-07 Webhook 签名验证与密钥轮换

结论：`FAIL`  
风险：P0

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC07-01 | PROCESS | `AGENTS.md:31` | Provider 事件必须验签并做金额/币种/账户一致性检查。 |
| SEC07-02 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:163-169,894-915` | 验签、时间窗、防重放、持久化、快速 ACK、乱序 retrieve。 |
| SEC07-03 | SOURCE | `apps/api/src/payment-intake/payment-internal.controller.ts:10-13` | 明确无 Provider signature verification，也不接受生产 secret。 |
| SEC07-04 | SOURCE | `apps/api/src/payment-intake/payment-internal.controller.ts:47-57` | 仅内部 token 的 SHA-256 常量时间比较。 |
| SEC07-05 | SOURCE | `packages/contracts/src/webhook.ts:2-3` | 仅 contract types，无验签、持久化、ACK/handler。 |
| SEC07-06 | GAP | API 源码检索 | 无 webhook signature verifier、时间窗、secret rotation。检索到的 `rotateSession` 是 Buyer Session，与 Provider secret 无关。 |
| SEC07-07 | TEST | `COMMERCIAL_GAP_MATRIX.md:74` | 历史审计同样记录 Webhook 处理缺失。 |

判定理由：内部 token 只认证内部调用者，不证明事件来自 Provider；这是明确工程缺口。

---

## SEC-08 Provider 独立对账、差异发现和人工调查

结论：`PARTIAL`  
风险：P1

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC08-01 | SOURCE | `apps/api/src/financial-ledger/services/reconciliation.service.ts:4-15` | 差异永不 auto-post，必须 human-approved case；校验金额和 evidence refs。 |
| SEC08-02 | SOURCE | `apps/api/src/financial-ledger/ports/reconciliation.port.ts:1-12` | 定义 `ReconciliationCaseInput` 和 `ReconciliationPort`。 |
| SEC08-03 | TEST | `apps/api/src/financial-ledger/tests/migration-0024.static.test.ts:24,56,117` | 0024 设计包含 `reconciliation_case` 和 `gcos_financial_open_reconciliation`。 |
| SEC08-04 | GAP | `apps/api/src/financial-ledger/financial-ledger.module.ts:17-50` | providers/exports 未注册 `ReconciliationService` 或 adapter。 |
| SEC08-05 | GAP | 源码检索 | 无 Provider settlement report 导入、batch hash、差异检测 worker。 |
| SEC08-06 | GAP | Web 源码检索 | 无人工调查 UI、审批队列或关闭证据链页面。 |
| SEC08-07 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:178` | API/Webhook/对账文件三源互校，冲突进入 case，不允许自动忽略。 |

---

## SEC-09 / SEC-10 / SEC-11 编号冲突与治理证据

### 编号冲突证据

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SECID-01 | PROCESS | `docs/recovery/post-zip-history/CLOSURE_B5_B9_IMPLEMENTATION_ACCEPTANCE_REV3.md:148-160` | 既有 `SEC-01`～`SEC-12` 是凭证静态扫描规则编号。 |
| SECID-02 | GAP | 同文件 `:158-160` | 既有 `SEC-09=*:*:*:*:`、`SEC-10=send2trash`、`SEC-11=shutil.copy to .gcos_secrets`，与本任务治理语义不同。 |

因此三个字面编号均附加 `NOT_VERIFIABLE`，并按任务语义另行判定。

### SEC-09 Live Capability 审批证据链

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC09-01 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:86-98` | `evidence_refs` 应含合同、官方 API、Webhook 文档版本和 SHA。 |
| SEC09-02 | PROCESS | `PRD_LEDGER_RELEVANT_EXTRACT.txt:185,196` | capability 未审批或合同失效时关闭 corridor / 禁用 endpoint。 |
| SEC09-03 | GAP | 源码与 Migration 检索 | 无 capability registry、approval workflow、证据引用或审批人记录。 |

语义结论：`PARTIAL`。

### SEC-10 AI Agent 修改资金及安全 MUST 规则治理

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC10-01 | PROCESS | `AGENTS.md:12-36` | 产品不变量和工程安全规则，包括不得虚构 Provider、不得建立 GCOS 钱包、事件必须验签。 |
| SEC10-02 | PROCESS | `AGENTS.md:38-46` | 涉及资金流、租户边界、认证、API 契约、定价必须先提交 Decision Request。 |
| SEC10-03 | PROCESS | `RELEASE_ACCEPTANCE_POLICY.md:119-123` | 创始人确认后才可以进入下一批次。 |
| SEC10-04 | SOURCE | `apps/api/src/refund/refund.service.ts:389-418` | `resolveUnknown` 仅校验状态、generation、64-hex digest；`SUCCEEDED` 时设置 `GCOS_CASH_CLEARING`。 |
| SEC10-05 | GAP | 源码与制度检索 | 无机器强制 MUST 注册表、哈希签署、AI Agent 专门权限边界。 |

语义结论：`PARTIAL`；真实资金化后 P0-04 必须关闭。

### SEC-11 M8 Go / No-Go 上线证据门禁

| 证据 ID | 类型 | 证据 | 观察 |
|---|---|---|---|
| SEC11-01 | PROCESS | `RELEASE_ACCEPTANCE_POLICY.md:39-49` | 要求 typecheck/lint/test/build/verify-baseline 与真实集成测试。 |
| SEC11-02 | PROCESS | `RELEASE_ACCEPTANCE_POLICY.md:53-65` | 要求真实服务、浏览器主要流程、截图/录屏、问题记录。 |
| SEC11-03 | PROCESS | `RELEASE_ACCEPTANCE_POLICY.md:67-87` | 要求 Git status/diff、独立 commit 和版本 tag。 |
| SEC11-04 | CONFIG | `.github/workflows/ci.yml:20-34` | 不含真实 PG16、浏览器验收、M8 签核、Git tag。 |
| SEC11-05 | TEST | E `FINAL_DELIVERY_REPORT.md:72-77` | lint/format 历史债务；verify:baseline NOT_RUN；工作区非 Git 仓库。 |
| SEC11-06 | TEST | `GCOS_MVP05_REFUND_LIFECYCLE_IMPLEMENTATION_ROADMAP_001_R1/EVIDENCE_INDEX.md:38` | 明确无生产部署或发布证据。 |
| SEC11-07 | GAP | 历史交付文档检索 | 未发现可执行 M8 Go/No-Go 清单或创始人 M8 签核证据。 |

语义结论：`FAIL`。

---

## 11. 证据使用限制

1. 本矩阵只记录当前工作区与 CURRENT 中可见证据。
2. `NOT_VERIFIABLE` 不表示风险不存在，只表示缺少可核验材料。
3. `FAIL` 只在存在明确源码/配置/流程证据时给出，不把猜测写成实际漏洞。
4. E 阶段 PG16 12/12 PASS 仅证明 0027 Binding 定向运行矩阵，不覆盖 SEC-03/07/11。
5. 真实 Provider 合同、API 文档、Webhook secret、KYB 原件和生产环境均未进入本审计。
