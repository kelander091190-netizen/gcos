# Post-E P0 Remediation Design Final Report

任务编号：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001`  
任务性质：DESIGN_ONLY / 安全架构设计、现状核查、整改方案设计、实施准备  
完成时间：2026-12-05  
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

---

## 1. 最终结论

```text
DESIGN_STATUS: PASS_WITH_LIMITATIONS
SOURCE_MODIFIED: NO
DATABASE_MODIFIED: NO
MIGRATION_EXECUTED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
P0_DESIGNED: 4
P0_REMAINING_OPEN: 4
F_G_H_AUTHORIZED: NO
IMPLEMENTATION_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

说明：

- 本轮完成了四项 P0 的统一架构设计、源码现状核查、调用点清单、测试矩阵、依赖矩阵和实施任务书草案。
- 本轮没有修改应用源码、冻结文件、Migration、数据库、权限、Provider 配置或真实资金路径。
- 新增内容仅为设计文档和普通文档，位于 `docs/security/post-e-p0-remediation-design/`。
- `PASS_WITH_LIMITATIONS` 表示设计层完整，但 Provider 合同/API/密钥/能力审批缺失项已明确标记为 `BLOCKED_BY_PROVIDER_CONTRACT`。
- 设计完成不等于任何 P0 已修复，不等于 F/G/H 已授权，不等于商业发布 READY。

---

## 2. 交付物清单

| 序号 | 文件 | SHA-256 | 字节数 |
|---:|---|---|---:|
| 1 | `P0_SOURCE_BASELINE_AND_CALLSITE_INVENTORY.md` | `ba74fe938e7aafec7b82cf4e9ccbc09e7b693683ac168ef37bcccc6f145738d0` | 21288 |
| 2 | `SEC07_WEBHOOK_SECURITY_DESIGN.md` | `d8169df860acf4efc96b3bb4ce8cda3bbec221a74f8b259880f0ff40dd236973` | 12188 |
| 3 | `SEC02_PROVIDER_RETRIEVE_AND_UNKNOWN_DESIGN.md` | `7b1078f861a6189162a4e7552f2edfbca5b3ff448101dfe41aeb42720fff4cb9` | 12474 |
| 4 | `SEC03_PROVIDER_CAPABILITY_REGISTRY_DESIGN.md` | `6cd217338c508cfc925055dce745fff53cc651f23cdd46970f57f5d76c3da86b` | 10594 |
| 5 | `RESOLVE_UNKNOWN_BINDING_AND_EVIDENCE_DESIGN.md` | `a0c0ae0a38722bc95cdbb29181447f387a86e9662a730acf37c15c2bc2dba025` | 14972 |
| 6 | `M8_EXECUTABLE_RELEASE_GATE_DESIGN.md` | `b1916d1779665f543dc069725af1ea3182cb1bdf84a6da8111f9f705b93fa7b4` | 9952 |
| 7 | `SECURITY_GOVERNANCE_AND_MUST_RULE_PROTECTION_DESIGN.md` | `8c1c38d7aae1ab909aa12e92cd4fdbdf4f4013a67b486e6a0045b4f06697560e` | 8643 |
| 8 | `P0_REMEDIATION_DEPENDENCY_AND_PRIORITY_MATRIX.md` | `f11d8a902a63a579fa9bd531a3c52341569db00bffbaa503cb73bc5fe9d0a853` | 8608 |
| 9 | `P0_TEST_AND_ACCEPTANCE_MATRIX.md` | `1439976e649121fd7ce13caf9ed0812d631a77fbcd88a1ff11e4bcbad0cbf782` | 8015 |
| 10 | `P0_IMPLEMENTATION_TASKBOOK_DRAFT.md` | `d9daacf65d1db2bcf31ed873efcc60cff277720ad347698c6762f329cc3a8dd9` | 6970 |
| 11 | `P0_DESIGN_FINAL_REPORT.md` | 本文件不自列哈希 | — |

---

## 3. 四项 P0 设计结论

### 3.1 GAP-P0-01 / SEC-11：M8 Go/No-Go 发布门禁

设计结论：**DESIGNED / NOT_IMPLEMENTED / NO_GO**

已明确：

- CI PASS 不等于商业发布批准。
- 当前 CI 只覆盖静态检查、单测、OpenAPI lint、build、密钥扫描。
- `verify:baseline` 因 `GCOS_M0_BASELINE_MANIFEST.md` 缺失而不可用。
- 工作区不是 Git 仓库，无法提供 Commit/Tag/diff 证据。
- 无浏览器 E2E、截图或录屏。
- 发布门禁必须输出机器可读状态和人类可审计报告。
- 任何关键证据缺失、过期、不一致均阻断发布。

当前状态：

```text
CURRENT_M8_RELEASE_STATUS: NO_GO
```

### 3.2 GAP-P0-02 / SEC-07：Provider Webhook 安全

设计结论：**DESIGNED_WITH_PROVIDER_BLOCKERS / NOT_IMPLEMENTED**

已明确：

- 当前唯一入口是内部 token-gated `POST /api/v1/internal/payment-events`。
- 内部 token 常量时间比较不是 Provider 签名验证。
- `occurred_at` 仅透传，无时间窗。
- 现有幂等/冲突是本地 PAY-SM/DB/Service 机制，不是防重放签名的替代。
- 设计覆盖 rawBody 读取、签名验证、时间窗、重放保护、事件 ID 幂等、账户/环境/订单校验、密钥版本、轮换、撤销、告警和人工调查。
- 明确区分签名有效、事件新鲜、Provider 权威状态和订单金额匹配。
- 具体 Provider 算法、Header、字段、密钥协议全部 `BLOCKED_BY_PROVIDER_CONTRACT`。

### 3.3 GAP-P0-03 / SEC-03：Provider Capability Registry

设计结论：**DESIGNED_WITH_PROVIDER_BLOCKERS / NOT_IMPLEMENTED**

已明确：

- 当前不存在 Registry 表、服务、守卫或 `getCapabilities` 调用。
- `PROVIDER_MODE`、`B_PATH_ENABLED` 是死配置。
- `MOCK_PAYMENT_ENABLED` 只覆盖订单创建与模拟支付。
- 平台 RBAC 不等同于 Provider capability。
- 设计采用 Default Deny。
- 已列出 HTTP API、管理后台、内部服务、Webhook、Worker、Scheduler、恢复任务、批处理、脚本的全部调用点。
- 未授权、过期、撤销、未知环境、账户/租户/地区不匹配均 fail closed。

### 3.4 GAP-P0-04 / SEC-02、SEC-10：`resolveUnknown` 安全修复

设计结论：**DESIGNED_WITH_PROVIDER_BLOCKERS / NOT_IMPLEMENTED**

源码事实：

- 当前 `resolveUnknown()` 仅校验状态、generation、64-hex digest 格式。
- 不读取 Binding。
- 不校验 tenant/order/amount/currency。
- 不做 Provider 权威状态查询。
- 不检查 capability。
- `resolution='SUCCEEDED'` 时无条件写 `providerFundSource='GCOS_CASH_CLEARING'` 并触发过账与撤权链路。

设计要求：

- Binding 存在。
- Binding 属于当前订单与租户。
- Refund Context 与 Binding 一致。
- 金额、币种完全一致。
- Evidence Digest 与权威原始证据关联。
- Provider 当前权威交易状态已确认。
- Provider capability 已授权。
- 幂等、并发和状态转换条件满足。
- 任一失败保持 `UNKNOWN` / `NEEDS_REVIEW`，不得写 `GCOS_CASH_CLEARING`。

---

## 4. 根因与实际源码证据完成情况

| P0 | 根因 | 源码证据 | 完成 |
|---|---|---|---:|
| P0-01 | CI 与发布制度脱节，缺版本、E2E、baseline、签核 | `.github/workflows/ci.yml`、`RELEASE_ACCEPTANCE_POLICY.md`、`scripts/verify-baseline.mjs`、Git 实测 | 完成 |
| P0-02 | 内部 token 被用作事件入口凭证，无 Provider 验签 | `payment-internal.controller.ts:10-57`、`payment-event-normalizer.ts`、contracts/webhook.ts | 完成 |
| P0-03 | Provider capability 层完全缺失 | `types.ts:21`、`normalizer:107`、`.env.example:39-41`、源码检索 | 完成 |
| P0-04 | resolveUnknown 以调用方 resolution 直接推进金融状态 | `refund.service.ts:389-418,509-577`、0027 Binding 函数 | 完成 |

---

## 5. 失败关闭机制汇总

本设计统一要求：

```text
NO CAPABILITY RECORD -> DENY
UNKNOWN PROVIDER -> DENY
EXPIRED / REVOKED CAPABILITY -> DENY
BAD SIGNATURE -> REJECT
STALE EVENT -> REJECT
REPLAY -> NOOP OR CONFLICT
PROVIDER UNKNOWN -> KEEP UNKNOWN / NEEDS_REVIEW
LOCAL EVIDENCE MISMATCH -> NEEDS_REVIEW
ANY resolveUnknown FAILURE -> NO GCOS_CASH_CLEARING
ANY RELEASE EVIDENCE MISSING -> NO_GO
```

---

## 6. Provider 文档阻断清单

```text
PROVIDER_DOC_BLOCKERS:
  - Webhook signature algorithm
  - Webhook signature Header names
  - Webhook timestamp field and freshness window
  - Webhook key format and rotation protocol
  - Provider Retrieve API endpoint and authentication
  - Provider transaction status enum and mapping
  - Provider merchant / connected account fields
  - Provider environment definitions for Mock / Sandbox / Live
  - Provider refund / settlement / reconciliation / payout contracts
  - Provider capability approval evidence
```

上述项目全部标记 `BLOCKED_BY_PROVIDER_CONTRACT`，未伪造字段、endpoint、算法或状态。

---

## 7. P1 / P2 状态

本设计未关闭任何 P1/P2。

```text
P1_REMAINING_OPEN: 8
P2_REMAINING_OPEN: 3
```

P1/P2 已登记在：

- `P0_REMEDIATION_DEPENDENCY_AND_PRIORITY_MATRIX.md`
- `P0_TEST_AND_ACCEPTANCE_MATRIX.md`
- `P0_IMPLEMENTATION_TASKBOOK_DRAFT.md`

重点依赖：

- GAP-P1-01：Provider retrieve adapter。
- GAP-P1-02：KYB 与 Provider onboarding/capability 状态统一。
- GAP-P1-03：Mock/Live runtime mode guard。
- GAP-P1-04：Provider 字段、枚举和状态变更治理。
- GAP-P1-05：对账服务接线与人工调查。
- GAP-P1-06：Live capability 审批证据链。
- GAP-P1-07：AI Agent MUST 规则机器保护。
- GAP-P1-08：SEC 编号语义冲突。
- GAP-P2-01：lint/format 历史债务。
- GAP-P2-02：baseline manifest 缺失。
- GAP-P2-03：浏览器 E2E 缺失。

---

## 8. 冻结边界与授权声明

本轮没有：

- 修改应用源码。
- 修改冻结 PRD、MUST 规则或权威控制文件。
- 新增或执行 Migration。
- 连接或修改数据库。
- 修改 RLS、角色、GRANT、DEFINER。
- 调用真实 Provider。
- 使用真实密钥或生产配置。
- 处理真实资金。
- 建立钱包、商户余额、资金托管或 payout。
- 部署生产环境。
- 自动进入 F/G/H。
- 删除或修改历史备份。

代码与冻结边界声明：

```text
APPLICATION_SOURCE_MODIFIED: NO
FROZEN_FILES_MODIFIED: NO
MIGRATION_FILES_MODIFIED: NO
DATABASE_MODIFIED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
BACKUP_DELETED: NO
```

---

## 9. 备份与 CURRENT 同步

本轮不修改代码，不创建新的正式完整备份包。

设计文档按 POLICY-004 普通文档规则增量同步至 CURRENT 对应目录。不得删除或清理历史备份。当前正式完整 backups 数量不因本设计任务增加。

---

## 10. 最终验收标准对照

| 验收项 | 状态 |
|---|---|
| 四项 P0 均有根因和实际源码证据 | PASS |
| 每项 P0 有明确整改架构和失败关闭机制 | PASS |
| `resolveUnknown` Binding 与 Provider 权威证据链完整 | PASS_WITH_LIMITATIONS |
| Capability Registry 覆盖全部实际 Provider 调用入口 | PASS_WITH_LIMITATIONS |
| Webhook 验签与 Provider Retrieve 严格分离 | PASS |
| M8 门禁有证据输入、阻断条件和决策输出 | PASS |
| Provider 文档缺失项明确 BLOCKED | PASS |
| P1/P2 依赖已登记 | PASS |
| 测试矩阵覆盖安全负向场景 | PASS |
| 冻结边界和实施禁止事项未突破 | PASS |
| 形成可供创始人批准的实施任务书草案 | PASS |

---

## 11. 终止状态

```text
POST_E_P0_REMEDIATION_DESIGN: COMPLETE
DESIGN_STATUS: PASS_WITH_LIMITATIONS
P0_REMAINING_OPEN: 4
F_G_H_AUTHORIZED: NO
IMPLEMENTATION_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
NEXT ACTION: FOUNDER REVIEW AND EXPLICIT IMPLEMENTATION AUTHORIZATION
```

本轮完成后停止，等待创始人统一审阅。任何后续源码、Migration、数据库、Provider 或 M8 实施均必须重新获得明确授权，并在实际代码变更前完成 POLICY-004 正式完整备份。
