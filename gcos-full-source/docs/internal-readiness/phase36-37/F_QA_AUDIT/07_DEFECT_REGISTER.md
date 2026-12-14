# F组 07 — 缺陷登记册（基线轮）

- DOC_ID: `F_QA_AUDIT/07_DEFECT_REGISTER`
- VERSION: `v1.3-BASELINE`（v1.3: DEF-004 补 0021/0022 后 CLOSED-FIXED；D10 独立重跑 4/4 PASS）
- GENERATED_AT: `2026-12-13T15:58Z`
- OWNER: `qa-lead`
- 说明：本登记册只登记独立测试发现的问题，不修改生产源码。所有条目的原始日志保留在 evidence/。

---

## DEF-001 — buyer-checkout runtime 夹具 schema 漂移（CLOSED-FIXED）

- 严重度：中（阻断 1 个 runtime 套件；非支付功能缺陷）
- 状态：**CLOSED-FIXED**（team-lead 授权 QA 仅修隔离夹具，不改生产源码）。修复：在白名单隔离库 `gcos_buyer_rt_006` 内按 0030 既有迁移补建 `product_category_policy` 表 + grants（gcos_app INSERT/SELECT/UPDATE）；未改迁移文件/测试断言/allowlist/生产代码。修复前后表清单与 DDL 日志：`evidence/06_buyer_fixture_prefix_state.log`（41→42 表）、`evidence/07_buyer_fixture_repair_apply.log`（含首次 docker exec 未加 -i 失败历史，保留）。修复后 4 skipped 全部转真实执行 → 暴露 DEF-003。
- 组件：`apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts` + 冻结库 `gcos_buyer_rt_006`
- 现象：测试在唯一 allowlisted 库 `gcos_buyer_rt_006`（30 表，s2_test+0016）启动时，`CategoryPolicyAdminService.ensureDefaults`（`apps/api/src/platform/category-policy.service.ts:54`，onModuleInit）向 0030 迁移才引入的 `public.product_category_policy` 写默认值，报表不存在 → Nest 引导失败，4 tests 全 skipped。
- 根因：冻结测试库 schema 落后于现行代码；库名由 `apps/api/src/db/test-db.config.ts` ALLOWED_TEST_DB_NAMES 锁定，QA 无法改用含该表的库（已验证触发 fail-closed TEST_DB_NAME_NOT_ALLOWED）。
- 原始证据：
  - `evidence/baseline_20261213_runtime_mfa_buyer.log`（Buyer 段，BUYER_EXIT_CODE=1）
  - `evidence/baseline_20261213_buyer_runtime_RETRY.log`（改用非白名单库 → fail-closed，EXIT_CODE=1）
  - `evidence/baseline_20261213_buyer_runtime_ALLOWLISTED_DB.log`（白名单库确认 schema 漂移，EXIT_CODE=1）
  - `evidence/04_harness_failures_history.md` HF-02
- 建议修复：更新 `gcos_buyer_rt_006` 夹具至含 0030 schema；或调整该测试的 allowlist/目标；或使 onModuleInit 对缺失表容错。
- 复测条件：B组修复夹具/代码后，QA 用 GCOS_RT_INTEGRATION=1 复跑，期望 4/4 PASS。

## DEF-002 — lint warnings 技术债（观察项）

- 严重度：低（非阻断）
- 状态：OPEN（观察，已通知建议 D 组关注）
- 现象：D2 lint 0 errors / 27 warnings，集中在 `apps/web/src/lib/w3/session.ts`、`validate.ts` 的 `@typescript-eslint/no-unused-vars`。
- 证据：`evidence/baseline_20261213_lint.log`（SHA256 `c60a8186d...d96fda6`）。
- 建议：Phase36 UI 收敛时清理未使用变量；非工程门禁阻断项。

## DEF-003 — buyer checkout 创建端点 400（重新定性：夹具 schema 漂移 quote_line；补表后缺口消除）

- 严重度：中→（原判高，诊断后降为中：夹具缺表非产品缺陷）
- 状态：**根因已定位并修复夹具 quote_line**；但该修复后仍 400，暴露 DEF-004（见下）。DEF-003 本身（quote_line 缺表）已闭环，但 D10 未 PASS。
- 组件：`apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts` / 冻结库 `gcos_buyer_rt_006`。
- 前置：DEF-001 夹具修复后（补 0030 product_category_policy），4 skipped 全部转真实执行。
- 现象（原始日志 `evidence/11_buyer_runtime_postfix_correctdb.log`，SHA256 `f874801816bfdb5ad97cbe85be75b1e1c4a344f53777cc53a7d89726a821d3a8`）：
  - `creates one anchored order and replays it without reissuing credentials`：`expect(first.status).toBe(200)` 实得 **400**（test.ts:323）。
  - `serializes concurrent distinct keys for the same Quote into one order`：`expect(results.every(r=>r.status===200)).toBe(true)` 实得 **false**（test.ts:408）。
  - 另 2 项负向路径通过：`CART_VERSION_CONFLICT`=409、`PENDING_RECOVERY_REQUIRED`=409。
  - 合计 2 passed / 2 failed（4 tests 全部真实执行，无 skip）。
- 定性修正：原判「真实产品缺陷」，经 team-lead 授权 DIAGNOSTIC_ONLY 只读诊断（`evidence/13_def003_diagnostic_body.log`，400 body=`{"error":{"code":"INTERNAL_ERROR","message":"Buyer checkout failed"}}`；stderr=`DatabaseError 42P01 relation "quote_line" does not exist`）确认为**冻结库缺 0018 quote_line 表**，非 BuyerCheckoutService 产品缺陷。已通知 backend-lead 与 team-lead 修正定性。
- 修复：team-lead 授权后，仅在白名单库 `gcos_buyer_rt_006` 用 0018 原文补建 quote_line（表/constraints/index/RLS FORCE/policy/immutable trigger/grants INSERT,SELECT）。修复前 `evidence/15_def003_prefix_quote_line.log`（42 表，quote_line=f），补建 `evidence/16_def003_fixture_repair_quote_line.log`（APPLY_EXIT_CODE=0，verify quote_line=true）。未改迁移文件/测试/断言/allowlist/生产代码。
- 复测：同命令独立重跑 `evidence/17_buyer_runtime_4of4_independent.log` 仍 2 failed/2 passed（EXIT_CODE=1）；补表后诊断 `evidence/18_def003_postrepair_diagnostic.log` 确认 stderr 不再出现 quote_line 42P01（quote_line 缺口已消除），但 400 仍在 → 转 DEF-004。
- 诊断证据索引：`evidence/13_def003_diagnostic_body.log`、`evidence/14_def003_rootcause_quote_line.md`、`apps/api/src/buyer/__tests__/DIAGNOSTIC_ONLY_def003_body.test.ts`、`evidence/scratch/DIAGNOSTIC_ONLY_buyer-checkout.test.ts`（均标 DIAGNOSTIC_ONLY，不作 PASS 证据）。

## DEF-004 — buyer checkout 仍 400：冻结库缺 0021 order_fulfillment_bridge（CLOSED-FIXED）

- 严重度：中（同 DEF-001/003 根因模式：冻结库 schema 漂移；非产品缺陷）
- 状态：**CLOSED-FIXED**。team-lead 裁决 A + db-lead 完整依赖清单后，仅在白名单库 `gcos_buyer_rt_006` 按 0021+0022 原文补建；D10 独立重跑 4/4 PASS。
- 组件：冻结库 `gcos_buyer_rt_006`（原缺 0021 迁移表 order_fulfillment_bridge）。
- 根因：PG 服务器日志 `docker logs gcos-mvp05-s2-pg16-test` 在 15:46:07 与 15:48:52 两次重跑均命中 `ERROR: relation "order_fulfillment_bridge" does not exist at character 13`；service 写入路径（`buyer-checkout.service.ts:433-447`）与测试断言（`test.ts:359 order_fulfillment_bridge WHERE order_id`）均依赖该表。backend-lead 只读复核确认同一风险；补 quote_line 后该表成为唯一剩余缺表。
- 证据链：修复前 `evidence/19_def004_prefix_order_fulfillment_bridge.log`；全量只读 preflight `evidence/20_def004_full_preflight.log`（确认唯一缺表 order_fulfillment_bridge；gcos_quote_order_finalize owner=gcos_s1_owner + gcos_app EXECUTE=true、0020 四 DEFINDER 函数、0019 checkout_attempt、pgcrypto 1.3、customer_order 三列唯一索引、各角色齐备）；补建 `evidence/21_def004_fixture_repair_bridge.log`（0021/0022 EXIT_CODE=0，verify bridge_present=true、quote_id_nullable=YES、FORCE RLS=true、gcos_app INSERT/SELECT）。
- 修复：仅在该白名单库按 `0021_order_fulfillment_bridge.sql` + `0022_bridge_quote_optional.sql` 原文补建表/indexes/FK/RLS FORCE/policy/grants。未改迁移文件/测试/断言/allowlist/生产代码/角色定义。
- 复测：**PASS 4/4**（`evidence/22_buyer_runtime_4of4_after_bridge.log`，SHA256 `f2667dbaed3720407af21b1f14546afe2ea1b9e21588e483c4cf947079dcc4a1`，EXIT_CODE=0）；修复后 PG 日志无新 42P01。至此 DEF-001/003/004 三处冻结库 schema 漂移全部修复，D10 转 PASS。

## HF-03 — QA harness 误用默认库（非产品缺陷，已保留）

- `evidence/08_buyer_runtime_postfix.log`：修复夹具后首次重跑误用 env 文件默认库 `gcos_mvp05_s2_test`（非目标 gcos_buyer_rt_006），仍报 product_category_policy 缺失。属 QA 目标库选择失误，保留日志，定性 QA_HARNESS_TARGET_ERROR；正确重跑见 DEF-003 证据 11。

## HF-01 / HF-02 — QA harness 失败（非产品缺陷，已修复/已定性）

- 见 `evidence/04_harness_failures_history.md`。HF-01（env 未透传）重试通过；HF-02 见 DEF-001。
- 保留决定：失败日志与重试日志并存，不删除、不隐藏。

## 需求覆盖缺口（非本轮新缺陷，但需跟踪）

- 14 项历史“无测试证据”需求：10 项实现缺口（含 GEO-002 规划性 DEFERRED_EXTERNAL）、3 项实现不完整/测试缺口、1 项（ADM-004）历史矩阵漏登记。判定见 `evidence/02_no_evidence_requirements_classification.md`。这些多为 PRD 范围与实现的差距，需开发组在 Phase36/37 明确“实现 or 授权阻塞 or 范围外”，QA 不单方面判为回归缺陷。
- 计数差异 COUNT_METHOD_DISCREPANCY：本轮 web 121/api 1203 vs 历史 web 269/api 1024；待终审对账（见 `evidence/03_concurrent_edit_detection.md`）。

---

## 独立复跑补充记录（非新增缺陷）

- D5b unified 8 项在 55433 隔离实例独立复跑：PASS 8/8（evidence/09_unified_pg_8tests_independent_55433.log，fbf85208...），gcos_app NOBYPASSRLS、2 tenants、跨租户读拒绝均确认。未采用 backend-lead 自测作为独立证据。
- ops_outbox_entry documented exception：边界全部满足（BOUNDARIES_SATISFIED），不构成缺陷（evidence/10_ops_outbox_exception_audit.md，20892e11...）。

## 当前缺陷统计

| 严重度 | 数量 | 状态 |
|---|---:|---|
| 高 | 0 | —（DEF-003 原判高，诊断后降为夹具问题） |
| 中 | 2（DEF-003 quote_line / DEF-004 order_fulfillment_bridge） | 均 CLOSED-FIXED（冻结库 schema 漂移，仅修隔离夹具）；D10 已 PASS 4/4 |
| 低/观察 | 1（DEF-002） | OPEN（lint warnings 已转 W3 组修复，QA 复核中） |
| QA harness（非产品） | 3（HF-01/HF-02/HF-03） | 已定性，日志保留 |

**D10 结论**：buyer-checkout runtime 4/4 PASS（`evidence/22_buyer_runtime_4of4_after_bridge.log`，EXIT_CODE=0），历史失败证据 11/13/17/18 全部保留不删除，缺陷均定性为隔离夹具 schema 漂移（非产品缺陷）。

*终审时（各组实现落地后）将追加 D11–D14 发现并更新本文档版本。*
