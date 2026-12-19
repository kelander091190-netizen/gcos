# 14 项“无测试证据”需求 — 独立实现缺口/测试缺口判定（基线轮）

UTC: 2026-12-13T15:26Z
METHOD: 只读源码检索（Grep）核对是否存在生产实现与定向测试；判定口径：
- `IMPL_GAP` = 无生产实现（既无 controller/service 能力，也无迁移/schema），测试无法补。
- `IMPL_PARTIAL_TEST_GAP` = 有生产实现但无专门测试证据。
- `TEST_GAP_WITH_CANDIDATE` = 存在可复用测试文件但历史矩阵漏登记。
- `DEFERRED_EXTERNAL` = 依赖外部授权/Provider，按 AGENTS.md 属 DISABLED/OPEN_DECISION，不可视为缺陷。

| ID | 功能 | 判定 | 源码/证据依据 |
|---|---|---|---|
| AUTH-008 | 数据导出与账户关闭 | IMPL_PARTIAL_TEST_GAP | `identity/account-lifecycle.controller.ts` + facade/safety/test 存在；但 `identity-document-store.ts:475/506` 与 `identity.repository.ts:444/461` 的 `requestIdentityExport` 返回 `NOT_SUPPORTED_IN_SOURCE_IMPL`（仅身份资料，非全量导出）。属实现不完整 + 无端到端导出测试。 |
| STORE-003 | 自定义域名 | IMPL_GAP | 全仓 grep `customDomain`/`custom_domain`/DNS verification 无命中。 |
| CAT-006 | 委托套餐与加购项 | IMPL_GAP | product/order 源码无 `addon`/`add-on` 实现。 |
| CAT-007 | 商品库存与购买限制 | IMPL_GAP | product/order 源码无 `stock`/`inventory` 实现。 |
| CAT-008 | 折扣与优惠码 | IMPL_GAP | product/order 源码无 `discount`/`coupon`/`promo` 实现。 |
| FILE-006 | 容量与滥用保护 | IMPL_PARTIAL_TEST_GAP | 有通用 `common/rate-limit/*`（guard/rule/tokens/store，fail-closed secret）；但 file 模块无按租户容量/配额专用实现或测试。 |
| ADM-004 | Provider Capability 管理 | TEST_GAP_WITH_CANDIDATE | `providers/capability-declaration.ts` + `capability-declaration.test.ts` + `adapters/airwallex.capability-matrix.ts` 存在，测试断言 12 维全 DISABLED/fail-closed；历史矩阵登记“无”系漏记。平台后台管理 UI 能力仍需 D 组确认。 |
| GEO-001 | 国家／地区准入对象 | IMPL_GAP | platform/quote 源码无 `country`/`jurisdiction` 准入对象实现（grep 仅命中无关 platform-auth/category-policy）。 |
| GEO-002 | 亚洲优先扩张计划 | DEFERRED_EXTERNAL | 属规划性需求，非可执行功能；无实现为预期。 |
| GEO-003 | 商户准入与市场资格 | IMPL_GAP | 无 market-eligibility 实现；onboarding 仅有通用资料，无地区资格判定。 |
| GEO-004 | 价格展示与费用披露政策 | IMPL_PARTIAL_TEST_GAP | quote 有强制费用主价展示（BUY-005）相关实现；地区披露政策层无专门实现/测试。 |
| GEO-005 | 税费与税务职责 | IMPL_GAP | platform/quote 源码无 tax/VAT 计算或职责实现。 |
| OPS-005 | 灾备与服务连续性 | IMPL_GAP | 无 failover/DR 实现；备份制度见 AGENTS.md POLICY-004（流程层，非应用实现）。 |
| OPS-006 | 容量与成本管理 | IMPL_GAP | 无 cost/capacity 应用实现。 |

结论：14 项中 10 项为实现缺口（其中 GEO-002 为规划性 DEFERRED_EXTERNAL），3 项为实现不完整/测试缺口，1 项为历史矩阵漏登记（ADM-004 有候选测试）。
待开发组（尤其 A/db、B/backend、D/frontend）在 Phase36 落地后复核；若对应实现合入，须同步补测并更新 01 矩阵。
