# 02_REQUIREMENT_TRACEABILITY — 需求 → 实现 → 测试 → 证据

## 1. 基线矩阵

唯一矩阵：`docs/internal-readiness/final-internal-completion/GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv`（143 数据行 + 1 表头，21 列）。

现场统计（与交接文件 04 一致）：

| 状态 | 全部 | PRD136 | NEW_GAP7 |
|---|---:|---:|---:|
| DONE | 55 | 52 | 3 |
| IMPLEMENTED_UNVERIFIED | 5 | 5 | 0 |
| PARTIAL | 64 | 60 | 4 |
| NOT_IMPLEMENTED | 2 | 2 | 0 |
| BLOCKED_EXTERNAL | 8 | 8 | 0 |
| BLOCKED_AUTH | 9 | 9 | 0 |
| DEFECT / DEPRECATED | 0 | 0 | 0 |

PRD136 完成率固定按 DONE/136 = 38.2%；IMPLEMENTED_UNVERIFIED 单列，不并入 DONE。

## 2. 63 项可内部完成缺口

筛选口径：状态 ∈ PARTIAL / IMPLEMENTED_UNVERIFIED / NOT_IMPLEMENTED，且非外部依赖、非 ChatGPT 决策项。

分组：交易 9、W3 2、SaaS 7、后台 12、账户 6、运营 8、数据库 5、隐私 8、灾备 6 = 63。

逐项事实核验见 `evidence/GAP_TRIAGE_002.md`。核心结论：

- 60/63 项有可定位源码路径；2 项为 `STATIC_NO_MATCH`（FIN-005、OPS-005），PAY-007 路径写法失效但测试存在。
- 53/63 项矩阵列出测试路径；其中 SUB-001…004、USAGE-001…003 等 10 项矩阵写 `NONE`，但实际 `apps/api/src/unified/unified-domain.test.ts` 已存在并在全量 API 测试中通过。
- 代码存在 ≠ DONE。多数 PARTIAL 的真实阻塞是授权/决策边界（schema/API 未授权、未定价、生产持久化、真实 Provider、DEC-01…DEC-07），按任务书不得升 DONE。

## 3. 关键需求到证据的映射（已复核）

| 需求/缺陷 | 实现位置 | 测试/运行证据 |
|---|---|---|
| W2 模板复制 API | `apps/api/src/website/website.controller.ts:383`、`template.service.ts:254`、前端 `apps/web/src/app/dashboard/website/templates/page.tsx` | `template.service.test.ts`、`template-compat-matrix.test.ts`（5 项），API 全量 PASS |
| 账户关闭前置检查（买家侧） | `apps/api/src/identity/postgres-account-lifecycle.store.ts:287` | HTTP 403 `ACCOUNT_CLOSURE_OPEN_ORDERS`，identity vitest |
| `merchant_review_decision` | `apps/api/src/auth/high-risk-operation.registry.ts:278`、`apps/api/src/auth/mfa-policy.ts:40`、`apps/api/src/platform/platform-operations.controller.ts:105` | 专项一致性测试由本轮 Step-up 执行体补充 |
| SaaS 订阅/权益 | `apps/api/src/unified/subscription.ts` | `apps/api/src/unified/unified-domain.test.ts` PASS |
| 用量计量/配额/账单 | `apps/api/src/unified/usage-metering.ts` | 同上 PASS；`chargeStatus=NOT_PRICED`、`monetaryEffect=NONE` |
| W3 主题 preset / 发布一致性 | `apps/api/src/website/site-settings.ts` 等 | 源码存在，浏览器交互证据仍 PARTIAL |
| 冻结支付状态机 | `packages/contracts/src/payment-state-machine.ts` | SHA `b2eb4b06…` 未变 |
| session guard | `apps/api/src/auth/session.guard.ts` | SHA `ae4ce7cd…` 未变 |
| platform guard | `apps/api/src/platform/platform.guard.ts` | SHA `1f2cf6c2…` 未变（交接文档 `src/auth/` 为路径笔误） |

## 4. 状态更新规则

- 只有源码 + 单测/集成 + 真实运行日志 + 对应授权/决策齐备，才可从 PARTIAL 升 DONE。
- 仅 MANUAL_PATH 的 5 项（TEN-005 / STORE-002 / ORD-004 / PAY-007 / ADM-007）保持 IMPLEMENTED_UNVERIFIED。
- 外部依赖 8 项、授权决策 9 项、NEW_GAP-001/002/003 保持原状态。
- 本轮不重写已通过模块，只做回归与必要修复。

## 5. 本轮终态矩阵（交付物）

`GCOS_REMEDIATION_002_FINAL_MATRIX.csv`（本目录，143 行 × 24 列）：在原 21 列基础上新增「本轮终态状态 / 本轮证据改动 / 状态变更理由」3 列。原状态分布保持不变（DONE 55 / IMPLEMENTED_UNVERIFIED 5 / PARTIAL 64 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9），**未虚标任何项为 DONE**。本轮有实质改动的 4 项：

| 需求 ID | 原=终态 | 本轮改动 | 保持原状态的原因 |
|---|---|---|---|
| AUTH-004 | PARTIAL | Step-up body 绑定/原子消费/审计事件 + 专项测试 | DEC-04/05 多实例持久化与运行时开关未决策 |
| SEC-002 | PARTIAL | 多实例决策证据包（调用链/失败证据/候选方案） | 共享存储需架构决策，未擅自实施 |
| AUTH-008 | PARTIAL | 账户关闭卖家侧 6 项前置检查 + 14 测（identity 32 tests PASS） | 导出编排与 DEC-06 未决策；卖家侧隔离 HTTP 证据待补 |
| STORE-002 | IMPLEMENTED_UNVERIFIED | W3 报告收口：duplicate API + 前端 + compat 5 项 | 真实浏览器交互证据未归档 |
