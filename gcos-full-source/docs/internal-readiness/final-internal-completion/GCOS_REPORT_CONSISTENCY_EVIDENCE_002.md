# GCOS 报告一致性证据 002 — 逐份比对与收口记录

> ⚠️ **推送后状态（POST-PUSH-003）**：本报告正文 HEAD/推送字段为实施结束快照（`bc1244df…`，未推送）的历史口径。REMEDIATION-002 成果其后已由用户授权推送，当前权威 HEAD=`a66bd830…`（本地=远端 delivery、clean；main=`aeeb3afd…` 未动）；详见 `GCOS_POST_PUSH_STATE_003.md`。

- 任务：`GCOS-FINAL-INTERNAL-GAP-CLOSURE-AND-AUDIT-REMEDIATION-002`（P0-A1~A5 文档收口）
- 生成日期：2026-12-18｜权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 输入不一致清单：`docs/handover/GCOS_CROSS_ACCOUNT_HANDOVER/05_PREVIOUS_AUDIT_FINDINGS.md` §6（上一轮 5 项）
- 边界：只改 `docs/internal-readiness/final-internal-completion/` 内文档与证据；不改源码、不碰 Git、不推送、不跑生产 DB、不把 SKIP/NOT_RUN/BLOCKED 计 PASS、不把 Mock/Sandbox/InMemory 写成真实能力、MFA 保持 shadow。
- 历史版本：本轮所改文件原件已复制到 `history/20261218_before_REMEDIATION_002/`（含 `evidence/ROLLING_VERIFY_FINAL.json`），不覆盖、不删除。
- **方法**：先逐份读取现状 → 逐项核对权威源码/I 盘/日志证据 → 逐份修改 → 本文件逐项登记旧值/新值/证据路径/结论。**只有 5 项全部逐份比对完成后，下方才给出 `REPORT_CONSISTENCY_STATUS`。**

---

## 1. 逐份比对表（上一轮 5 项不一致）

| # | 不一致项 | 旧值（上一轮 / history 旧版） | 新值（本轮收口） | 证据路径（权威） | 比对结论 |
|---|---|---|---|---|---|
| 1 | **HEAD 字段** | `GCOS_FINAL_RELEASE_READINESS_REPORT.md`：`GIT_BASELINE=86b97501…`、`GIT_FINAL_HEAD=340f253b…`（"最终台账提交见远端 HEAD"，未给确定值）；`STEP_UP_HTTP_TICKET_REPORT.md` 测试 HEAD `86b97501…` | 任务基线 HEAD = 最终交付 HEAD = **`bc1244df1530bd5678760e16444b4780bc5cd2fc`**（本轮无新提交）；区分"任务基线"与"最终交付"；测试区间 `86b97501…`–`340f253b…` 仅作历史说明，不冒充最终 HEAD 重跑；main=`aeeb3afd…` 不动 | 只读克隆 `C:/Users/Administrator/gcos_git_work/gcos_remediation_clone` `git rev-parse HEAD` = `bc1244df…`；冻结三哈希在该 HEAD 复算 MATCH（`session.guard.ts`=`ae4ce7cd…`、`platform.guard.ts`=`1f2cf6c2…`、`payment-state-machine.ts`=`b2eb4b06…`）；`08_TEST_BACKUP_AND_EVIDENCE_INDEX.md` §1 区间说明 | 已修正。不虚构新 HEAD；历史 HEAD 口径保留 |
| 2 | **W3 模板复制** | `GCOS_FINAL_W3_ACCEPTANCE_REPORT.md` §1.1："无 duplicate/copy/clone 路由，grep 0 命中"，判 `PARTIAL`；§2 表 #6/#7 = PARTIAL；计数 DONE 8 / PARTIAL 2；测试口径 322 | §1.1/§1.2 改判 **DONE**（`duplicateTemplate` 端点+前端+测试齐备）；§2 表 #6/#7=DONE；计数 DONE 10 / PARTIAL 0；Web vitest 统一 **323 passed**（历史 322 保留说明） | `apps/api/src/website/website.controller.ts:383 duplicateTemplate`、`template.service.ts:254 duplicateTemplate`、`website.dto.ts:281`、`apps/web/src/app/dashboard/website/templates/page.tsx:143-165`、`template.service.test.ts`、`template-compat-matrix.test.ts`、`phase30-template-center.test.ts`；`evidence/W2_TEMPLATE_DUPLICATE_IMPLEMENTATION.md`（实跑表+SHA）；`evidence/web_full_suite.log` 323 / `evidence/vitest_web.log` 322 | 已修正。过期结论改写为 DONE，不删除旧判定（存 history） |
| 3 | **账户 L8 / 决策冲突 B** | `GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md` L8 = `DEFECT`（"verifyClosure 无条件通过、无订单/争议检查"）；§6 决策冲突 B 记"当前无条件通过"；§5 gap#1 列待实施 | L8 改 **DONE（原 DEFECT 已修复）**：`assertClosurePrerequisites` 同事务 GUC 查订单/争议/退款，HTTP **403 `ACCOUNT_CLOSURE_OPEN_ORDERS`**；决策冲突 B 改写为"技术实现已修复、范围决策仍 OPEN"；旧 DEFECT 文本保留历史 | `apps/api/src/identity/postgres-account-lifecycle.store.ts:287 assertClosurePrerequisites`、`:315 ACCOUNT_CLOSURE_OPEN_ORDERS`；`evidence/ACCOUNT_CLOSURE_PREREQ_HTTP.md`（HTTP 403 原文、identity vitest 12 files/71、build 0） | 已修正。不把 DEFECT 写成"本来就没有"；范围决策仍 OPEN，不冒充闭合 |
| 4 | **备份数字** | `evidence/ROLLING_VERIFY_FINAL.json`：68,271 文件 / 2,688,416,624 B / `6be7f0ff…b711841`；`GCOS_FINAL_RELEASE_READINESS_REPORT.md`：67,443 文件 / 2,686,805,982 B（"verify 9/9"） | 统一权威值 **68,334 文件，keyHash 44/44、restore 35/35；精确字节数与 manifestHash 以 `I:/GCOS/BACKUP_METADATA.json` 与 `I:/GCOS/SOURCE_HASH_MANIFEST.tsv` 为准**（报告纳入备份会改变精确值，采用引用式防自指漂移）；旧 68,271/2,688,416,624/6be7f0ff 与 67,443/2,686,805,982 均保留为历史快照 | `I:/GCOS/BACKUP_METADATA.json`（最新 includedFiles=68334）、`I:/GCOS/ROLLING_SYNC_LOG.ndjson`（最新 INCREMENTAL_SYNC_PASS）、`CURRENT_HASH_MANIFEST.tsv` 与 `SOURCE_HASH_MANIFEST.tsv` SHA256 一致（以实测为准）、`KEY_HASH_VERIFICATION.tsv` 44/44、`RESTORE_VERIFICATION.json` 35/35 PASS | 已修正。三组数字逐份核对，旧快照不删 |
| 5 | **REPORT_CONSISTENCY_STATUS** | `GCOS_FINAL_RELEASE_READINESS_REPORT.md` / `GCOS_FINAL_INTERNAL_COMPLETION_REPORT.md`：均写 `PASS`，但上述 1–4 项口径漂移客观存在，无逐份比对证据 | 改为 **`PASS_WITH_GAPS`**：本文件完成逐份比对后给出；5 项均已修正，但 DEC-04/05（body 绑定、审计 sink、并发原子性、多实例持久化）、外部 Provider、20 项浏览器全集等 OPEN/NOT_RUN 项按边界不计 PASS | 本文件 §1 逐份比对表（旧值/新值/证据/结论四列齐全）；`GCOS_FINAL_RELEASE_READINESS_REPORT.md` 八项状态；`GCOS_FINAL_ARCHITECTURE_DECISIONS.md` DEC-04/05；`STEP_UP_HTTP_TICKET_REPORT.md` §6.1 | 已修正。不沿用 PASS 字样，改为有据的 PASS_WITH_GAPS |

## 2. 逐份核对的额外一致性处理（非 5 项但同批修正）

- `STEP_UP_HTTP_TICKET_REPORT.md`：补记 HTTP Ticket 证据区间 `86b97501…`–`340f253b…` 与最终 HEAD `bc1244df…` 的版本覆盖关系（Step-up 源码未改，结论仍适用，但未声称最终 HEAD 重跑）；明确 **DEC-04/05 仍 OPEN**（body 绑定、审计 sink、单次消费并发原子性、多实例持久化四项）；如实记录 `merchant_review_decision` 操作元数据已存在（`high-risk-operation.registry.ts:278`、`mfa-policy.ts:40`、`platform-operations.controller.ts:105`）与专项测试的非全 PASS 状态。
- `GCOS_FINAL_INTERNAL_COMPLETION_REPORT.md`：HEAD 口径与 `REPORT_CONSISTENCY_STATUS` 同步为任务基线/最终交付 `bc1244df…` 与 `PASS_WITH_GAPS`（与发布准备报告一致，避免新的跨报告漂移）；其历史原文存 history。

## 2.1 冻结哈希复算（权威对照，未修改对应文件）

| 文件 | 冻结哈希（任务书） | 克隆复算 | 结果 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd…d7de` | `ae4ce7cd…d7de` | MATCH |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c2…aa2b81` | `1f2cf6c2…aa2b81` | MATCH |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b06…b09b5d9` | `b2eb4b06…` | MATCH |

> 交接文档中的 `platform.guard.ts` 路径 `src/auth` 为笔误，真实路径 `apps/api/src/platform/platform.guard.ts`，已按真实路径核验。

## 3. 仍未解决项（不计入 PASS）

- DEC-04/05：Ticket body 绑定、审计 sink 落库、单次消费并发原子性三项**已由同一统一任务的 P0-3.1 源码修复**（见 `STEP_UP_HTTP_TICKET_REPORT.md` §6.2）；**多实例持久化共享存储仍 OPEN**，且无显式运行时 kill switch，未擅自改 Redis/DB。
- DEC-06：账户关闭删除范围 / 法务保留期（L8 技术实现已修复，范围口径仍 OPEN）。
- 真实 Provider / 资金 / OAuth / 身份 KYB、MinIO/ClamAV 生产依赖、20 项完整浏览器 E2E、交易 I/K/L 正向 —— 外部依赖与未跑项，保持 NOT_READY。
- 测试数字：历史 HTTP/浏览器证据取得区间 `86b97501…`–`340f253b…`；本统一任务已在当前 HEAD `bc1244df…` 上重跑 API 全量测试与 Web 全量测试、typecheck/build、隔离 PG16 0066 验证与备份 verify（见交付目录 `08_TEST_REPORT.md`），但仍未重跑完整 HTTP Ticket 22 项 runner 与 20 项浏览器 E2E 全集，不冒充这些项目已重跑。

## 4. 收口结论

- 上一轮 5 项不一致已逐份比对并修正（表 1），每项均有旧值、新值、权威证据路径与结论。
- 冻结哈希未改动；Git 克隆只读、main 未动、未推送、未做迁移、未接真实 Provider/资金/OAuth；未把 SKIP/BLOCKED/NOT_RUN 计为 PASS。

## 5. SHA256SUMS 重生成与验证记录

- 重生成：本目录 `SHA256SUMS` 已重生成，覆盖目录内全部产出物、证据与 history 历史备份（共 **286** 条，含本报告、`STEP_UP_002_*`、`ACCOUNT_CLOSURE_002_*` 与 `history/20261218_before_REMEDIATION_002/` 6 份）；采用相对路径、LF 行尾（CR 计数 0）。
- 验证命令（在本目录内）：`sha256sum -c SHA256SUMS`
- 验证结果：**EXIT=0；`...: OK` 286 条；FAILED / WARNING 0 条**。验证记录取得时点 2026-12-18，基线 HEAD `bc1244df…`。

`REPORT_CONSISTENCY_STATUS: PASS_WITH_GAPS`

## 6. 补充：P0-3.1 / P0-3.2 源码修复后的状态更新（2026-12-18）

本文件 §1–§5 是文档收口时点快照。随后同一统一任务完成 P0-3.1（Step-up）与 P0-3.2（账户关闭）源码修复，以下为最新事实：

- Step-up：body 关键参数绑定、真实审计 sink、单次消费并发原子消费已修复并有 36 项聚焦测试证据；多实例持久化仍 OPEN（DEC-04/05），见 `STEP_UP_HTTP_TICKET_REPORT.md` §6.2 与 `evidence/STEP_UP_002_MULTI_INSTANCE_DECISION_EVIDENCE.md`。
- 账户关闭：卖家侧未完成订单/退款/争议/履约/结算与法律保留检查已实现，14 项新增单测 + 5 files/32 tests 通过；买家侧真实 HTTP 403 证据保留；卖家侧真实 PG16 HTTP 未执行（Fake-Pool 单测），DEC-06 范围决策仍 OPEN，见 `evidence/ACCOUNT_CLOSURE_002_DB_DECISION_EVIDENCE.md`。
- API 全量测试在当前 HEAD 重跑：206 files / 1871 passed / 21 skipped files / 218 skipped tests；Web 全量 21 files / 323 passed；Web build（独立 distDir）EXIT 0；0066 隔离验证 108/0；备份同步内置全量校验 PASS（68,334 文件 / 精确字节数以 `I:/GCOS/BACKUP_METADATA.json` 为准）；独立 verify 在最终 68,334 口径完整 PASS（12:27:53，EXIT 0，无拦截）。
- 因此 §3 中“最终 HEAD 未重跑业务实现测试”已由本补充项更新；完整 HTTP Ticket runner 与 20 项浏览器 E2E 全集仍未重跑，保持 NOT_RUN。

`REPORT_CONSISTENCY_STATUS: PASS_WITH_GAPS`（维持）
【推送后更新 POST-PUSH-003】本段为实施结束快照历史口径；其后已由用户授权推送，当前权威 HEAD=`a66bd83024bcc2dec5a9e9608062dec4178f548a`（本地=远端 delivery、clean），详见 `GCOS_POST_PUSH_STATE_003.md`。
