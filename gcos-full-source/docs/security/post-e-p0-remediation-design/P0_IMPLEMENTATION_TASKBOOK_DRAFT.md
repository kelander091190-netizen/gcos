# P0 Implementation Taskbook Draft

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001`  
性质：实施任务书草案  
状态：**DRAFT / NOT_AUTHORIZED**  
说明：本文件仅作为创始人审阅和后续正式授权草案，不构成实施授权。

---

## 1. 草案目标

在 Post-E P0 设计完成后，为后续正式实施提供一份可直接批准的任务书草案，覆盖：

1. 四项 P0 整改。
2. 必要 P1 依赖。
3. POLICY-004 前置备份。
4. 源码、Migration、PG16、Browser E2E、M8 复验边界。
5. 明确未授权范围。

---

## 2. 授权状态

```text
TASKBOOK_STATUS: DRAFT
FOUNDER_APPROVAL: PENDING
IMPLEMENTATION_AUTHORIZED: NO
MIGRATION_AUTHORIZED: NO
DATABASE_AUTHORIZED: NO
PROVIDER_AUTHORIZED: NO
REAL_FUNDS_AUTHORIZED: NO
F_G_H_AUTHORIZED: NO
```

创始人必须逐项批准，不得将本草案视为已批准。

---

## 3. 实施前置条件

任何源码修改前必须完成：

1. POLICY-004 正式完整备份。
2. 检查 I 盘可用空间。
3. 新完整备份 SHA-256、ZIP CRC、restore sample 验证通过。
4. CURRENT 指针仅在验证通过后更新。
5. 不得删除历史备份。
6. 同一连续代码任务原则上只创建一个新正式备份包。
7. 确认冻结边界未被修改。
8. 确认本任务书获得创始人明确实施授权。

---

## 4. 建议实施范围

### 4.1 Phase P0-A：治理与门禁基础

目标：建立编号治理、M8 门禁骨架和 MUST 规则保护设计落地。

拟变更范围：

- 新增 `docs/security/SECURITY_ID_NAMESPACE_MAP.md`。
- 新增 `scripts/verify-must-rules.mjs` 或等价脚本。
- 新增 M8 gate 脚本与配置。
- 修改 `.github/workflows/ci.yml` 以纳入非阻断或阻断检查（具体由创始人批准）。
- 新增 baseline manifest（需基线授权）。

禁止：

- 修改 `AGENTS.md` 的 MUST 语义，除非单独批准。
- 修改 `RELEASE_ACCEPTANCE_POLICY.md` 语义，除非单独批准。
- 伪造 Git commit/tag。

### 4.2 Phase P0-B：resolveUnknown 本地 Binding 证据链

目标：在任何资金状态推进前完成 Binding 本地权威校验。

拟变更范围：

- `apps/api/src/refund/refund.service.ts`
- `apps/api/src/refund/refund.dto.ts`
- `apps/api/src/refund/adapters/postgres-refund.repository.ts`
- `apps/api/src/refund/services/refund-ledger-integration.service.ts`
- `apps/api/src/refund/refund.module.ts`
- 相关 test helpers 与 tests
- 如需要，新增 Migration 0028（必须单独授权）

必须实现：

- Binding 存在。
- tenant/order 匹配。
- refund context 与 binding 匹配。
- amount/currency 匹配。
- digest 权威比对。
- 失败保持 UNKNOWN/NEEDS_REVIEW。
- 禁止写 `GCOS_CASH_CLEARING`。
- audit reason code。

### 4.3 Phase P0-C：Capability Registry 抽象与执行点

目标：默认拒绝，覆盖全部实际入口。

拟变更范围：

- 新 Capability domain/service/adapter。
- 新增 Registry Migration（必须单独授权）。
- 接入退款、Webhook、Worker、UNKNOWN recovery、未来 retrieve。
- 权限与审计。
- 负向测试。

不得：

- 启用 LIVE capability。
- 以 `PROVIDER_MODE` / `B_PATH_ENABLED` 替代 capability。
- 将平台 RBAC 当作 Provider capability。

### 4.4 Phase P0-D：Webhook 通用安全链

目标：建立验签、时间窗、防重放、密钥版本与审计的通用链。

拟变更范围：

- `apps/api/src/payment-intake/payment-internal.controller.ts` 或新增 Webhook controller（待授权）。
- `payment-event-normalizer.ts`
- `payment-intake.service.ts`
- `postgres-payment-intake.store.ts`
- contracts/webhook 枚举冻结（需冻结边界评估）
- 新 key registry 或配置（需密钥治理授权）

限制：

- 具体 Provider 算法/Header/字段未提供时，只实现通用接口与 BLOCKED 状态。
- 不得连接真实 Provider。
- 不得使用真实 secret。

### 4.5 Phase P0-E：Provider Retrieve / UNKNOWN 恢复

目标：Provider 权威状态确认后方可恢复。

拟变更范围：

- Provider Retrieve port/adapter 抽象。
- UNKNOWN retry/review 状态处理。
- `recoverUnknownOperations()`。
- 证据持久化。
- 负向测试。

限制：

- 无 Provider 合同不得实现具体 endpoint。
- 未知/冲突一律 NEEDS_REVIEW。
- 不得自动结算、不得自动退款成功。

### 4.6 Phase P0-F：全量复验与 M8 复评

- typecheck、lint、format:check、test、build。
- OpenAPI validate。
- `verify:migration-ledger`。
- PG16 Runtime（涉及 DB 时）。
- Browser E2E（涉及 UI 时）。
- P0 负向测试全量。
- M8 gate 输出。
- 最终备份与 CURRENT 同步。

---

## 5. 冻结边界

不得修改：

- PAY-SM / PAY-EI 冻结语义。
- Financial Ledger v1 observation-only。
- Refund R2 已冻结语义。
- 0006 / 0013 / 0014 / finalize 签名。
- intent 白名单。
- 0027 Binding 不可变约束。
- `gcos_refund_load_order_context_v2()` Binding-only 语义。
- D-21/D-23/D-24 决策包。
- 创始人签署记录。

如出现冲突，停止并提交 Decision Request。

---

## 6. 明确未授权范围

本任务书草案不包含：

- F：UNKNOWN Refund Recovery 完整实施（除非 P0-E 获批并明确覆盖）。
- G：Unified Platform Audit 实施。
- H：完整运行态验收与商业发布。
- 真实 Provider 接入。
- 真实资金、退款、结算、Payout。
- 钱包、商户余额、资金托管。
- 生产环境部署。
- 真实 KYC/KYB 身份文件处理。
- 关闭 DR-M1A2-002。
- 修改冻结架构。
- 删除或清理历史备份。

---

## 7. 验收输出

正式实施后应输出：

```text
P0_IMPLEMENTATION_ACCEPTANCE_REPORT.md
P0_TEST_RESULTS.md
P0_PG16_RUNTIME_REPORT.md（如涉及 DB）
P0_BROWSER_E2E_REPORT.md（如涉及 UI）
P0_M8_REEVALUATION.md
P0_SHA256_MANIFEST.txt
```

验收结论必须分层：

```text
SOURCE_IMPLEMENTATION: PASS / FAIL / PARTIAL
MIGRATION_STATUS: APPLIED / NOT_APPLIED / N_A
PG16_RUNTIME: PASS / FAIL / NOT_RUN / NOT_VERIFIABLE
SECURITY_ACCEPTANCE: PASS / FAIL / PARTIAL
M8_GATE: GO / NO_GO / PENDING
COMMERCIAL_RELEASE: NOT READY（除非创始人另行明确 GO）
```

---

## 8. 解除阻断所需材料

| 阻断 | 所需材料 |
|---|---|
| Webhook 具体验签 | Provider 官方文档、合同、密钥协议 |
| Retrieve API | Provider API 文档、认证、字段、状态枚举、SLA |
| Live capability | 合同、能力审批、商户账户证明 |
| 对账 | settlement report 契约与授权 |
| M8 | Git 仓库、baseline manifest、浏览器 E2E、创始人签核 |
| 资金事实 | 明确资金流授权；当前仍 observation-only |

---

## 9. 草案结论

```text
P0_IMPLEMENTATION_TASKBOOK_DRAFT: READY_FOR_FOUNDER_REVIEW
FOUNDER_APPROVAL: PENDING
IMPLEMENTATION_AUTHORIZED: NO
SOURCE_MODIFIED: NO
DATABASE_MODIFIED: NO
MIGRATION_EXECUTED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
F_G_H_AUTHORIZED: NO
```

本草案等待创始人逐项裁决和正式授权。
