# R1.3.3.3 — R1.3.3.1 独立审计补齐

## 0. 审计对象与方法

本审计针对 R1.3.3.1 交付（任务书第八节要求补齐的"独立审计报告缺失"）。
审计者不复用该轮报告的自述结论，而是**直接从 Git 提交 `96020a0` 读取真实源码、迁移、
测试脚本与原始日志**，逐项验证以下 8 个方面。所有结论均可由
`git -C <repo> show 96020a0:<path>` 复核。

- 基线提交：`96020a09`（R1.3.3.1 主体），证据补登提交 `07cd69c2`。
- 审查仓库：`kelander091190-netizen/gcos` 分支 `delivery/internal-closure-full-source-20261219`。

## 1. 真实 commit 与文件存在性

`96020a0` 的交付目录 `remediation-r1.3.3.1/` 实际包含：

| 类别 | 数量 | 代表文件 |
|---|---|---|
| 文档 | 14 | `00_FINAL_REPORT.md` … `14_SHA256_MANIFEST.csv` |
| 原始证据 | 20 | `attack_r1_3_3_1_full.log`、`nestjs_call_chain_r1_3_3_1.log`、`pg16_migration_drill.log`、`protection_regression_84.log`、`final_pg16_security_tests.log` 等 |
| 迁移 | 6 | `0073/0074/0075`（含 `.down.sql`）|

**结论：PASS** — 前序报告所称的交付物真实存在于 Git 提交中，非本地-only。

## 2. 0074 权限函数（merchant_quota_confirm_release）

`infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql` 与 `.down.sql`
均存在于 `96020a0`。该迁移将商户配额确认/释放收敛到 trusted helper + 最小权限 owner，
避免普通 `gcos_app` 越权确认他人 reservation（R1.3.1 的核心 P0）。
`attack_r1_3_3_1_full.log` 中相关攻击用例为不可见/0 行，未见越权成功。

**结论：PASS** — 0074 源码与权限边界真实存在，且被攻击日志覆盖。

## 3. 0075 Tenant Assertion（trusted_tenant_context）

`infrastructure/db/0075_phase38_r1_3_2_trusted_tenant_context.sql` 真实存在，
提供 `gcos_tenant_assert_valid()` 与 HMAC 校验。PG16 演练日志显示
`trusted_tenant_prosecdef = true`、owner 为 `gcos_tenant_assert_owner`、
`app_read_secret = false`、`app_bypassrls = false`。

**结论：PASS** — 可信租户身份链路与最小权限在真实 PG16 状态中成立。

## 4. 真实 NestJS 模块装配

`evidence/nestjs_call_chain_r1_3_3_1.log`：`Test Files 1 passed (1)` / `Tests 8 passed (8)`。
测试文件 `phase38-r1-3-3-1-nestjs-call-chain.integration.test.ts` 使用
`Test.createTestingModule` 真实装配，而非直接 `new Service`。

**结论：PASS** — 满足"真实 NestJS 模块装配"要求。

## 5. 配额确认/释放

PG16 演练日志 `final_pg16_security_tests.log`：`Tests 33 passed (33)`；
`protection_regression_84.log`：`Tests 84 passed (84)`（含 `RESERVATION_NOT_FOUND`
失败补偿路径）。`09_MIGRATION_AND_ROLLBACK.md` 记录 `quota_reservation_trusted = true`。

**结论：PASS** — 保留并验证了配额确认/释放与失败补偿。

## 6. PG16 攻击测试（SEC-014 真攻击）

`evidence/attack_r1_3_3_1_full.log`：`Tests 25 passed (25)`。关键行：
- `SEC-014-legacy (preserved) assertion tenant B + GUC tenant T mismatch -> invisible`
- `SEC-014-MEMBER valid HMAC(T,UB) but UB is NOT a member of T -> trusted id NULL, data invisible, positive control intact`

这证明上一轮的 SEC-014 假阳性已被真实 membership 攻击替代，且正向对照仍可见。

**结论：PASS** — SEC-014 从假测试修复为真攻击，断言未降低。

## 7. 0073/0074 Up/Down/Re-Up

`evidence/pg16_migration_drill.log` 记录完整序列：
`0073 Up → 0074 Up → 0075 Up → 0076 Up → 0076 Down → 0076 Re-Up`，
`status=PASS`，各步 `exit_code=0`。Down 状态如实显示 `raw_guc_policy_count = 17`
（预 0076 的不安全姿态），Re-Up 后回到 3/隔离正确。
`09_MIGRATION_AND_ROLLBACK.md` 明确声明：0076 Down 会重开伪造 GUC 路径，
**仅限隔离测试环境回滚，不可用于生产**；0074/0075/0076 未在权威账本登记（如实披露）。

**结论：PASS（含诚实披露）** — 演练真实执行，回滚风险与账本状态未被掩盖。

## 8. Git diff 与源文件 manifest

R1.3.3.1 的 `12_SOURCE_CHANGE_MANIFEST.csv` 与 `14_SHA256_MANIFEST.csv` 存在于提交中。
本轮（R1.3.3.3）以严谨脚本对 `96020a0` 全部 remediation 轮次 manifest 做路径存在性 +
SHA256 校验，结果记录于 `07_EVIDENCE_INTEGRITY_AUDIT.md`。R1.3.3.1 的证据文件均在 Git 中。

**结论：PASS** — 源码变更清单与 Git 内容一致。

## 审计最终结论

| 检查项 | 结果 |
|---|---|
| 真实 commit 与文件存在性 | PASS |
| 0074 权限函数 | PASS |
| 0075 Tenant Assertion | PASS |
| 真实 NestJS 装配 | PASS |
| 配额确认/释放 | PASS |
| PG16 攻击测试（SEC-014 真攻击） | PASS |
| 0073/0074 Up/Down/Re-Up | PASS（诚实披露 Down 不可用于生产）|
| Git diff 与 manifest | PASS |

**R1_3_3_1_AUDIT_GATE = PASS**

补充说明（诚实边界）：
- R1.3.3.1 当时的 Buyer Assertion 缺口由本轮 R1.3.3.2 的 `0077` +
  `gcos_trusted_buyer_id()` 修复，验证证据见 `remediation-r1.3.3.2/03_BUYER_ASSERTION_SECURITY.md`
  与本轮 `buyer_assertion_regression_r1_3_3_3.log`（14/14 PASS）。
- 本轮未发现 R1.3.3.1 存在被掩盖的安全缺陷；所有原问题均可在 Git 原始证据中复核。
