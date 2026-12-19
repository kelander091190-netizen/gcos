# F组 08 — 独立最终审计报告（Phase36/37）

- DOC_ID: `F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT`
- VERSION: `v1.3`（v1.3: D14 基于全量镜像完成独立终验，结论 `PASS_WITH_GAPS`；移除待闭合项并披露捕获后 3 份安全组文档漂移）
- GENERATED_AT: `2026-12-14T00:30Z`
- OWNER: `qa-lead`（Independent QA Lead）
- 独立性声明：本报告全部结论追溯到 QA 自己执行的原始日志/独立复算哈希/自建隔离库断言；开发组自测报告仅作对照，不冒认为独立证据；未改生产源码/迁移文件/测试断言/allowlist，未删失败证据，未把未执行项写为 PASS。
- 环境声明：全部在隔离环境（本地 workspace + 隔离 PG16 容器 + Edge headless），**非生产**，未连真实 Provider/真实资金/生产 DB。

---

## 1. 执行总览（D1–D14）

| 门禁 | 结论 | 独立证据 | 备注 |
|---|---|---|---|
| D1 typecheck | PASS | `baseline_20261213_typecheck.log` + `30_final_gates_regression.log`（exit 0） | 最终快照复核通过 |
| D2 lint | PASS | `30_final_gates_regression.log`（web/api lint exit 0） | DEF-002 27 warnings 已清零（W3+D 组修复后） |
| D3 unit | PASS | `31_final_unit_regression.log`（api 171 passed/18 skipped；web 12/12；contracts 6/6；shared 5/5；worker 6/6，exit 0） | 最终快照全量复核 |
| D4 API 契约 | PASS | 含于 D3（contracts 6/6） | — |
| D5 integration | PASS | `baseline_20261213_integration.log` | — |
| D5b unified-pg 8 项 | PASS 8/8 | `09_unified_pg_8tests_independent_55433.log` | gcos_app NOBYPASSRLS + 跨租户读拒绝 |
| D6/D7/D8 PG16 迁移/RLS/跨租户 | PASS | `23_db_verify_independent.log`（61/0，57 迁移） | QA 自建 scratch DB 独立复跑 |
| D9 MFA runtime | PASS 7/7 | `baseline_20261213_runtime_mfa_buyer.log` | — |
| D10 buyer runtime | PASS 4/4 | `22_buyer_runtime_4of4_after_bridge.log` | 三处夹具漂移 DEF-001/003/004 修复后 |
| D11 W3 浏览器 E2E | **PASS 13/13** | `32_w3_e2e_13of13_independent.log` + `w3_e2e_independent/report.json` | QA 独立复跑 13/13、0 errors、11 截图哈希一致；历史隔离库回收缺口已闭合 |
| D12 响应式/UI-UX | PASS | `05_BROWSER_E2E_AUDIT.md` §2（截图哈希独立校验 + 目视） | — |
| D13 性能/可靠性 | PASS | `28_crypto_bench_independent.log`、`29_db_explain_independent.log`、`23_db_verify_independent.log` | 加密基准 + 索引路径 + 61/0；无大数据量 soak（如实标注） |
| D14 备份恢复终验 | **PASS_WITH_GAPS** | `33`–`42` D14 独立日志；汇总 `42_D14_independent_final_summary.log` | 捕获点完整性 PASS；捕获后 3 份安全组文档 E≠CURRENT，属当前态镜像时效缺口，非产品缺陷 |

## 2. 缺陷闭环（DEF / HF）

| 编号 | 定性 | 状态 | 证据 |
|---|---|---|---|
| DEF-001 | 冻结库缺 0030 product_category_policy（夹具，非产品） | CLOSED-FIXED | `06/07` |
| DEF-002 | lint 27 warnings（技术债） | CLOSED（最终 lint 0/0） | `30_final_gates_regression.log` |
| DEF-003 | 冻结库缺 0018 quote_line（夹具，诊断后由「产品缺陷」改判） | CLOSED-FIXED | `13/14/15/16/18` |
| DEF-004 | 冻结库缺 0021 order_fulfillment_bridge（夹具） | CLOSED-FIXED | `19/20/21/22` |
| HF-01/02/03 | QA harness（env 未透传/库漂移/误用默认库） | 已定性，日志保留 | `04` |
| D14-CURRENCY-GAP | 捕获后 3 份 E_SECURITY_RELIABILITY 文档 E≠CURRENT（非备份捕获点损坏） | OPEN（交 team-lead #14 裁决） | `41_d14_postcapture_drift_independent.log` |

- 三处夹具修复均仅在白名单隔离库 `gcos_buyer_rt_006` 按既有迁移原文补建，未改迁移文件/测试/断言/allowlist/生产代码；原始失败证据 11/13/17/18 全部保留。
- 未发现任何产品源码缺陷（所有 400/缺表均为冻结测试库 schema 漂移）。
- D14-CURRENCY-GAP 不是产品源码/Migration/配置缺陷；是 05:25 捕获点之后文档继续编辑造成的当前态镜像时效差异，QA 未修改这些文件。

## 3. 终审专项复核（team-lead 点名项）
- **buyer runtime 4/4**：独立重跑 PASS（`22`），非 mock、非 DIAGNOSTIC_ONLY 脚本。
- **0054 审计多行/业务一次**：QA 自建 scratch DB 独立断言 PASS（`23` §8）——replay 产生 2 审计行、业务事件表 dedupe 至 1 行、无 UNIQUE、append-only guard/RLS、authoritative=FALSE、双 GUC fail-closed、Up/Down/ReUp 幂等。
- **Outbox exception**：`10_ops_outbox_exception_audit.md` 判定 `BOUNDARIES_SATISFIED`——无 tenant PII、DEFINDER+fencing+dedupe、无 UPDATE/DELETE grant，边界满足。
- **冻结三哈希**：QA 独立复算 3/3 匹配基线——session.guard.ts `ae4ce7cd…`、platform.guard.ts `1f2cf6c2…`、payment-state-machine.ts `b2eb4b06…`，无漂移。
- **失败历史**：ATTEMPT1 自锁与 pre-snapshot 未完成、ATTEMPT2 后台中断、ATTEMPT3 `EXITCODE=0` 均保留原始日志；ATTEMPT3 live 与归档日志逐字节一致（`40`）。

## 4. D14 独立终验（基于 2026-12-14 05:25:27+08:00 全量镜像）

**结论：`PASS_WITH_GAPS`。**

### 4.1 已独立复算通过
| 项 | 结果 | 证据 |
|---|---|---|
| KEY_HASH | 44/44 PASS，fail=0；逐项 E/CURRENT/TSV 三方一致 | `33_d14_keyhash_independent.log` |
| RESTORE_SAMPLE | 35/35 PASS，failCount=0；QA 自建临时目录，验证后清理，未写 `<BACKUP_ROOT>` | `34_d14_restore_independent.log` |
| SOURCE/CURRENT TSV | byte-identical，SHA256 `dff52bf4…5a956`；58866 数据行、58866 distinct paths、dup=0、empty=0、invalid_sha=0、invalid_bytes=0、literal_backticks=0 | `35_d14_tsv_independent.log`（首次列映射失败保留，retry PASS） |
| metadata / 五种口径 | physical=71970；excluded=13085 / 5044630120B；included=58885 / 1162517685B；metadata DELTA=0；TSV=58866 | `36_d14_diff19_counts_independent.log` |
| 关键文件现场哈希 | 5 个 team-lead 点名文件 + 冻结三文件 = 8/8 E=CURRENT MATCH | `37_d14_keyfiles_independent.log` |
| 分层抽样 | 29/29 PASS（首次 28/29 因命中后捕获漂移保留；retry 替换稳定路径 29/29） | `39_d14_authoritative_sample_independent.log`、`39_..._RETRY.log` |
| 失败历史 / 27 项非权威差异 | ATTEMPT1/2/3 证据完整；8 ADDED_IN_E + 19 REMOVED_IN_E + modified=0 全部有路径支撑；19 removed 与 QA diff19 candidate 19/19 一致 | `40_d14_history_27diff_independent.log` |
| 权威 58866 路径当前态扫描 | OK=58863、MISSING=0/0、DRIFT=3（全部为捕获后文档漂移） | `41_d14_postcapture_drift_independent.log` |

### 4.2 19 项差异定性
metadata 58,885 vs TSV 58,866 的 19 项全部是 `node_modules/.pnpm/` 可再生依赖（1 个 `@aws-sdk` `.d.ts` + 18 个 `next@15.5.29` `react-server-dom-*` 编译产物），捕获点后新落 CURRENT、未进入已冻结权威清单；不属于排除项、不影响 58866 权威路径 0 漂移、不影响 35/35 恢复、不属于 44 keyFiles。逐项完整路径与字节数见 `38_d14_diff19_table.md` 与 `36` 日志 `CANDIDATE` 行。**最终判断：合法统计口径时点差，非备份完整性缺陷。**

### 4.3 五种统计口径与排除数矛盾解释
1. CURRENT 物理文件总数 = 71,970（含排除目录与历史残留，不可直接与 metadata includedFiles 比）。
2. CURRENT 按 BACKUP_CONFIG 排除 = 13,085 文件 / 5,044,630,120 B。
3. 纳入备份口径 = 58,885 文件 / 1,162,517,685 B。
4. metadata = includedFiles 58,885 / includedBytes 1,162,517,685 / excludedFiles 20,173 / excludedBytes 7,610,979,003。
5. SOURCE/CURRENT TSV = 58,866 权威数据行。
排除数 20,173 vs 13,085 不矛盾：`UPDATE_CURRENT.ps1:230` 的 EXCLUSION_MANIFEST/metadata 排除统计来自 **E 源扫描**（`:233` 落 manifest，`:300-316` 落 metadata），而 `MEASURE_CURRENT_TRUTH.ps1` 只统计 **CURRENT 物理存在的排除文件**。robocopy 将 `.next*`/`__pycache__`/`.vite*`/`*.tmp` 等从 staging 排除，源侧从未复制进 CURRENT 的排除文件不会出现在物理计数里；CURRENT/隐藏 staging 中历史残留的排除文件仍被计入。规则级差额：`DIR_PREFIX:.next` 19,725→12,646（+7,079）、`DIR_EXACT:__pycache__` 436→430（+6）、`FILE_PATTERN:*.tmp` 3→0（+3），合计 +7,088 文件 / +2,566,348,883 B。**纳入口径 DELTA=0，捕获点权威路径内容漂移=0。**

### 4.4 捕获后漂移缺口（不隐藏）
QA 全量重扫 58,866 权威路径发现 3 份 E 源文档在 05:31+08（晚于 05:25 捕获与 05:30 权威比对）被改，CURRENT/TSV 仍为捕获点版本：
- `docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/06_BACKUP_RECOVERY_REPORT.md`：E `487d126b…` / CURRENT+TSV `e96c309a…`
- `docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/07_SECURITY_FIXES.md`：E `c96f5f4a…` / CURRENT+TSV `74dd046c…`
- `docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/08_EVIDENCE_INDEX.md`：E `2f302e90…` / CURRENT+TSV `051847fa…`

这 3 项是**当前态镜像时效缺口**，不是捕获点备份损坏、不是产品缺陷、不是 QA 写入造成（QA 只读核验，未修改这些文件）。QA 的 33–42 号证据与本报告 v1.3 也是捕获后产物，位于 58,866 权威清单之外，不计入捕获点漂移。是否纳入当前批次同步由 team-lead #14 裁决；QA 不定义新审批。

## 5. 需求覆盖与 skip 判定（基线，已逐项）
- 15 个含 skipped 测试文件：全部「依赖未开闸」（环境变量门控），非断言移除；唯一例外 `cart.postgres.integration.test.ts:349` 显式 NOT_APPLICABLE。证据 `01_skip_classification.txt`。
- 14 项历史「无测试证据」需求：10 项实现缺口 + 3 项实现不完整/测试缺口 + 1 项（ADM-004）历史矩阵漏登记（实有 capability-declaration.test.ts）。证据 `02_no_evidence_requirements_classification.md`。这些是 PRD 范围与实现差距，非本轮回归。

## 6. Phase36 工程门禁 / Phase37 产品验收（QA 侧独立结论）

**QA 侧 Phase36 工程证据结论：`PASS_WITH_GAPS`。**
- D1–D13 在最终源码快照上全部独立 PASS/复核通过；D14 捕获点备份恢复能力已由 QA 独立证明（44/44、35/35、TSV byte-identical、metadata DELTA=0、19 项合法差异、8/8 关键文件、29/29 抽样、失败历史与 27 项差异全部有证据支撑）。
- 唯一 gap 是 D14 当前态镜像时效：3 份安全组文档在捕获点后被编辑且未镜像到 CURRENT；QA 新产出的证据/报告同为捕获后产物。该 gap 不影响捕获点恢复能力，也不是产品源码缺陷。
- `ENGINEERING_GATE` 最终 PASS/FAIL 由 team-lead 在 #14 裁决；本结论不构成无条件「全绿」签发。

**Phase37 全量产品验收（QA 侧）：`NOT_READY`。**保留缺口照实列：
- 真实商业支付 Provider / 真实资金链路未接入，现有测试为隔离库 + InMemory/Mock/Sandbox，不冒认为真实能力。
- 生产 DB、生产租户开通、真实 Webhook/退款/订阅资金闭环未做；D13 未做大数据量 soak。
- 14 项历史「无测试证据」需求仍为 PRD 范围与实现差距（见 §5），非本轮回归引入。
- D14 当前态 3 份文档镜像时效 gap 需在最终交付包口径中由 team-lead 明确处理。

## 7. 证据索引（核心）
| 证据 | SHA256 | 用途 |
|---|---|---|
| `evidence/30_final_gates_regression.log` | aeb02d82…6715a63 | 最终快照 lint/typecheck 回归 |
| `evidence/31_final_unit_regression.log` | 593d368d…c588d5a4 | 最终快照全量单测回归 |
| `evidence/23_db_verify_independent.log` | 5d69a319…24660ed | 迁移/RLS 61/0 独立复跑 |
| `evidence/22_buyer_runtime_4of4_after_bridge.log` | f2667dba…cc4a1 | D10 4/4 PASS |
| `evidence/32_w3_e2e_13of13_independent.log` | ac830e74…f88e75f5 | D11 完整 13/13 QA 独立 PASS |
| `evidence/28_crypto_bench_independent.log` | 978288d5…be49425e9 | D13 加密基准 |
| `evidence/29_db_explain_independent.log` | 8ff02ab7…f346b7 | D13 DB 索引路径 |
| `evidence/33_d14_keyhash_independent.log` | 97865a12…9b102 | D14 44/44 KEY_HASH |
| `evidence/34_d14_restore_independent.log` | 25a5c71d…d359f5 | D14 35/35 RESTORE |
| `evidence/35_d14_tsv_independent.log` | 92bebd42…47843f0 | D14 TSV byte-identical / 合法性 |
| `evidence/36_d14_diff19_counts_independent.log` | 6d6895e0…84cc8 | D14 19 项差异 + 五种口径 |
| `evidence/37_d14_keyfiles_independent.log` | 023c85db…624a17 | D14 关键文件 8/8 |
| `evidence/38_d14_diff19_table.md` | 783bc546…98958e | D14 19 项逐项定性表 |
| `evidence/39_d14_authoritative_sample_independent.log` | 6caa9696…1606ce | D14 抽样 ATTEMPT1（FAIL 保留） |
| `evidence/39_d14_authoritative_sample_independent_RETRY.log` | b94c44c8…7ae329 | D14 抽样 RETRY 29/29 PASS |
| `evidence/40_d14_history_27diff_independent.log` | f2b6568a…be0ee58 | D14 失败历史 + 27 项差异 |
| `evidence/41_d14_postcapture_drift_independent.log` | 54e82e04…eb129f | D14 捕获后 3 文档漂移 |
| `evidence/42_D14_independent_final_summary.log` | 012f98cd…172e067b | D14 终验总汇总（本版新增） |
| `05_BROWSER_E2E_AUDIT.md` | v1.1 | D11/D12 审计（含 13/13 补齐） |
| `06_PERFORMANCE_AUDIT.md` | c942f398…f5d936 | D13 审计 |

*所有结论可追溯到 evidence/ 原始日志 SHA-256。D11 已完整独立验证 13/13 PASS；D14 捕获点完整性已 PASS_WITH_GAPS 终验，捕获后文档镜像时效缺口已如实登记，未写为无条件 PASS。*
