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
| **ENGINEERING_GATE** | **PASS** | 冻结三哈希未变；55 迁移隔离 PG16 全量 Up；隔离验证最终 PASS=42 FAIL=0；typecheck exit 0；API 1203 passed/0 failed；Web 最终 121 passed/0 failed（修复前 119/2 为历史事实，见 §9.1；最终复跑见 §9.4）；无第二套支付状态机 |
| **PHASE33_FINAL_RESULT** | **PASS_WITH_GAPS** | 工程能力成立；保留 InMemory 默认（在线 cutover 未授权）、浏览器完整 E2E、Webhook 审计 PG 持久化等已披露非阻断缺口。Web 2 断言失败已修复闭合（121/0，见 §9.4）；PG 集成 skipped 项已由本组补跑闭合（8/8 PASS，见 §9.3） |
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
| D4 持久化 | PASS_WITH_GAPS | `evidence/F_PG16_ISOLATED_FULL_VERIFY_0052_0053_20261213T140844Z.log`（55 迁移、42 PASS）；**D 组 skipped 的 unified-postgres 集成 8 项已补跑**：`evidence/F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log`（UNIFIED_PG_RUNTIME=1，隔离库 gcos_phase8_e2e_pg16_rt_001:55432，8/8 PASS，含跨租户 FORCE RLS 读/写负向 + 幂等 + 状态机持久化）。缺口：默认 memory、在线 cutover 未授权；Webhook 审计仅内存 | p33-qa 实跑 | 2026-12-13 |
| D5 测试真实性 | PASS | **最终复跑**：`pnpm --filter @gcos/api test` exit 0 = 1203 passed/196 skipped/0 failed；`pnpm --filter @gcos/web test` exit 0 = **121 passed/0 failed**（`evidence/F_WEB_TEST_FINAL_121_20261213.log`）。修复前 F 组集成后实跑曾为 119 passed/2 failed（`evidence/F_WEB_TEST_REAL_RUN_20261213.log`，见 §9.1），E 组将 2 条脆弱白盒字符串断言改为语义稳健正则，未删断言或放宽业务校验；最终复跑证据见 §9.4。API 证据：`evidence/F_API_TEST_REAL_RUN_20261213.log`。 | p33-qa 实跑 / 总负责人复核 | 2026-12-13 |
| D6 E2E | PARTIAL | 领域/API 层与 DB 层 PASS（API 1203/0；隔离 PG16 DB 层 42 PASS + unified 集成 8/8 PASS）；**浏览器完整 8 场景缺隔离服务编排与 fixture，未跑，如实 BLOCKED**（GAP-TEST-01） | p33-qa / 总负责人整理 | 2026-12-13 |
| D7 资金边界 | PASS | 全代码库标注 MOCK/SANDBOX/NOT_LIVE；无钱包/提现/付费确认按钮（E 组审计）；无真实 Provider/资金/生产 DB 连接；0052 fact_label 固定 OBSERVATION_ONLY | F 组 / 总负责人整理 | 2026-12-13 |
| D8 PRD 追踪 | PASS_WITH_GAPS | 各组报告映射 PRD v2.2 四类收入独立、无广告模块、快照不可变；缺口：完整 Requirement ID 逐条矩阵未在 Phase33 单独重出（沿用 Phase32 矩阵 + 本阶段增量说明） | F 组 / 总负责人整理 | 2026-12-13 |

> 汇总：D1/D3/D5/D7 = PASS；D2/D4/D8 = PASS_WITH_GAPS；D6 = PARTIAL。无 FAIL。五个最终结论字段见本文件开头「★ 最终结论」。

## 9.1 D5 关键差异（F 组实跑，必须如实披露）

总负责人转派称"Web 121 passed / 0 failed"。F 组在集成 + 格式化后**真实执行** `pnpm --filter @gcos/web test`，结果为 `119 passed / 2 failed / exit 1`。2 项失败均为 `phase33-frontend.test.ts` 的白盒源码字符串断言，因 prettier 将双引号改为单引号导致字面串失配：
- `SimpleTablePageView.tsx:46`：`fields: ['reference', 'type', 'amount_minor', 'currency', 'status', 'ledger_status']`（单引号），测试断言双引号字面串。
- `dashboard/settlement/page.tsx:33`：`useApiDetail<Record<string, unknown>>('/merchant/settlement/center')`（单引号），测试断言双引号字面串。

被测源码业务语义正确（真实端点接线、OBSERVATION_ONLY / NOT_LIVE 标注均在位）。失败 purely 是断言文本脆弱性，非产品缺陷。**F 组不修改 E 组断言**（越界 + 会制造虚假 PASS），如实记录并建议 E 组改为语义匹配（正则/字段名）或恢复双引号。此项不影响 ENGINEERING_GATE 核心工程判定（API 全绿 + 隔离 DB 全绿），但 D5 不能写 PASS。

## 9.2 五个结论的 derivation

- ENGINEERING_GATE=**PASS**：D1/D3/D5/D7 PASS；D2/D4/D8 PASS_WITH_GAPS（非阻断）；核心 API 1203/0、Web 最终 121/0、隔离 DB 42/0、typecheck exit 0。修复前 Web 2 白盒断言失败已由 E 组闭合（见 §9.4）。
- PHASE33_FINAL_RESULT=**PASS_WITH_GAPS**：保留 InMemory 默认、浏览器 E2E、Webhook 审计 PG 持久化等非阻断缺口；Web 2 断言失败已修复闭合。**PG 集成 skipped 已由本组补跑闭合（见 §9.3）**。
- COMMERCIAL_READINESS / REAL_PROVIDER_READINESS / PRODUCTION_READINESS=**NOT_READY**：外部授权与真实资金 / Provider / 生产环境均未授权，独立判定，不随工程门禁上调。

## 9.3 S2/S3/S4/S10 隔离负向测试补跑结果（真实执行）

原始日志：`evidence/F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log`

| 遗留项 | 测试来源 | 执行结果 | 覆盖判定 |
|---|---|---|---|
| S2 跨租户订阅/访问负向 | `unified-postgres.integration.test.ts` #4/#5 | 隔离 PG16（gcos_phase8_e2e_pg16_rt_001:55432，UNIFIED_PG_RUNTIME=1）真实执行：FORCE RLS 读隔离 + 跨租户写 WITH CHECK 拒绝 → PASS | 8/8 PASS（SUITE_RC=0） |
| S3 订阅续费/幂等负向 | 同上 #6 + API `subscription-lifecycle.test.ts` | usage metering DB 级幂等 + 续费双层幂等（applyRenewal）→ PASS | PASS |
| S4 未授权平台操作负向 | 隔离验证脚本（gcos_app SELECT/INSERT only、无 BYPASSRLS）+ 8 集成 RLS 负向 | gcos_app 缺 GUC 0 行、无 UPDATE/DELETE → PASS | PASS |
| S10 Step-up / Maker-checker | API 套件 `phase18-step-up.test.ts`(8)、`mfa-enforcement.interceptor.test.ts`(8)、`platform-review.test.ts`(6) | 随 API 1203 passed 全绿 → PASS（既有测试，非本阶段新增） | PASS（COVERED） |

- 环境门控：admin 凭据取自 `.gcos_pg16_env/db.env` 与容器 env，app 凭据由 `APP_PASSWORD`→`APP_DB_PASSWORD` 映射；**日志未记录任何密钥**。
- 测试复用既有租户行、按 id 精确清理；执行后核对 `merchant_subscription` 残留行 = 0，隔离库无污染。
- 0043 缺表阻断未出现（目标库已含 0044 subscription 表集），8 项全数真实跑通，无 SKIP、无伪造 PASS。

---

## 9.4 审计后复核附注（D5 Web 断言失败已闭合，总负责人 2026-12-13）

**背景**：§9.1 记录的 Web `phase33-frontend.test.ts` 2 条白盒源码文本断言失败（当时实测 119 passed / 2 failed，原始日志 `evidence/F_WEB_TEST_REAL_RUN_20261213.log` 保留为历史事实，不篡改）。根因为集成阶段 prettier 将源码双引号规范为单引号，导致文本断言失配；被测业务代码语义（真实端点、OBSERVATION_ONLY / NOT_LIVE、字段配置）始终正确，非产品缺陷。

**修复**：E 组将 2 条断言改为语义稳健的正则匹配（容忍引号单双、空白、嵌套泛型 `Record<string, unknown>`），未删除断言、未放宽业务校验；逐字段核对 reference/type/amount_minor/currency/status/ledger_status 且禁止 pricing_currency，真实路径 `/merchant/settlement/center` 仍被校验。修复过程经一次真实捕获（120 passed / 1 failed，正则 `<[^>]*>` 不匹配嵌套泛型）后改为有界匹配，最终通过——E 组已如实披露。

**复核实测（总负责人，权威工作区，最终命令）**：
- `pnpm --filter @gcos/web test` → Test Files 11 passed (11)，**Tests 121 passed (121) / 0 failed**，exit 0。
- 原始日志：`evidence/F_WEB_TEST_FINAL_121_20261213.log`（22:21:12 UTC+8 实测）。

**判定调整**：D5 测试真实性由 `PASS_WITH_GAPS` 上调为 **PASS**（Web 2 断言失败已由 E 组真实修复并有 121/0 复跑证据；修复前日志作为历史事实保留，不作为最终状态）。此调整不改变五个最终结论：ENGINEERING_GATE=PASS、PHASE33_FINAL_RESULT=PASS_WITH_GAPS（保留 InMemory 默认、浏览器 E2E、Webhook 审计 PG 持久化等其他缺口）、三个 NOT_READY 均维持。§9.2 derivation 中"Web 2 断言失败"表述以本附注为准（已闭合）。
