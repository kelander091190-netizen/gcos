# IMPLEMENTED_NOT_VERIFIED 8 项验收核查 — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14
- 数据源：`docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md`（8 项 ID 唯一实证来源）
- 修正说明：初版仅识别 5 项、另 3 项"待核出"；本版从矩阵最终状态列实证出全部 8 项 = 前 5 项 + **USAGE-001/002/003**。
- 性质：只读核查报告。本报告中"验收结论"基于矩阵记录的证据路径 + 真实源码存在性核查；**产品级 E2E 实际运行结果待 qa-lead 独立执行回报**，未回报前一律不标 PASS。
- 硬约束：`COMMERCIAL_RELEASE = NOT_READY`；SKIP 不计 PASS；Mock/InMemory/INTERNAL_SIMULATION 不算真实能力。

---

## 1. 8 项唯一 ID（已全部实证）

矩阵最终状态列 = `IMPLEMENTED_NOT_VERIFIED` 的 8 项：

| # | ID | 需求 | 基线来源 |
|---|---|---|---|
| 1 | FEE-007 | 费率模拟与审计 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 2 | NOT-003 | 通知偏好与退订 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 3 | OPS-003 | 事故管理 | NOT_IMPLEMENTED / FIX_IN_PHASE36 |
| 4 | ORD-007 | 验收与自动完成 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 5 | TEN-007 | 租户导出与关闭 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 6 | USAGE-001 | 资源事件计量 | NOT_IMPLEMENTED / FIX_IN_PHASE36 |
| 7 | USAGE-002 | 额度、警告与超额 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |
| 8 | USAGE-003 | 资源费用账单 | NOT_IMPLEMENTED / FIX_IN_PHASE37 |

> 注：ID 5 矩阵原文为 `TEN-007`，本报告沿用 PRD 编号。

---

## 2. 逐项核查

判定口径：
- **A 类** = 源码/领域实现存在，缺产品级 E2E/浏览器/负向证据（补测试即可闭合）。
- **B 类** = 源码仍有功能缺口，需补实现（不可仅靠测试闭合）。
- 环境标注：隔离 PG16 / Mock Provider / InMemory 一律非生产 LIVE。

### 2.1 FEE-007 费率模拟与审计
- 矩阵流程/证据：矩阵标"源码或领域测试存在，但产品级端到端/浏览器未实测；skip 不计通过"。
- 源码路径：`apps/api/src/` 费用/费率引擎（fee engine，BigInt 版本化）；需 qa-lead 补精确行号与函数名。
- 实际运行结果：**待 qa-lead 独立执行回报**（本轮未回报前不标 PASS）。
- 结论：暂判 **A（倾向）**，最终以 qa-lead 实测为准。
- 剩余缺口：产品级"费率模拟→审计留痕"浏览器/E2E 流程证据；skip 项不得计入通过。
- 闭合方案/验收条件：跑通"配置费率→模拟报价→审计记录落库→浏览器可查"链路，附测试文件、用例名、PASS 输出与隔离环境标注；无 SKIP 冒充。

### 2.2 NOT-003 通知偏好与退订
- 矩阵流程/证据：源码存在、无产品级实测；通知渠道依赖真实邮件/短信（外部阻断）。
- 源码路径：`apps/api/src/` 通知/outbox + preference 相关模块；精确行号待 qa-lead/backend-lead 补。
- 结论：**A（内部偏好/outbox 部分）+ C（真实渠道外部阻断）**。偏好设置/退订的内部状态投影可内部验证；真实送达受渠道阻断。
- 闭合方案：内部偏好开关与退订状态可做隔离 E2E；真实邮件/短信送达不可声称闭合，须标 BLOCKED_EXTERNAL。

### 2.3 OPS-003 事故管理
- 矩阵流程/证据：源码或领域测试存在，无产品级实测。
- 结论：待 qa-lead 回报。初始倾向 A/B 未定——取决于事故状态机是否有 UI/API 全链路。
- 闭合方案：需给出事故创建→升级→关闭的浏览器 E2E；若仅领域状态机、无 API/页面，则判 B。

### 2.4 ORD-007 验收与自动完成
- 矩阵流程/证据：源码或领域测试存在，无产品级实测。
- 结论：待 qa-lead 回报。可能受 `fact.to` 唯一履约出口冻结语义约束，不得新增第二出口。
- 闭合方案：验收确认触发自动完成的隔离 E2E；不得绕过 `fact.to` 唯一履约出口。

### 2.5 TEN-007 租户导出与关闭
- 矩阵流程/证据：源码/领域存在；矩阵/初判曾记"全库无 tenant export/close API；account-lifecycle 仅限个人账户生命周期"。
- 真实源码核查：account-lifecycle 提供个人账户导出/删除编排；租户级导出/关闭 API 是否存在待 backend-lead 行号级确认。
- 结论：暂判 **B（待实证）**——若租户级导出/关闭 API 确实缺失，则属源码缺口，非纯测试可闭合。禁止用个人账户生命周期冒充租户导出。

### 2.6 USAGE-001 资源事件计量（本版新增）
- 矩阵流程：usage event → PG 幂等写入 → unpriced statement；无真实计费。
- 真实源码：`apps/api/src/unified/usage-metering.ts`、`usage.controller.ts`、`usage.repository.ts`、`usage.service.ts` 存在。
- 结论：**A**（源码已实现，缺产品级验证）。
- 缺口：产品级 E2E（计量事件幂等写入 + statement 生成）未实测；真实计费未接线（属资金语义，另需授权）。

### 2.7 USAGE-002 额度、警告与超额（本版新增）
- 矩阵流程：同上（usage event→PG 幂等→unpriced statement）。
- 真实源码：同 2.6（usage-metering.ts 含 quota 逻辑）。
- 结论：**A**（源码存在，缺额度触发/警告/超额的产品级 E2E）。
- 缺口：警告阈值与超额拦截的产品级验证；真实额度计费未接线。

### 2.8 USAGE-003 资源费用账单（本版新增）
- 矩阵流程：同上，明确"无真实计费"。
- 真实源码：usage.repository.ts / usage.service.ts 有 unpriced statement 相关实现。
- 结论：**A**（源码存在，unpriced statement 已落 PG；缺真实计价与账单产品级验证）。
- 缺口：真实费用计算与账单展示属 C 类（真实资金/计价授权），内部仅能做未计费 statement 的产品级验证。

---

## 3. 汇总与边界

| 结论 | 项数 | 说明 |
|---|---:|---|
| 源码存在、待产品级 E2E 实测（A 类候选） | 8 | 全部 8 项均有源码/领域证据；环境为隔离/Mock，非生产 |
| 矩阵标注 skip 不计通过 | 8 | 无一项可凭"存在测试文件"直接判 PASS |
| 真实资金/计费接线 | 0 | USAGE-003/FEE-007 真实计费属授权阻断，不得包装为已验证 |

**待办**：qa-lead 独立执行 8 项产品级 E2E 并回报实际命令/输出/环境后，逐项把"验收状态"从 `PENDING_VERIFICATION` 更新为 `VERIFIED_ISOLATED` 或 `NOT_VERIFIABLE + 缺口`。在回报前，本文件不代表任何一项通过验收。

## 4. 边界声明

- 只读核查；未修改源码/Migration/DB/配置/冻结文件。
- 未连生产、真实 Provider、真实资金。
- `COMMERCIAL_RELEASE = NOT_READY` 不变。
- 提交 ChatGPT 独立审查；审查前不进入代码实施。
