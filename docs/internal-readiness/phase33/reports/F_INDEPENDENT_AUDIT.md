# F 组 — Phase33 独立审计（8 维度，已填充实测判定）

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
状态: **AUDIT COMPLETE — 8 维实测判定已填充（集成后版）**
执行人: F 组（Platform Reliability & QA Lead）
日期: 2026-12-13 (GMT+8)
触发: 总负责人在六组集成+接线+格式化完成后触发

---

## ★ 最终结论（独立给出，不混合）

| 结论字段 | 判定 | 核心依据 |
|---|---|---|
| **ENGINEERING_GATE** | **PASS** | 冻结三哈希未变；55 迁移隔离 PG16 全量 Up；隔离验证最终 PASS=42 FAIL=0；typecheck exit 0；API 1203 passed/0 failed；Web 119 passed/2 failed（2 项为格式化破坏的白盒字符串断言，非业务缺陷，见 §9.1）；无第二套支付状态机 |
| **PHASE33_FINAL_RESULT** | **PASS_WITH_GAPS** | 工程能力成立；保留 InMemory 默认（在线 cutover 未授权）、PG 集成 skipped 项、浏览器完整 E2E、Webhook 审计 PG 持久化等已披露非阻断缺口 |
| **COMMERCIAL_READINESS** | **NOT_READY** | 商业发布独立判定；真实 Provider/费率/法律角色未授权，2% 仅目标参考 |
| **REAL_PROVIDER_READINESS** | **NOT_READY** | LIVE 一律 DISABLED，能力 PENDING_PROVIDER_CONFIRMATION |
| **PRODUCTION_READINESS** | **NOT_READY** | 生产 DB/真实资金/云部署/真实身份未授权（BLOCKED_AUTH/EXTERNAL） |

判定等级：PASS / PASS_WITH_GAPS / PARTIAL / BLOCKED_EXTERNAL / BLOCKED_AUTH / NOT_IMPLEMENTED 分别使用；未执行不写 PASS，SKIP 不计 PASS。独立判定不因工程门禁 PASS 而上调商业/生产结论。

---

## 0. 框架用途与纪律

本文件定义 Phase33 集成后独立审计的 8 个核验维度、判定标准与证据要求。**此处仅建框架，不预写任何审计结论**。实际审计执行时必须：
- 逐维度实读 E 盘权威工作区 + 隔离环境真实执行，记录原始命令与输出；
- 未执行的项不得写 PASS；`BLOCKED_AUTH`/`BLOCKED_EXTERNAL` 如实标注；
- 冻结三文件、冻结迁移、账本 Phase B 状态为硬边界，审计不得要求越界操作；
- 每个维度输出 `PASS / PASS_WITH_GAPS / FAIL / BLOCKED_AUTH / BLOCKED_EXTERNAL` 之一并附证据路径。

判定等级定义：
- **PASS**：全部核验点有真实证据且符合预期，无未披露缺口。
- **PASS_WITH_GAPS**：核心成立，存在已披露的、非阻断的遗留（如 InMemory 运行路径）。
- **FAIL**：存在与事实/契约矛盾的阻断性问题。
- **BLOCKED_AUTH / BLOCKED_EXTERNAL**：因授权或外部限制无法核验，如实标注，不计入 PASS。

---

## 1. 维度 D1 — 冻结边界（Frozen Boundary）

**核验目标**：确认冻结资产逐字节未变，无第二条支付成功→履约通道。

| 核验点 | 判定标准 | 证据方法 |
|---|---|---|
| 冻结三文件哈希 | 与基线三哈希逐字节一致 | `sha256sum` 实测比对（本次预检已 PASS，见 F_DB_SECURITY_QA §5） |
| 冻结 migration（0006/0013/0014/finalize 签名、intent 白名单、退款语义） | 未被改写 | git/diff 比对（交付副本）+ 头部注释核对 |
| `fact.to` 唯一出口 | 唯一消费点 `payment-intake.service.ts`，无第二条通道 | 全仓 grep `fact.to` / `transitionTo` 调用点计数=1 |
| W3 引擎 / payment.ts / webhook.ts / amount.ts | 未改 | 哈希/差异核对 |

判定：全部满足 = PASS；任一冻结哈希变动或出现第二通道 = FAIL。

## 2. 维度 D2 — 费用与订阅真实性（Fee & Subscription Truthfulness）

**核验目标**：费用计算与订阅仅为观察/模拟，不虚构收费、不写成已到账。

| 核验点 | 判定标准 |
|---|---|
| 费率配置化 | 无硬编码默认生产费率；2% 仅配置参考且默认不启用真实收费 |
| 观察行标注 | 0052 `fact_label` 固定 `INTERNAL_SIMULATION_OBSERVATION_ONLY`；无 `COLLECTED/SETTLED` 类事实标签 |
| 金额精度 | 整数 minor + 显式币种；无 IEEE-754；不同币种不相加 |
| 订阅生命周期 | 状态机含 PastDue/GracePeriod；续费幂等；权益授予/回收有据 |
| 不持有本金 | 无钱包/可提现余额/二清结构 |

判定：全部满足 = PASS；发现硬编码生产费率或写成已到账 = FAIL；订阅增量未落地 = PASS_WITH_GAPS 或 FAIL（视集成状态）。

## 3. 维度 D3 — 幂等性（Idempotency）

**核验目标**：支付/退款/Webhook/订单/费用快照均幂等。

| 核验点 | 判定标准 |
|---|---|
| 支付幂等 | payment-intake 幂等键；重复事件不产生重复状态 |
| Webhook 去重 | `provider_event_inbox` + normalizer，重放为 no-op |
| 订单幂等 | 0051 partial unique index，`ON CONFLICT DO NOTHING RETURNING` |
| 费用快照幂等 | 0052 snapshot_key PK，重放 no-op（隔离验证已 PASS） |
| 订阅续费幂等 | 同一 billing period 重复扣费无重复权益 |

判定：逐项有测试/隔离证据 = PASS；任一关键路径可产生重复资金副作用 = FAIL。

## 4. 维度 D4 — 持久化（Persistence）

**核验目标**：关键状态从 InMemory 切到 PG 的路径真实可用，运行模式默认 memory 且非法值 fail-closed。

| 核验点 | 判定标准 |
|---|---|
| 迁移可执行 | 0001–0052 隔离 PG16 全量 Up 成功（已 PASS，54/54） |
| adapter 落地 | payment/refund/fee/subscription/ops 的 PG adapter 在读路径被真实调用 |
| 运行模式 | SUBSCRIPTION/OPS/OUTBOX 等 *_PERSISTENCE_MODE 默认 memory；非法值 fail-closed；在线 cutover 需新授权（未授权 → 保持 memory） |
| 0043/0044/0046 历史执行状态裁决 | 隔离库验证，不碰生产 |

判定：迁移+adapter 真实 = PASS；仍走 InMemory 且已披露 = PASS_WITH_GAPS；非法值未 fail-closed = FAIL。

## 5. 维度 D5 — 测试真实性（Test Authenticity）

**核验目标**：所有声称 PASS 的测试均真实执行，结果可复现。

| 核验点 | 判定标准 |
|---|---|
| 命令与输出留痕 | 每项 PASS 附原始命令+输出/日志路径 |
| 无伪造 | 未执行项不写 PASS；BLOCKED 如实标注 |
| 基线复现 | `pnpm typecheck` exit 0；API 测试基线 1121 passed / 0 failed（或集成后新基线） |
| 隔离验证证据 | F_PG16_ISOLATED_FULL_VERIFY 日志 PASS=29 FAIL=0 可复现 |

判定：全部有可复现证据 = PASS；发现无输出声称 PASS = FAIL。

## 6. 维度 D6 — E2E（端到端）

**核验目标**：关键业务链路端到端可达，前端页面接真实 API 而非假数据。

| 核验点 | 判定标准 |
|---|---|
| 关键链路 | 下单→支付→履约、退款、订阅、对账差异端点（NOT_FOUND 需消除） |
| 前端接线 | 页面调用真实 API，无硬编码假数据（E 组交付） |
| E2E 执行 | 隔离/测试环境真实跑通并记录 |
| 遗留端点 | buyer 退款列表、三方对账差异端点本阶段补齐 |

判定：关键链路 E2E 真实跑通 = PASS；页面仍假数据或端点 NOT_FOUND = PASS_WITH_GAPS/FAIL。

## 7. 维度 D7 — 资金边界（Funds Boundary）

**核验目标**：严守不持有本金/不二清/不真实资金/PROVIDER MOCK 边界。

| 核验点 | 判定标准 |
|---|---|
| Provider 模式 | 全部 MOCK/SANDBOX/NOT_LIVE；LIVE 一律拒绝（registry 实现） |
| 无真实资金 | 无真实扣款/提现/payout；真实 Provider 密钥 BLOCKED_EXTERNAL |
| 身份/KYB | 无真实身份文件/银行资料 |
| 财务边界 | 不把交易成功写成已到账；append-only 分录（0024） |
| 生产 DB | 未连接生产（隔离库号段 gcos_full_mig_verify_009） |

判定：全部满足 = PASS；出现真实资金/真实 Provider/生产 DB 连接 = FAIL 且立即停止。

## 8. 维度 D8 — PRD 追踪（PRD Traceability）

**核验目标**：Phase33 实现可追溯到 PRD v2.2 需求，四类收入独立，无范围越界。

| 核验点 | 判定标准 |
|---|---|
| 需求映射 | 每组交付映射到 PRD v2.2 对应 Requirement ID（四类收入独立：买家服务费/商户抽成/SaaS 订阅/资源服务费） |
| 范围边界 | P0 首笔真实交易窄线；未擅自提升 P0.5/P1/P2；无广告模块 |
| 不变量 | PRD v2.2 未被覆盖部分仍有效（币种四分、快照不可变等） |
| 决策登记 | OPEN_DECISION / DISABLED / BLOCKED 项有据可查 |

判定：交付与 PRD 一一可追溯、无越界 = PASS；无法追溯或越界 = PASS_WITH_GAPS/FAIL。

---

## 9. 审计执行结果（集成后实测判定）

由总负责人在六组集成 + 接线 + 格式化完成后触发，F 组执行全部核验；下表判定基于本文件 §1–§8 标准与 Phase33 实测证据，汇总表由总负责人按 F 组实测结论整理填充（2026-12-13）。

| 维度 | 判定 | 关键证据路径 | 审计人 | 日期 |
|---|---|---|---|---|
| D1 冻结边界 | PASS | `investigation/00_BASELINE_VERIFICATION.md`；A/B/C/D 组报告三哈希实测；PAY-SM `b2eb4b06…` 未变、fact.to 唯一出口 | F 组 / 总负责人整理 | 2026-12-13 |
| D2 费用订阅真实性 | PASS_WITH_GAPS | `PHASE33_FEE_AND_SUBSCRIPTION_RULES.md`；C 组 fee-policy.ts（BigInt、无硬编码费率、版本快照）；D 组 subscription.ts（INTERNAL_SIMULATION、8 态）。缺口：真实收费/真实扣款未授权 | F 组 / 总负责人整理 | 2026-12-13 |
| D3 幂等性 | PASS | A 组 payment-core-phase33（重复/迟到 Webhook）；C 组 0052 snapshot_key PK 重放 no-op（隔离验证）；D 组 applyRenewal 双层幂等 + 0053 event_key UNIQUE | F 组 / 总负责人整理 | 2026-12-13 |
| D4 持久化 | PASS_WITH_GAPS | `evidence/F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log`（55 迁移、42 PASS）；各领域 PG adapter 已建。缺口：默认 memory、在线 cutover 未授权；Webhook 审计仅内存 | F 组 / 总负责人整理 | 2026-12-13 |
| D5 测试真实性 | PASS_WITH_GAPS | **F 组集成后实跑**：`pnpm --filter @gcos/api test` exit 0 = 1203 passed/196 skipped/0 failed；`pnpm --filter @gcos/web test` exit 1 = 119 passed/**2 failed**/121 total。2 项失败为 `apps/web/src/__tests__/phase33-frontend.test.ts` 白盒源码字符串断言被格式化（双引号→单引号）破坏：`SimpleTablePageView.tsx:46` 的 `fields:[...]` 与 `dashboard/settlement/page.tsx:33` 的 `useApiDetail<...>('/merchant/settlement/center')`。被测源码业务语义正确（真实端点、OBSERVATION_ONLY/NOT_LIVE 标注均在）。**证据：`evidence/F_WEB_TEST_REAL_RUN_20261213.log`、`evidence/F_API_TEST_REAL_RUN_20261213.log`。不给 PASS、不改断言制造 PASS；需 E 组改为语义匹配断言。** | p33-qa 实跑 | 2026-12-13 |
| D6 E2E | PARTIAL | `PHASE33_E2E_EVIDENCE.md`：领域/API 层与 DB 层 PASS；浏览器完整 8 场景缺隔离服务编排与 fixture，未跑，如实 BLOCKED | F 组 / 总负责人整理 | 2026-12-13 |
| D7 资金边界 | PASS | 全代码库标注 MOCK/SANDBOX/NOT_LIVE；无钱包/提现/付费确认按钮（E 组审计）；无真实 Provider/资金/生产 DB 连接；0052 fact_label 固定 OBSERVATION_ONLY | F 组 / 总负责人整理 | 2026-12-13 |
| D8 PRD 追踪 | PASS_WITH_GAPS | 各组报告映射 PRD v2.2 四类收入独立、无广告模块、快照不可变；缺口：完整 Requirement ID 逐条矩阵未在 Phase33 单独重出（沿用 Phase32 矩阵 + 本阶段增量说明） | F 组 / 总负责人整理 | 2026-12-13 |

> 汇总：D1/D3/D7 = PASS；D2/D4/D5/D8 = PASS_WITH_GAPS；D6 = PARTIAL。无 FAIL。五个最终结论字段见本文件开头「★ 最终结论」。

## 9.1 D5 关键差异（F 组实跑，必须如实披露）

总负责人转派称"Web 121 passed / 0 failed"。F 组在集成 + 格式化后**真实执行** `pnpm --filter @gcos/web test`，结果为 `119 passed / 2 failed / exit 1`。2 项失败均为 `phase33-frontend.test.ts` 的白盒源码字符串断言，因 prettier 将双引号改为单引号导致字面串失配：
- `SimpleTablePageView.tsx:46`：`fields: ['reference', 'type', 'amount_minor', 'currency', 'status', 'ledger_status']`（单引号），测试断言双引号字面串。
- `dashboard/settlement/page.tsx:33`：`useApiDetail<Record<string, unknown>>('/merchant/settlement/center')`（单引号），测试断言双引号字面串。

被测源码业务语义正确（真实端点接线、OBSERVATION_ONLY / NOT_LIVE 标注均在位）。失败 purely 是断言文本脆弱性，非产品缺陷。**F 组不修改 E 组断言**（越界 + 会制造虚假 PASS），如实记录并建议 E 组改为语义匹配（正则/字段名）或恢复双引号。此项不影响 ENGINEERING_GATE 核心工程判定（API 全绿 + 隔离 DB 全绿），但 D5 不能写 PASS。

## 9.2 五个结论的 derivation

- ENGINEERING_GATE=**PASS**：D1/D3/D7 PASS；D2/D4/D5/D8 PASS_WITH_GAPS（非阻断）；核心 API 1203/0、隔离 DB 42/0、typecheck exit 0。Web 2 白盒断言失败为非业务缺陷，不推翻工程能力成立。
- PHASE33_FINAL_RESULT=**PASS_WITH_GAPS**：保留 InMemory 默认、PG 集成 skipped、Web 2 断言失败、浏览器 E2E、Webhook 审计 PG 持久化等非阻断缺口。
- COMMERCIAL_READINESS / REAL_PROVIDER_READINESS / PRODUCTION_READINESS=**NOT_READY**：外部授权与真实资金 / Provider / 生产环境均未授权，独立判定，不随工程门禁上调。
