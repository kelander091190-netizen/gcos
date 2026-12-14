# GCOS-PHASE4-AUTH-ONB-REMAINING-GAP-REPORT-001

任务：`GCOS-PHASE4-INTERNAL-P0-READINESS-CLOSURE-IMPLEMENTATION-001` / P0-E  
状态：**AUDIT_AND_DESIGN_COMPLETE**  
性质：只读核查 + 技术设计；**未修改身份/准入源码，未接真实 KYC/KYB，未处理真实身份证件**

## 1. 现有能力核查

### AUTH

| ID | 现有能力 | 剩余缺口 | 主状态 |
|---|---|---|---|
| AUTH-002 | `account-security.service.ts` 的 `issueEmailVerification()` / `verifyEmail()`，摘要存储、一次性、有效期与审计 | 真实邮件投递未接；滥用防护运行态未独立验收 | B |
| AUTH-003 | `auth.service.ts` login/logout/me，`session.guard.ts` 服务端 session、membership 复核、过期/撤销、Cookie 安全属性 | refresh rotation、token reuse detection、闲置超时未实现 | B |
| AUTH-004 | `beginMfaEnrollment()` / `confirmMfa()` / `verifyMfaFactor()`，RFC6238 TOTP、AES-256-GCM、恢复码 | 平台强制 MFA 门禁未接线；platform_user↔app_user 映射需创始人决策 | B |
| AUTH-005 | `issuePasswordReset()` / `resetPassword()`，摘要令牌、有效期、一次性、成功后撤销会话 | 真实邮件投递未接 | B |
| AUTH-007 | `isLocked()` / `recordFailedLogin()` / `clearFailedLogin()` / `revokeAllSessions()`，5 次/15 分钟锁定与安全审计 | 用户可见限制状态说明与申诉入口不完整 | B |
| AUTH-008 | `identity.service.ts` 仅提供身份资料对象的删除/下载请求；`requestIdentityExport()` 返回 `NOT_SUPPORTED` 语义 | 完整数据导出、账户关闭、法律保留策略未实现 | E |

### ONB

| ID | 现有能力 | 剩余缺口 | 主状态 |
|---|---|---|---|
| ONB-001 | `OnboardingService.saveDraft()` / `submit()`，必填校验、公开/敏感分离（`sensitive_ref`） | 真实审核数据链与表单联动运行态不足 | B |
| ONB-002 | `review()` 状态白名单、reason 必填、事件记录；identity KYB/KYC 平台决策 API | PG16 运行态与真实审核数据未验证 | B |
| ONB-003 | `getProviderStatus()` / `recordProviderStatus()` / `assertCommercialCapability()`，8 态 display-only 与双闸门 | 真实 Provider onboarding 未接 | B |
| ONB-005 | `appeal()` 校验不同审核人，append-only 事件；identity `appealDecision()` | 运行态证据不足 | B |

未发现本阶段需要立即修复的内部代码缺陷；上述均属于未完成能力、外部依赖或创始人决策，不通过降低验收标准改变状态。

## 2. AUTH-008 技术设计建议（不实施）

1. **导出**：新增受控导出任务，范围包括 `app_user`、`tenant`、`membership`、`merchant_profile`、订单/退款/交付、身份对象元数据、审计事件；导出内容按 tenant 与 requester 双重授权，生成摘要与 manifest，结果放入受限对象存储，短时下载授权。
2. **账户关闭**：采用 `REQUESTED → VERIFIED → GRACE → CLOSED → RETAINED` 状态机；关闭前检查未结订单、争议、退款、财务观察、欠费与法律保留；不硬删主体，停用凭证并撤销全部 session。
3. **法律保留**：保留策略按财务/安全/争议/身份分别配置；命中保留时导出和关闭都进入人工审批队列，保留期届满后才允许不可逆删除。
4. **审计**：所有导出/关闭/保留变更写入 append-only 安全事件，包含 actor、request_id、范围摘要与决策依据引用。
5. **决策门槛**：保留年限、可导出字段、是否允许商户自助关闭、平台代关闭权限必须由创始人/法务决定，本阶段不代决。

## 3. 统一身份合规关系建议

- `app_user` 作为登录与 MFA 因子根；平台高权限身份是否共享 app_user MFA 因子需单独决策。
- `merchant_entity` / `identity_subject` 表示法律主体；`natural_person` 表示自然人。
- `person_relationship` 用类型区分 UBO、董事、法定代表人、授权代表，并保留起止时间、证据引用与审核状态。
- `kyc_case` / `kyb_submission` 只承载内部模拟状态与证据引用，不上传真实身份证件，不把模拟审核状态表述为真实 Provider 审核结果。
- Provider onboarding 状态继续 display-only；真实 Provider 合同未闭合前不得改变 capability gate。

## 4. AUTH-004 平台强制 MFA 建议方案（不启用）

- 方案 A：为 `platform_user` 建立独立 MFA enrollment，平台高权限操作只校验平台因子。
- 方案 B：要求 `platform_user` 与 `app_user` 显式绑定，共享同一 MFA 因子，并审计绑定关系。
- 方案 C：高敏操作使用 step-up 阈值，普通平台读操作不重复挑战。

推荐在创始人决策前保持现状：TOTP 能力存在，但不新增任何强制策略、不修改登录门禁、不自动生成身份映射。

## 5. 证据与边界

- 源码证据：`apps/api/src/auth/account-security.service.ts`、`auth.service.ts`、`session.guard.ts`、`merchant/onboarding.service.ts`、`identity/identity.service.ts`、`identity/identity-lifecycle.controller.ts`。
- 既有测试：Phase 1 AUTH/ONB/SEC 报告、全量 API 767 passed / 164 skipped。
- 本阶段未新增身份源码、未执行真实 KYC/KYB、未处理真实个人资料、未改变任何需求状态。

结论：现有能力已核查，AUTH-008 与统一身份合规设计已形成；实施仍受创始人决策与授权门槛约束。
