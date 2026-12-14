# F组 02 — 测试执行日志报告（基线轮 / Baseline Round）

- DOC_ID: `F_QA_AUDIT/02_TEST_EXECUTION_LOG`
- VERSION: `v1.5-FINAL`（v1.5: D14 全量镜像独立终验完成，结论 PASS_WITH_GAPS；详见 05/06/08 与 evidence/42）
- GENERATED_AT: `2026-12-14T00:30Z`
- OWNER: `qa-lead`（Independent QA Lead）
- SCOPE: D1–D14 独立执行/复核完成。D14 捕获点备份完整性 PASS，当前态存在 3 份安全组文档捕获后漂移 gap；最终结论见 08_INDEPENDENT_FINAL_AUDIT.md v1.3。
- 环境声明：所有执行在隔离环境（本地 workspace + 隔离 PG16 容器 gcos-mvp05-s2-pg16-test / gcos-phase33-migverify-pg16），**非生产**。未连接真实 Provider、真实资金、生产 DB。

---

## 1. 执行总览

| 门禁 | 命令/方式 | 结果 | EXIT_CODE | 原始日志 |
|---|---|---|---|---|
| D1 typecheck | `pnpm typecheck` | PASS | 0 | `evidence/baseline_20261213_typecheck.log` |
| D2 lint | `pnpm lint` | PASS（27 warnings, 0 errors） | 0 | `evidence/baseline_20261213_lint.log` |
| D3 unit | `pnpm test`（全 workspace） | PASS | 0 | `evidence/baseline_20261213_unittest.log` |
| D4 API 契约 | contracts 6 文件测试 | PASS | 0 | 含于 D3 日志 |
| D5 integration | RUN_DB_TESTS=1，8 文件 | PASS（7 passed/1 skipped） | 0 | `evidence/baseline_20261213_integration.log` |
| D5b unified-pg | UNIFIED_PG_RUNTIME=1，隔离库 | PASS（8/8，重试后） | 0 | `evidence/baseline_20261213_unified_pg_integration_RETRY.log` |
| D6/D7/D8 | phase33_isolated_verify.sh | PASS（42/0） | 0 | `evidence/baseline_20261213_pg16_rls_crosstenant.log` |
| D9 MFA runtime | GCOS_MFA_RUNTIME=1 | PASS（7/7） | 0 | `evidence/baseline_20261213_runtime_mfa_buyer.log`（MFA 段） |
| D10 buyer runtime | GCOS_RT_INTEGRATION=1 | **PASS**（4/4，DEF-001+003+004 夹具修复后） | 0 | `evidence/22_buyer_runtime_4of4_after_bridge.log`（历史失败链 11/17/18 保留；DEF-004 补建 20/21） |

失败历史（QA harness 问题，已保留原始日志、重试通过）：`evidence/04_harness_failures_history.md` (HF-01/HF-02)。

---

## 2. 各门禁详细结果

### D1 typecheck — PASS
- 全部 6 个 workspace 包 tsc --noEmit 通过：shared / contracts / scan-core / web / api / worker。
- 日志 SHA256: `01d55cbe2e2ed553acaa0511d7367491037060eb4bebd46c6c52ab4ae0131a56`。

### D2 lint — PASS
- 全包 eslint 通过，0 errors；27 warnings（集中在 web/src/lib/w3/session.ts、validate.ts 的 no-unused-vars）。
- 日志 SHA256: `c60a8186d972ce52f87fbf0f951d22ef618a472be6196b52a491b2dc2d96fda6`。
- 观察：warnings 非阻断，但属代码质量债，建议 D 组在 Phase36 UI 收敛时清理。

### D3 unit — PASS
- 实测汇总（本轮原始日志为准）：
  - packages/shared: 5 文件 / 53 passed
  - packages/contracts: 6 文件 / 76 passed
  - apps/web: 11 文件 / 121 passed
  - apps/worker: 6 文件 / 22 passed
  - apps/api: 168 passed 文件 | 17 skipped 文件（共 185）；1203 passed / 196 skipped
- 0 failed。
- 日志 SHA256: `5d07511191b4dd492d9574bfb0ce05f3186b7a57078e61436312b8c38b0a9795`。
- 计数差异：历史独立审计记载 web 269 / api 1024 passed + 171 skipped / 合计 1444；本轮 web 121 / api 1203。标记为 COUNT_METHOD_DISCREPANCY，待终审对账，不据此判缺陷（详见 `evidence/03_concurrent_edit_detection.md`）。
- 并发改动：执行窗口内 web 侧 7 文件被改、3 文件新增（含 `phase36-async-closure.test.ts`），本轮 PASS 对应前快照状态。

### D4 API 契约 — PASS
- contracts 6 文件：open3-contract-sync(11) / payment-state-machine(25) / webhook(6) / payment(5) / amount(11) / openapi.m1a2(18) = 76 passed。
- API 侧 phase20-http-contracts.test.ts、settle.contract.static 等随 D3 通过。

### D5 integration（real PG16, RLS FORCE）— PASS
- 8 文件：7 passed / 1 skipped（`unified-postgres.integration.test.ts` 用独立 gate，见 D5b）；69 passed / 10 skipped。
- 关键验证（原始日志逐条 ✓）：
  - WebsiteService W1-A：跨租户不可见、单一 primary、published 不可变、publish/rollback 原子性与并发串行化。
  - AuthService：注册+租户+OWNER 原子创建、logout 撤销会话。
  - PLATFORM_OWNER：20 轮并发 bootstrap 唯一胜出、revoke 后旧 owner 失效。
  - cart.postgres.integration：10/12 passed（2 skipped 含已知的 CART-T8 NOT APPLICABLE）。
- 日志 SHA256: `757dfa95d92896bd6a2d4aa63000d9c6df8140d733a876dd22eeddb1199ac8eb`。

### D5b unified-postgres integration — PASS（重试后）
- 首次执行因 QA harness env 未透传失败（HF-01，原日志保留）；重试 8/8 passed。
- 日志 SHA256（重试）: `e996e519ade115a37c05f7bbd9c96c63a8944c72371bc7435d9189b603c8d947`。

### D6/D7/D8 PG16 迁移 + RLS + 跨租户负向 — PASS
- 隔离 scratch DB `gcos_full_mig_verify_009`（容器 gcos-phase33-migverify-pg16），非常规生产库、不触碰权威 ledger。
- 汇总：PASS=42 FAIL=0，MIGRATIONS_APPLIED=56 MIG_FAIL=0，scratch DB 已 drop（zero residue）。
- 覆盖：全迁移有序应用、RLS FORCE、gcos_app 无 BYPASSRLS、fee_snapshot dual-GUC fail-closed（单 GUC 0 行，双 GUC 可见/可写）、跨租户 A/B 互相 0 行、0052 Down/Re-Up 幂等、0053 订阅/计量 8 态/13 事件 CHECK、event_key 重放拒绝、跨租户订阅隔离、Down/Re-Up 恢复。
- 日志 SHA256: `f0aba4fdf222e90d7a7d74b77aebc4e0c5cf115f5d1f2029b855126dc0d51935`。

### D9 MFA real-factor runtime — PASS
- GCOS_MFA_RUNTIME=1，目标 gcos_phase7_mfa_pg16_rt_001（隔离库）：7/7 passed。
- 日志 SHA256（含 MFA+Buyer 段）: `d2f02f59ebe7faa501f9d9ec9f2adb19ec46f8922fd2d440e9ab8c9791fc0e6c`。

### D10 buyer-checkout runtime — BLOCKED（夹具漂移）
- 见 07 缺陷登记册 DEF-001。原日志：`baseline_20261213_buyer_runtime_ALLOWLISTED_DB.log`（EXIT_CODE=1）。
- 定性：QA 夹具维护缺陷（冻结库 gcos_buyer_rt_006 缺 0030 schema），非支付功能缺陷；已通知 backend-lead。

---

## 3. Skip 与缺口判定（已逐项执行）

- 15 个历史含 skipped 的测试文件：逐项 grep 判定为 **依赖未开闸**（`RUN_DB_TESTS`/`RUN_S3_TESTS`/`RUN_SCAN_TESTS`/`GCOS_RT_INTEGRATION`/`GCOS_MFA_RUNTIME`/`UNIFIED_PG_RUNTIME` 环境变量），非断言被移除。证据：`evidence/01_skip_classification.txt`（SHA256 `b8e43e7f0cd2a37...f35f0ce`）。
- 唯一例外：`cart.postgres.integration.test.ts:349` 的 `it.skip('CART-T8 NOT APPLICABLE...')` 是显式标注的“不适用”，非断言移除。
- D5 开启 RUN_DB_TESTS 后，多数 skip 转为 PASS（website/auth/product/store/owner bootstrap），证明 skip 来自依赖门控。
- 14 项“无测试证据”需求：逐项源码判定见 `evidence/02_no_evidence_requirements_classification.md`；结论为 10 项实现缺口 + 3 项实现不完整/测试缺口 + 1 项（ADM-004）历史矩阵漏登记（实际有 capability-declaration.test.ts）。

---

## 3b. 夹具修复后重跑与独立复跑（v1.1 追加）

- **D10 buyer runtime（DEF-001 修复后）**：在唯一白名单库 `gcos_buyer_rt_006` 按 0030 补建 `product_category_policy` 后重跑。4 skipped 全部转真实执行：**2 passed / 2 failed**（`evidence/11_buyer_runtime_postfix_correctdb.log`，SHA256 `f874801816bfdb5ad97cbe85be75b1e1c4a344f53777cc53a7d89726a821d3a8`）。失败的 2 项为 checkout 创建路径真实返回 400（见 07 缺陷登记册 DEF-003），另 2 项负向路径 409 通过。**D10 最终状态由 BLOCKED 改为 FAIL（DEF-003）**。夹具修复前后证据 06/07；QA 误用默认库日志 08 保留。
- **D5b unified 8 项独立复跑（55433）**：PASS 8/8，EXIT_CODE=0（`evidence/09_unified_pg_8tests_independent_55433.log`，SHA256 `fbf85208178f4442b1e644fa0d46ba3d947a939a45dccf31105d7fd5112f52d9`），gcos_app NOBYPASSRLS + 2 tenants + 跨租户读拒绝确认。独立执行，非 backend-lead 自测。

## 3c. DEF-003 补表与 DEF-004 根因诊断（v1.2 追加）

- **DEF-003 重新定性 + quote_line 夹具补建**：team-lead 授权 DIAGNOSTIC_ONLY 只读诊断（`evidence/13_def003_diagnostic_body.log`，400 body `INTERNAL_ERROR`；stderr `42P01 relation "quote_line" does not exist`），DEF-003 由「真实产品缺陷」改判为「冻结库缺 0018 quote_line 表」。获授权后在白名单库 `gcos_buyer_rt_006` 用 0018 原文补建 quote_line：修复前 `evidence/15_def003_prefix_quote_line.log`（42 表，quote_line=f），补建 `evidence/16_def003_fixture_repair_quote_line.log`（APPLY_EXIT_CODE=0，verify quote_line=true，grants INSERT,SELECT）。未改迁移/测试/断言/allowlist/生产代码。
- **D10 独立重跑仍 FAIL**：同命令跑原始测试 `evidence/17_buyer_runtime_4of4_independent.log`（SHA256 `a7c34344dfcce6247cb357361d9ad9a5165d0d922fc3e6f50fe2ce833bc826c0`）仍 **2 passed / 2 failed**，EXIT_CODE=1。补表后 DIAGNOSTIC_ONLY 重跑 `evidence/18_def003_postrepair_diagnostic.log`（SHA256 `7df9f8ccaa72999cbe6f34870826e838378441558f658c43170cab5432239434`）确认 400 仍 `INTERNAL_ERROR`，但 stderr 不再出现 quote_line 42P01（该缺口已消除）。
- **DEF-004 新根因（已修复夹具，CLOSED-FIXED）**：PG 服务器日志 `docker logs gcos-mvp05-s2-pg16-test` 在 15:46:07 与 15:48:52 两次重跑均命中 `ERROR: relation "order_fulfillment_bridge" does not exist`（service `buyer-checkout.service.ts:433-447` 与测试断言 `test.ts:359` 依赖）。修复前证据 `evidence/19_def004_prefix_order_fulfillment_bridge.log`（SHA256 `8b91130f617b9c904bdbad6d246d6dac11b8bf1a557315a2ac4cdf222fe6b4ab`）。team-lead 裁决 A + db-lead 完整依赖清单后，先做全量只读 preflight `evidence/20_def004_full_preflight.log`（SHA256 `92c58226662dd92c0d43426a2761cea5a17d7e76a6627f738d784f73df8dc4b3`）：确认 checkout 路径 18 表中唯一缺 order_fulfillment_bridge；gcos_quote_order_finalize（owner=gcos_s1_owner、gcos_app EXECUTE=true）、0020 四个 DEFINER 函数、0019 checkout_attempt、pgcrypto 1.3、customer_order 三列唯一索引、gcos_app/gcos_test_app/gcos_s1_owner 角色全部齐备。
- **DEF-004 夹具补建**：仅在白名单库 `gcos_buyer_rt_006` 按 `infrastructure/db/0021_order_fulfillment_bridge.sql` + `0022_bridge_quote_optional.sql` 原文补建（`evidence/21_def004_fixture_repair_bridge.log`，SHA256 `261b5e4165e53e8a2557374c0223e5f2ddf036e58020cdbd7a41dee019eceb87`）：0021/0022 均 EXIT_CODE=0；verify bridge_present=true、quote_id_nullable=YES、FORCE RLS=true、policy=order_fulfillment_bridge_isolation、gcos_app 有 INSERT/SELECT。未改迁移文件/测试/断言/allowlist/生产代码/角色定义。
- **D10 最终独立重跑 PASS 4/4**：同命令跑原始测试 `evidence/22_buyer_runtime_4of4_after_bridge.log`（SHA256 `f2667dbaed3720407af21b1f14546afe2ea1b9e21588e483c4cf947079dcc4a1`）：1 passed 文件 / 4 passed tests，EXIT_CODE=0；修复后 PG 日志无新 42P01。**D10 状态由 FAIL 改为 PASS（DEF-001/003/004 三处夹具漂移全部修复）**。此结论基于原始测试真实执行，非 DIAGNOSTIC_ONLY 脚本、非 mock。
- **诊断证据索引（均 DIAGNOSTIC_ONLY，不作 PASS 证据）**：`evidence/13_def003_diagnostic_body.log`、`evidence/14_def003_rootcause_quote_line.md`、`apps/api/src/buyer/__tests__/DIAGNOSTIC_ONLY_def003_body.test.ts`、`evidence/scratch/DIAGNOSTIC_ONLY_buyer-checkout.test.ts`、`evidence/scratch/DIAGNOSTIC_ONLY_vitest.config.ts`。PASS 证据为 `evidence/22_buyer_runtime_4of4_after_bridge.log`。

## 4. D11–D14 独立审计（v1.4 追加，详见 05/06/08）

- **最终源码快照回归**：web/api lint exit=0（DEF-002 27 warnings 清零）、typecheck exit=0（`evidence/30_final_gates_regression.log`，SHA256 `aeb02d82…6715a63`）；全量 unit PASS（`evidence/31_final_unit_regression.log`，SHA256 `593d368d…c588d5a4`：api 171 passed/18 skipped、web 12/12、contracts 6/6、shared 5/5、worker 6/6，exit=0）。
- **D11 W3 浏览器 E2E：PASS 13/13**。w3-lead 重建保留隔离库 + 恢复服务后，QA 独立完整复跑 13/13（真实 API + Edge，非 mock、非自测冒认），pageErrors=0、consoleErrors=0、11 截图哈希一致。证据 `evidence/32_w3_e2e_13of13_independent.log`（`ac830e74…f88e75f5`）+ `w3_e2e_independent/report.json`（`64802c3f…10e086c`）。历史部分运行 `evidence/27`（10 PASS/3 环境 FAIL）保留，根因为隔离库回收（环境时序，非产品断言失败），已闭合。详见 05。
- **D12 响应式/UI-UX**：PASS。W3 编辑器响应式截图 QA 目视核验 + D 组 6 张截图 `sha256sum -c` 6/6 OK。详见 05 §2。
- **D13 性能/可靠性**：PASS（加密基准 `28_crypto_bench_independent.log`、DB 索引路径 `29_db_explain_independent.log`、db-verify 61/0 `23_db_verify_independent.log`）。无大数据量 soak，如实标注。详见 06。
- **D14 备份恢复终验**：PASS_WITH_GAPS。基于全量镜像，QA 自有脚本独立复跑 KEY_HASH 44/44、RESTORE_SAMPLE 35/35、TSV byte-identical（58866 行、0 重复/0 空路径/0 无效哈希/0 反引号）、metadata DELTA=0、19 项差异合法定性、5+3 关键文件 8/8、29/29 分层抽样（首次 28/29 命中后捕获漂移，FAIL 日志保留）、失败历史与 27 项非权威差异全部有路径支撑。全量 58866 路径当前态扫描发现 3 份安全组文档在 05:25 捕获点后编辑且未镜像 CURRENT，记为当前态时效 gap，非捕获点损坏、非产品缺陷。详见 08 §4 与 `evidence/33`–`42`。
- **Phase36 工程门禁判定（QA 侧）**：PASS_WITH_GAPS（D1–D13 全 PASS；D14 捕获点完整性 PASS，仅余 3 份捕获后文档镜像时效 gap，由 team-lead #14 裁决），详见 08 §6。

## 5. 原始日志 SHA-256 清单

见 08 独立最终审计报告 §证据索引，及 `evidence/` 目录逐文件 sha256sum。

---

*本报告所有结论可追溯到 evidence/ 原始日志 SHA-256。D11 已完整独立验证 13/13 PASS；D14 已完成独立终验并如实标注 PASS_WITH_GAPS 与捕获后文档漂移，未把 gap 写为无条件 PASS。*
