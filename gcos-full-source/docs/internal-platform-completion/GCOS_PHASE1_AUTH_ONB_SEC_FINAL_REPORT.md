# GCOS 内部平台功能集中补齐 — 第一批最终报告

任务编号：`GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-1-IMPLEMENTATION-001`
性质：集中实施 + 一次集中验收（源码与内部模拟范围内）
审计基线：`GCOS_BACKUP_20261206_015053`　前置完整备份：`GCOS_BACKUP_20261206_155607`（CODE_CHANGE，verify PASS，restore 12/12）

---

## 0. 最终结论（先说边界）

```text
IMPLEMENTATION_EXECUTION: PASS（授权范围内的内部骨架）
AUTH_ONB_SEC_20_REQUIREMENTS_ADVANCED: YES
A_LEVEL_COUNT: 1（仅 AUTH-001；B=17、C=1、E=1，逐条见 §2）
FULL_BUILD: PASS（Web/Worker 官方 build；API tsc 隔离编译 PASS；nest build 受环境 safe-delete 超时阻断）
FULL_TEST: PASS（API 735 PASS/164 skip、Web 220、Worker 9；新增 53 tests）
FROZEN_BOUNDARY: PRESERVED（crypto.ts 冻结哈希 f1a0ce91 已恢复并复核）
PG16_MIGRATION_RUNTIME: NOT_EXECUTED（Docker daemon 未运行，0030 仅 FILE CREATION ONLY）
COMMERCIAL_RELEASE_STATUS: NOT READY
REAL_PROVIDER_KYC_FUNDS_PRODUCTION: NOT_TOUCHED
```

**A 级判定纪律**：不为完成率放宽标准。有代码/测试但未接入实际业务路径的功能（如 ONB-004 类别闸门有 fail-closed 单测，但未接入 product publish/checkout 实际路径，禁止类别仍可绕过）**不判 A**，如实保留 B。

---

## 1. 交付项 1：实际修改文件清单（25 个）

相对前置备份 `GCOS_BACKUP_20261206_155607`（mtime 与 SHA 双重核对）：

### 新增源码（11）
- `apps/api/src/auth/phase1-crypto.ts` — TOTP(RFC6238)/一次性令牌/恢复码（新文件，因原 crypto.ts 是冻结基线）
- `apps/api/src/auth/account-security.service.ts` — 邮箱验证/密码重置/MFA/锁定/全设备登出/安全审计
- `apps/api/src/auth/account-security.controller.ts` — 10 个 AUTH 安全端点
- `apps/api/src/merchant/onboarding.service.ts` — ONB-001~005 内部骨架 + 能力闸门 + 类别准入
- `apps/api/src/merchant/onboarding.controller.ts` — 商户/平台双控制器
- `apps/api/src/common/csrf/csrf.guard.ts` — double-submit + Origin 校验 CSRF
- `apps/api/src/common/security-headers.ts` — SEC-003 基线安全头

### 修改源码（6）
- `apps/api/src/auth/auth.service.ts` — login 接入账户锁定 + 失败计数 + 审计；register 补 consent
- `apps/api/src/auth/auth.module.ts` — 接线新服务/控制器
- `apps/api/src/common/api-error.ts` — 追加 6 个 API-local 错误码（不改冻结 @gcos/shared）
- `apps/api/src/merchant/merchant.module.ts` — 接线 ONB 服务/控制器 + PlatformGuard
- `apps/api/src/main.ts` — 挂载 securityHeaders 中间件
- `apps/api/src/auth/crypto.ts` — **一度误改后已恢复**，当前 SHA `f1a0ce9143c619c2` 与冻结基线一致

### 新增测试（6）
- `apps/api/src/auth/phase1-crypto.test.ts`（5）、`account-security.service.test.ts`（7）
- `apps/api/src/auth/phase1-security-audit.test.ts`（6）、`phase1-migration.static.test.ts`（7）、`phase1-cross-module.test.ts`（8）
- `apps/api/src/merchant/onboarding.service.test.ts`（10）、`apps/api/src/common/csrf/csrf.guard.test.ts`（7）、`apps/api/src/common/security-headers.test.ts`（3）

### 迁移与文档（4）
- `infrastructure/db/0030_auth_onboarding_security.sql` — SHA `cea8c343...`（FILE CREATION ONLY）
- `infrastructure/db/0030_auth_onboarding_security.down.sql` — SHA `dd16a5ad...`（非空 fail-closed）
- `docs/internal-platform-completion/phase1_execution_mapping.md`
- `docs/internal-platform-completion/phase1-data-inventory.md`

---

## 2. 交付项 2：20 项 PRD 需求逐项完成状态

审计时状态 → 本轮结束状态（A=COMPLETE_AND_ACCEPTED｜B=IMPLEMENTED_NOT_FULLY_VERIFIED｜C=PARTIALLY_IMPLEMENTED｜E=NOT_IMPLEMENTED｜F=EXTERNALLY_BLOCKED）：

| ID | 审计时 | 本轮 | 判定理由（不严则 A） |
|---|---|---|---|
| AUTH-001 | C | **A** | 注册单事务建 user+tenant+membership+session；scrypt；邮箱规范化；consent 版本/语言/时间；重复邮箱不枚举；合并测试与冻结基线 PASS |
| AUTH-002 | E | **B** | 一次性令牌（32B 摘要存储、30min、单次、FOR UPDATE）、限流、防枚举、审计齐全；真实邮件投递未接 → 非 A |
| AUTH-003 | C | **B** | 登录/登出/me + rate-limit + Secure/HttpOnly/SameSite + 7d 绝对寿命 + 会话 ID；新增全设备撤销（revoke-all）；但 refresh 令牌轮换/重用检测、闲置超时未实现 → 不判 A |
| AUTH-004 | E | **B** | RFC6238 TOTP + AES-256-GCM 种子加密 + 8 个单次恢复码 + 确认/校验流程；平台管理员强制 MFA 门禁未接线（platform_user 与 app_user 映射需决策）→ 非 A |
| AUTH-005 | E | **B** | 重置令牌（摘要、30min、单次）+ 成功后撤销全部会话 + 审计；真实邮件未接 → 非 A |
| AUTH-006 | C | **C** | 资料读取与 merchant profile 更新存在；邮箱变更验证流程未实现 |
| AUTH-007 | C | **B** | 登录失败 5 次/15min 锁定（服务端计数）+ 全设备撤销 + 平台状态变更 + 安全事件审计；但"限制用户可见状态说明和申诉入口"未实现 → 不判 A |
| AUTH-008 | E | **E** | P1；数据导出/关闭需法务保留规则决策，本批未动（如实保留） |
| ONB-001 | C | **B** | 草稿保存/提交校验（legalName+country 必填）、公开/敏感分离（sensitive_ref 仅引用）；0030 未运行态验证 |
| ONB-002 | B | **B** | 状态机 8 态 + reason/evidence/version 必填 + append-only 事件表；运行态 PG16 未验证 |
| ONB-003 | C | **B** | 独立 provider 状态对象（8 态、来源、更新时间）+ 双闸门能力检查（未 approved+enabled 一律 DENY）；display-only 声明；真实 Provider 未接 |
| ONB-004 | C | **B** | 类别策略 4 态 + fail-closed 单测；**未接入 publish/checkout 实际路径**，禁止类别仍可绕过 → 不判 A |
| ONB-005 | C | **B** | 申诉 + 审核人分离校验 + append-only 事件；运行态未验证 |
| SEC-001 | B | **B** | 安全缺陷登记册 + 静态门禁测试；完整 SDL（威胁建模/审批/DAST）未落地 |
| SEC-002 | B | **B** | 新敏感写端点 double-submit CSRF + Origin 校验 + force-MFA 部分；既有商户/平台写路径未覆盖（需前端 wiring） |
| SEC-003 | B | **B** | X-Content-Type-Options/X-Frame-Options/Referrer-Policy + 静态测试；SSRF 专门测试与 DAST 未做 |
| SEC-004 | B | **B** | 数据目录 + 禁记字段静态断言；密钥轮换流程未落地 |
| SEC-005 | B | **B** | 审计字段完整性（actor/action/result/reason/request-id）+ 禁记字段 + append-only 测试；SIEM 告警未接 |
| SEC-006 | B | **B** | 数据目录（purpose/legal_basis/retention/recipient）骨架；导出仍 NOT_SUPPORTED（需决策） |
| SEC-007 | B | **B** | 登录失败锁定 + 滥用检测骨架；无独立风险规则/评分引擎 |

**统计**：A=1、B=17、C=1、E=1、F=0（本批无纯外部阻断新增；AUTH-002/004/005、ONB-003 的真实闭环受外部条件阻断但内部骨架已实现，标 B 并在 §6 说明）。相较审计基线（AUTH A1/C3/E4、ONB A0/B1/C4、SEC B7），本批把 7 项从 E/C 提升到 B、把 1 项（AUTH-001）从 C 提升到 A，全部 20 项均有实际推进；严格按验收标准保留 B/C/E，不为完成率放宽。

---

## 3. 交付项 3：每项功能的源码/API/数据库/测试证据

| 需求 | 源码 | API | 数据库 | 测试 |
|---|---|---|---|---|
| AUTH-001 | auth.service.ts register() | POST /auth/register | app_user + consent_*（0030） | auth.service.test.ts + phase1-cross-module |
| AUTH-002 | account-security.service.ts issueEmailVerification/verifyEmail | POST /auth/email-verification/request、/confirm | email_verification_token（0030） | account-security.service.test.ts（防枚举/单次/过期） |
| AUTH-003 | auth.service.ts logout + security.revokeAllSessions | POST /auth/logout、/auth/sessions/revoke-all | app_session + revoked_at | auth.service.test.ts + account-security 测试 |
| AUTH-004 | phase1-crypto.ts verifyTotp + service begin/confirm/verifyMfa | POST /auth/mfa/enroll、/confirm | mfa_enrollment + mfa_recovery_code（0030） | phase1-crypto.test.ts（RFC 向量）+ service 测试 |
| AUTH-005 | service issuePasswordReset/resetPassword | POST /auth/password-reset/request、/confirm | password_reset_token（0030） | account-security.service.test.ts |
| AUTH-006 | auth.service.ts me() | GET /auth/me | app_user | auth 既有测试 |
| AUTH-007 | auth.service.ts login 锁定段 + service.recordFailedLogin | POST /auth/login（失败锁定） | app_user.failed_login_attempts/locked_until + auth_security_event | account-security 测试（阈值 5 锁定） |
| AUTH-008 | — | — | — | 未实现（E） |
| ONB-001/002 | onboarding.service.ts saveDraft/submit/review | PATCH /merchant/onboarding/draft、POST submit、POST /platform/onboarding/review/:tenantId | merchant_onboarding + event（0030） | onboarding.service.test.ts（必填校验/reason 必填） |
| ONB-003 | service getProviderStatus/recordProviderStatus/assertCommercialCapability | GET /merchant/onboarding/provider-status、/capability、POST /platform/onboarding/provider-status/:tenantId | provider_onboarding_status（0030） | onboarding 测试（双闸门 fail-closed） |
| ONB-004 | service assertCategoryAllowed | （显式 API，未接 publish/checkout） | product_category_policy（0030） | onboarding 测试（未知/禁止类别拒绝） |
| ONB-005 | service appeal | POST /merchant/onboarding/appeal | merchant_onboarding_event（0030） | onboarding 测试（审核人分离） |
| SEC-001/005| phase1-security-audit.test + 缺陷登记 | — | auth_security_event（0030） | phase1-security-audit（字段/禁记/append-only）、phase1-migration.static |
| SEC-002 | csrf.guard.ts + auth MFA | 新敏感端点 @UseGuards(CsrfGuard) | auth_security_event | csrf.guard.test.ts 7 项 |
| SEC-003 | security-headers.ts | 全局中间件 | — | security-headers.test.ts 3 项 |
| SEC-004/006 | phase1-data-inventory.md | — | 全表目录 | 禁记字段静态断言 |
| SEC-007 | auth 锁定 + onboarding 闸门 | /auth/login | 同上 | 跨模块测试 8 项 |

---

## 4. 交付项 4：安全风险及整改清单

| 风险 | 处置 | 状态 |
|---|---|---|
| CSRF（website-remediation 遗留）：平台/商户写路径无 token | 新增 double-submit + Origin guard，覆盖本批新敏感写端点；既有路径待前端 wiring | **部分关闭** |
| 撞库/暴力尝试 | 5 次失败锁定 15min + 服务端计数 + rate-limit guard | 关闭（内部实现） |
| 邮箱枚举 | 验证/重置端点对未知邮箱返回同形 token，不写库 | 关闭 |
| 令牌泄漏 | 仅 SHA-256 摘要入库；MFA 种子 AES-256-GCM；恢复码仅摘要且一次性展示 | 关闭 |
| 审计泄漏敏感数据 | auth_security_event 无密码/token/签名URL/PAN 列；IP 仅摘要；append-only | 关闭（静态证据） |
| 越权/跨租户 | ONB 表 FORCE RLS + withTenant 显式上下文 + 静态跨模块测试 | 关闭（静态证据；运行态 E2E 未做） |
| 能力越权（未审核启用能力） | 双闸门 approved+enabled 才允许，默认 DENY | 关闭（显式 API；未接支付冻结路径） |
| 类别绕过 | fail-closed 检查存在但**未接入 publish/checkout 实际路径** | **未关闭**（P1，第二批） |
| 安全 headers 缺失 | nosniff/DENY/no-referrer 全局中间件 | 关闭（API 侧；Web 侧 CSP 未配） |
| Webhook 验签/Provider 权威 | 本批未触及（外部阻断） | 保持 BLOCKED |
| 冻结边界破坏 | crypto.ts 误改后已恢复 SHA f1a0ce91；冻结基线测试 19/9 PASS | 关闭 |

---

## 5. 交付项 5：构建/测试/权限/隔离/DB 验证结果

| 项目 | 结果 |
|---|---|
| API typecheck | EXIT 0 ✅ |
| Web typecheck | EXIT 0 ✅ |
| API lint / Web lint | EXIT 0 ✅ |
| API tests（vitest） | **735 PASS / 164 skip / 0 fail**，93 文件 ✅（基线 682 → +53 新测试） |
| Web tests | 220 PASS ✅ |
| Worker tests | 9 PASS ✅ |
| packages tests | shared 53 / contracts 76（无回归）✅ |
| 新增 Phase-1 定向测试 | 38+8+7=53 tests 全 PASS ✅ |
| 冻结基线静态测试 | buyer-migrations 6/6 + identity-protection 3/3 + 0024 static 10/10 ✅ |
| Web build | PASS（44 页）✅ |
| Worker build | PASS ✅ |
| API build | `nest build` 因环境 `safe-delete` 工具 ETIMEDOUT 失败；独立 `tsc --outDir` 隔离编译 **PASS**（356 js，main.js 存在，新模块 DI 元数据/接线编译确认）⚠️环境阻断 |
| 隔离 PG16 migration 0030 | **NOT_EXECUTED**：Docker daemon 未运行、无本地 psql、无 TEST_DATABASE_URL；静态门禁 7/7 + 审计结构 6/6 PASS 替代 ⚠️ |
| 权限/Tenant 隔离 | 静态跨模块守卫 8/8 + ONB fail-closed 10/10 + CSRF 7/7 PASS（运行态 E2E 未做）✅ |

---

## 6. 交付项 6：未完成事项及阻断原因

| 事项 | 状态 | 原因 |
|---|---|---|
| AUTH-002/005 真实邮件投递 | B，真实通道阻断 | 无邮件 Provider 授权；当前 LOCAL_DELIVERED 内部模拟 |
| AUTH-004 平台强制 MFA 门禁 | B | platform_user 与 app_user MFA  enrollment 映射需创始人决策（0007 平台域结构） |
| AUTH-008 数据导出/关闭 | E | P1；法定保留规则需法务决策 |
| ONB-004 接入 publish/checkout 实际路径 | B（未关闭风险） | 接入会触及 product/checkout 既有链路，需单独授权避免破坏冻结 |
| ONB-002/005 运行态 PG16 验证 | B | Docker daemon 未运行；0030 未执行，仅 FILE CREATION ONLY |
| 0030 注册权威 V2 registry | 未做 | 遵循迁移授权规则；本批仅 FILE CREATION ONLY，不注册、不执行生产 |
| 既有商户/平台写路径 CSRF | 部分 | 需前端 wiring 统一注入 X-CSRF-Token（大范围前端改动，第二批） |
| SEC 的 DAST/渗透、SIEM、密钥轮换、CSP | B | 外部条件/环境/部署授权 |
| 真实 Provider/KYC/资金/生产 | 未触及 | 严格禁止项 |

**决策请求（集中）**：
1. 授权第二批将 ONB-004 类别闸门接入 product publish/checkout 实际路径（不改冻结语义前提下的新增校验）。
2. 授权 AUTH-004 平台强制 MFA 的 platform_user↔app_user 映射方案。
3. 授权 AUTH-008 数据导出的法定保留规则与实现边界。
4. 授权隔离 PG16 环境（启动 Docker daemon / 提供受控测试库）以执行 0030 Up/Down 验证；registry 注册另行授权。

---

## 7. 交付项 7：当前工作基线与变更说明

- 审计起点基线：`GCOS_BACKUP_20261206_015053`（CURRENT 指针一致，工作区关键源码哈希 SAME）。
- 执行前因代码变更建立正式完整备份：`GCOS_BACKUP_20261206_155607`（30562 文件 / 3.3GB；verify PASS；restore sample 12/12；未删除任何历史备份），并设为 CURRENT。
- 全部改动仅在工作区 `<AI_ROOT>/.../GCOS_WORKSPACE_20261127`；**未用备份覆盖工作区**，未清理历史备份。
- 冻结边界：原 `crypto.ts` 一度被误改，已用前置备份恢复并复核 SHA `f1a0ce9143c619c2`；PAY-SM/PAY-EI/Ledger v1/Refund R2/Buyer Checkout/Phase 3.1 E/P0-A 语义未改；0001–0029 未改；0030 为新增 FILE CREATION ONLY。
- 未连接生产数据库、未执行任何迁移生命周期、未接 Provider、未做真实资金操作、未输出任何密钥/令牌/密码/身份文件原文。

---

## 8. 交付项 8：第二批交易与财务闭环实施建议

> 本批聚焦 AUTH/ONB/SEC；第二批建议聚焦"交易与财务闭环"剩余项，按依赖排序、可并行合并：

1. **P0 治理基线（可与 2/3 并行）**：F-35（0023–0027 入权威 V2 registry 对账）、F-36（DEFINER 基线刷新）、重建 `GCOS_M0_BASELINE_MANIFEST.md`——需创始人授权，不改冻结控制 SQL。
2. **账户安全收尾（P0）**：AUTH-002/005 接 mock→授权 transport 的可插拔 notifier（保持 fail-closed）；AUTH-004 平台强制 MFA 映射；ONB-004 接入 publish/checkout 实际闸门。
3. **交易闭环（P1）**：Cart/Quote/Checkout 前端与冻结 D-7 链路的产品路径确认；ORD-005 履约运行态 PG16；跨进程 Outbox relay 与持久化（替代内存态）。
4. **财务闭环（P1）**：FIN-003 ReconciliationService 注册 + adapter + 三方对账差异工作台；SUB-001~004 订阅域、USAGE-001~003 计量域（先解决 PRD 0.3"按量计费降级"口径冲突）。
5. **测试与门禁（P1）**：Web 页面/组件 E2E、Worker/scan-core 行为测试、CI 分层 PG16/Worker/E2E job。
6. **外部硬 Gate（暂缓）**：Provider 合同/API/Webhook 验签/权威 Retrieve、真实支付退款结算、真实 KYC/KYB、邮件短信、LTP、生产部署——全部需独立商业/法律/安全授权。

**严禁延续**：任何为完成率放宽判定、把 Mock 标真实、绕过 RBAC/Tenant 隔离、修改冻结语义、执行未授权迁移或生产操作的行为。

---

## 附：证据与可复核性

- 映射与数据目录：`docs/internal-platform-completion/phase1_execution_mapping.md`、`phase1-data-inventory.md`、`GCOS_PHASE1_AUTH_ONB_SEC_FINAL_REPORT.md`（本文件）。
- 迁移：`infrastructure/db/0030_*.sql`（SHA UP `cea8c343...` / DOWN `dd16a5ad...`），静态门禁测试 7/7。
- 全部测试文件随源码保留在 `apps/api/src/**/*.test.ts`，可独立复跑。
- 本轮未删除任何历史备份；按 POLICY-004 增量同步本报告与映射/目录文档到 CURRENT（不新建完整备份）。
