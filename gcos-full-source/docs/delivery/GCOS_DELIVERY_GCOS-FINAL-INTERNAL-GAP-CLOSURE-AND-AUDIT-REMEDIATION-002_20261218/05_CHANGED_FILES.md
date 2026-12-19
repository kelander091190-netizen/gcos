# 05_CHANGED_FILES — 本轮实际修改文件清单

> ⚠️ **推送后状态（POST-PUSH-003）**：本报告正文 HEAD/推送字段为实施结束快照（`bc1244df…`，未推送）的历史口径。REMEDIATION-002 成果其后已由用户授权推送，当前权威 HEAD=`a66bd830…`（本地=远端 delivery、clean；main=`aeeb3afd…` 未动）；详见 `docs/internal-readiness/final-internal-completion/GCOS_POST_PUSH_STATE_003.md`。

基线：与只读 Git 克隆 `<USER_HOME>/gcos_git_work/gcos_remediation_clone/gcos-full-source`（HEAD `bc1244df`）逐文件对比得出。未修改的文件不在此列。

## 1. 源码（apps/api/src）

| 文件 | 类型 | 用途 |
|---|---|---|
| `apps/api/src/auth/step-up.service.ts` | 修改 | 请求体绑定 `canonicalStepUpBinding()`、`boundBodyHash`、原子消费 `Map.delete` + `consumed` ledger、审计事件发射、prune |
| `apps/api/src/auth/account-security.service.ts` | 修改 | 新增 `auditStepUpEvent()`，写真实 append-only `auth_security_event` |
| `apps/api/src/auth/account-security.controller.ts` | 修改 | `StepUpChallengeDto` 新增可选 `requestBody` 并传入 challenge |
| `apps/api/src/platform/platform-auth.controller.ts` | 修改 | `PlatformStepUpChallengeDto` 新增可选 `requestBody` |
| `apps/api/src/auth/mfa-enforcement.interceptor.ts` | 修改 | `consume()` 传入 `req.body` 以校验已绑定票据 |
| `apps/api/src/identity/postgres-account-lifecycle.store.ts` | 修改 | `assertClosurePrerequisites()` 扩展卖家侧订单/退款/争议/履约/结算/法律保留检查与空 scope fail-closed |
| `apps/api/src/media/media.dto.ts` | 修改 | 修复 6 条 ESLint 告警（等价正则写法 + 有意的 control-regex 禁用注释），不改变校验语义 |
| `apps/api/src/auth/step-up-ttl.test.ts` | 修改 | 修复 2 处 `prefer-const` 告警（仅未重新赋值的变量） |

## 2. 新增测试文件

| 文件 | 用例数 | 用途 |
|---|---:|---|
| `apps/api/src/auth/step-up-binding.test.ts` | 10 | body 绑定正反向、key 顺序无关、旧票兼容、25 并发原子消费、审计事件、interceptor 正反向 |
| `apps/api/src/platform/merchant-review-step-up.consistency.test.ts` | 3 | `merchant_review_decision` 三处元数据一致、MFA shadow |
| `apps/api/src/identity/account-closure-seller.test.ts` | 14 | 买家/卖家正负向、owner-only、scope fail-closed、租户隔离、never-delete 不变量 |

另有 `apps/api/src/auth/account-security.service.test.ts` 新增 1 测（审计 sink 真实 INSERT）。

## 3. 报告与证据

| 文件 | 类型 | 用途 |
|---|---|---|
| `docs/internal-readiness/final-internal-completion/GCOS_FINAL_W3_ACCEPTANCE_REPORT.md` | 修改 | W2 模板复制/兼容矩阵由 PARTIAL 改 DONE，Web 测试 323 |
| `docs/internal-readiness/final-internal-completion/GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md` | 修改 | L8 由 DEFECT 改 DONE（原记录保留历史） |
| `docs/internal-readiness/final-internal-completion/GCOS_FINAL_RELEASE_READINESS_REPORT.md` | 修改 | HEAD/测试/备份数字与 manifestHash 口径收口 |
| `docs/internal-readiness/final-internal-completion/GCOS_FINAL_INTERNAL_COMPLETION_REPORT.md` | 修改 | HEAD 与 consistency 状态同步 |
| `docs/internal-readiness/final-internal-completion/STEP_UP_HTTP_TICKET_REPORT.md` | 修改 | 版本覆盖关系、§6.1 历史快照、§6.2 修复后状态 |
| `docs/internal-readiness/final-internal-completion/GCOS_REPORT_CONSISTENCY_EVIDENCE_002.md` | 新增 | 5 项不一致逐份比对与最终 consistency 状态 |
| `docs/internal-readiness/final-internal-completion/evidence/ROLLING_VERIFY_FINAL.json` | 修改 | 备份 68,334 文件 / 精确字节数以 `<BACKUP_ROOT>/BACKUP_METADATA.json` 为准 / manifestHash 以 `<BACKUP_ROOT>/SOURCE_HASH_MANIFEST.tsv` 为准 与历史快照 |
| `docs/internal-readiness/final-internal-completion/evidence/STEP_UP_002_MULTI_INSTANCE_DECISION_EVIDENCE.md` | 新增 | 多实例决策证据，不改存储语义 |
| `docs/internal-readiness/final-internal-completion/evidence/ACCOUNT_CLOSURE_002_DB_DECISION_EVIDENCE.md` | 新增 | 卖家侧检查调用链/权限/RLS/攻击面/回滚建议 |
| `docs/internal-readiness/final-internal-completion/history/20261218_before_REMEDIATION_002/` | 新增 | 修改前原报告历史版本，不删不覆盖 |
| `docs/internal-readiness/final-internal-completion/SHA256SUMS` | 重生成 | 覆盖目录内全部产出物、证据与 history |

## 4. 本交付目录

`docs/delivery/GCOS_DELIVERY_GCOS-FINAL-INTERNAL-GAP-CLOSURE-AND-AUDIT-REMEDIATION-002_20261218/` 下 14 份报告 + `evidence/`。

| 文件 | 类型 | 用途 |
|---|---|---|
| `GCOS_REMEDIATION_002_FINAL_MATRIX.csv` | 新增 | 143 项终态矩阵：原 21 列 + 本轮终态状态/证据/理由 3 列；状态分布不变、无虚标 |
| `evidence/BACKUP_AUTHORITATIVE_VERIFY_002.log` | 新增 | 最终权威独立 verify（12:27:53，68,334 文件，PASS，EXIT 0） |
| `evidence/GAP_TRIAGE_002.md` | 新增 | 63 项缺口逐项事实核验 + 最终测试数字口径 |

## 5. 未修改

- 冻结三文件；支付状态机 / intent 白名单 / 退款语义；任何 migration / Ledger；`main`；Git 配置；备份脚本与滚动配置。
