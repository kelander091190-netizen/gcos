# Phase 1–15 历史交付独立核验报告

审计编号：`GCOS-PHASE16-FULL-PLATFORM-AUDIT-AND-PRD-TRACEABILITY-001`
执行方式：只读审计 + 隔离环境只读检查；未修改任何源码、配置、数据库或历史报告。

## 1. 核验方法

不采信历史报告的结论性文字，改用四类一手证据交叉验证：
1. **源码存在性**：Grep/Read 验证报告声称的模块、路由、service 方法是否存在。
2. **路径引用核实**：脚本逐文件验证 136 条需求引用的代码/测试路径是否真实（`evidence/P16_path_verification.json`）。
3. **冻结哈希复核**：重新计算三项冻结守卫 SHA-256。
4. **运行证据复核**：抽查 Phase 14/15 的 gate 日志、migration SQL 内容、baseline 目录。

## 2. 冻结与基线复核（全部通过）

| 项目 | 期望 | 实测（本次独立计算） | 结论 |
| --- | --- | --- | --- |
| PRD v2.2 docx | `771f4cd7…132fd` | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` | 一致 |
| session.guard.ts | `ae4ce7cd…` | `ae4ce7cd4bcafe66d7ce…` | 一致，未变 |
| platform.guard.ts | `1f2cf6c2…` | `1f2cf6c27ef6fe056f58…` | 一致，未变 |
| payment-state-machine.ts | `b2eb4b06…` | `b2eb4b063146dd3f9996…` | 一致，未变 |
| M0 baseline | 21/21 | `baseline/m0/docs/` 01–19 + PRD docx/md 存在 | 存在性通过 |

## 3. 历史报告与实际的差异登记（重点）

### DIS-16-01（重大）：AUTH-002/AUTH-004/AUTH-005 被历史矩阵错误标为未实现

- **历史报告**：`docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md` 中：
  - AUTH-002 标注 `E NOT_IMPLEMENTED`，理由"无邮箱验证/MFA/密码重置符号（apps/api/src/auth 全局 grep 0 命中）"。
  - AUTH-004 标注 `E NOT_IMPLEMENTED`，理由"auth 模块 grep mfa/2fa/twoFactor 0 命中"。
  - AUTH-005 标注 `E NOT_IMPLEMENTED`，理由"auth 模块 grep resetPassword/forgotPassword 0 命中"。
- **独立实证**：`apps/api/src/auth/account-security.controller.ts` 实际包含 9 个 API 路由：
  - `email-verification/request`（L58）、`email-verification/confirm`（L76）
  - `password-reset/request`（L94）、`password-reset/confirm`（L112）
  - `mfa/enroll`（L130）、`mfa/confirm`（L138）、`mfa/unbind`（L156）
  - `mfa/recovery/request`（L179）、`mfa/recovery/complete`（L201）、`sessions/revoke-all`（L226）
  - `account-security.service.ts` 含 `issueEmailVerification`、`verifyEmail`、`issuePasswordReset`、`resetPassword`、`beginMfaEnrollment`、`confirmMfa`、`disableMfa`、`requestMfaRecovery`、`reviewMfaRecovery`、`completeMfaRecovery`、`hasEnabledMfa`、`verifyMfaFactor`、`recordFailedLogin`、`revokeAllSessions` 等完整方法。
  - 配套文件：`mfa-policy.ts`、`mfa-enforcement.interceptor.ts`、`mfa-enforcement-mode.ts`、`account-security.service.test.ts`、`mfa-real-flow.runtime.integration.test.ts`、`phase9-mfa-recovery.static.test.ts`、`phase10-mfa-review-separation.test.ts`。
- **根因**：历史矩阵生成于 887 PASS 时代（Phase 1–2），早于 Phase 6/9/14 的账户安全实施；后续阶段报告未回写该矩阵。
- **处置**：P16-B 将三项上调为 `PARTIAL`（源码完整，但商业 MFA enforce=shadow 未授权、生产邮件投递未授权，故不判 DONE）。本条作为历史失真正式登记。

### DIS-16-02：历史矩阵证据引用质量参差

- 136 条需求中 67 条 code 字段为纯描述、无文件路径；69 条含路径引用中 68 条全命中、1 条（STORE-006）需核实。
- 影响：纯描述条目无法用脚本复核"代码存在性"，只能靠语义符号扫描，证据强度弱于路径引用条目。
- 处置：P16-B 追踪矩阵为每条增加 `verification` 结构化字段（引用数、命中数、符号重扫数），保留原始引用文本，不把描述性引用等同于代码证据。

### DIS-16-03：GEO-001/003/004/005 状态分类错误

- 历史矩阵标 `E NOT_IMPLEMENTED`，理由"grep countryPolicy/geoPolicy=0"。符号扫描确实 0 命中，但根因不是工程遗漏，而是**外部依赖未闭合**（Corridor 决策、法律税务、KYC/KYB）。
- 处置：按 Phase 16 状态定义重分类为 `BLOCKED_EXTERNAL`，与 PAY-006/009/013、ONB-003 保持一致口径。

### DIS-16-04：STORE-006 引用路径无法命中

- 历史 code 字段引用 sitemap.ts/robots.ts，但全库 `sitemap` 0 命中、`robots` 2 文件命中；generateMetadata SEO 已实现。
- 处置：保持 PARTIAL，缺口描述更新为"SEO 元数据已实现；robots 存在，sitemap 缺失"。

## 4. 历史 PASS 的可复核性抽查

| 历史声明 | 复核证据 | 结论 |
| --- | --- | --- |
| Phase 15 全量 1,308 passed / 171 skipped / 0 failed | `docs/internal-readiness/phase15/runtime/P15_GATE_FINAL.log`：`Test Files 125 passed | 14 skipped (139)`，`Tests 923 passed | 171 skipped (1094)`（apps/api），安全 29/29，合计与报告口径一致 | 可复核 |
| Phase 14 0041 migration tenant_id + FORCE RLS | `infrastructure/db/0041_phase14_mfa_recovery_tenant_isolation.sql` L7 ADD COLUMN tenant_id、L12 membership 派生回填、L29 SET NOT NULL、L47 FORCE ROW LEVEL SECURITY | 可复核 |
| Migration 文件规模 | `infrastructure/db/*.sql` 91 个文件；V2 控制表 SQL 168 行 | 存在性通过 |
| Phase 6 MFA | account-security 模块 + MFA 拦截 + recovery 测试均存在 | 可复核（隔离/内部 shadow 口径） |

## 5. 阶段报告的口径一致性

- Phase 5–15 各阶段结论均为内部/隔离口径的 PASS 或 PASS_WITH_GAPS，统一带 `COMMERCIAL_RELEASE: NOT_READY`。本次审计未发现阶段报告把 Mock/隔离运行描述为真实商业运行的直接证据。
- 唯一显著不一致是 DIS-16-01（历史矩阵未随阶段进展更新）。
- Phase 15 缺口登记册中的 GAP-15-01～10 与本阶段独立发现一致：V2 控制表 19 项未登记、W3 高级交互与键盘审计、生产 cutover/MFA enforce/Provider 外部依赖仍未闭合。

## 6. 核验结论

```text
FROZEN_HASHES: UNCHANGED
PRD_AUTHORITY_HASH: MATCHED
HISTORICAL_INCONSISTENCIES: 4 REGISTERED
PHASE15_TEST_EVIDENCE: REPRODUCIBLE
COMMERCIAL_RELEASE: NOT_READY
```

历史报告的 PASS 结论在各自隔离口径内成立；不得据此推导 PRD 完成率或商业发布就绪。
