# GCOS 内部平台集中实施第一批 — 内部执行映射

任务：`GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-1-IMPLEMENTATION-001`　性质：只读检查后集中实施
基线：`GCOS_BACKUP_20261206_015053`（CURRENT 指针一致；工作区关键源码哈希与备份 SAME，无更新未备份成果）

## 0. 基线核对结论（实施前实测，未假定旧状态）

| 核对项 | 结果 |
|---|---|
| CURRENT 指针 | `GCOS_BACKUP_20261206_015053`，note=审计五交付物 |
| 工作区 vs CURRENT 源码（auth.service/identity.service/ops.dispute/main/login 页） | 5/5 SAME（哈希一致） |
| PRD v2.2 | DOCX `771f4cd7...` + MD `33172ba5...`，与审计基线一致 |
| 完成矩阵 | `docs/prd-audit/GCOS-PRD-FULL-COMPLETION-MATRIX.md` 136 条 + 附录 28 项 |
| AUTH 旧状态 | 审计 A1/B0/C3/E4；实施前复核：AUTH-003 客体部分达标，邮箱验证/MFA/密码重置确为 0 符号 |
| ONB 旧状态 | 审计 A0/B1/C4；实施前复核：`identity.module.ts` 已默认 `PostgresIdentityRepository`（历史 F-05 脱节已修复），但 0028 未注册 |
| SEC 旧状态 | 审计 A0/B7；实施前复核：7 项均有源码/测试痕迹，缺 A 级验收；CSRF 仅 buyer 域 |

**结论**：旧状态基本成立但有两点更新——(1) ONB 身份 PG 持久化已默认接线；(2) 部分 B 类的运行态仍未验证。以本映射为准。

## 1. AUTH 域（8 项）

| ID | 审计状态 | 现有证据 | 实际缺口 | 实施方案 | 可安全完成 |
|---|---|---|---|---|---|
| AUTH-001 | C | register() 建 user+tenant+membership+session 单事务；scrypt；normalizeEmail；冲突不暴露 | 未记录 TOS/隐私版本、时间、语言；注册即用（依赖邮箱验证） | 补 `consent_version/language/at` 字段（migration 0030）；注册写 consent；与邮箱验证联动 | 是（内部） |
| AUTH-002 | E | 全局 grep 邮箱验证符号=0 | 无一次性令牌、无过期/单次、无限流、DB 无哈希 | 新建 `email_verification` 表 + token 高熵哈希 + 过期/单次 + 复用 rate-limit guard + 内部 mock 投递（不发真实邮件） | 是（内部骨架），真实邮件 F |
| AUTH-003 | C→目标A | login/logout/me + rate-limit + Cookie Secure/HttpOnly/SameSite + 7d 绝对寿命 | 无 refresh 轮换/重用检测、无全设备登出、无闲置超时、无强制撤销入口 | 扩展 session 表字段（last_seen/rotated/replaced_by）+ refresh 端点 + revokeAll + SessionGuard 闲置校验 | 是（内部） |
| AUTH-004 | E | grep mfa/2fa/twoFactor=0 | 无 TOTP/恢复码/强制 MFA 门禁 | 自建 TOTP（node:crypto HMAC-SHA1，RFC6238）+ mfa_enrollment 表 + 恢复码一次性哈希 + PlatformGuard 强制位 | 是（内部实现，不接真实身份服务） |
| AUTH-005 | E | grep resetPassword=0 | 无重置令牌、无会话撤销、无原邮箱通知 | password_reset 表 + 令牌哈希 + 短时单次 + 成功后 revokeAll + mock 通知 | 是（内部骨架），真实邮件 F |
| AUTH-006 | C | me() 读资料；merchant PATCH profile | 无联系邮箱变更验证流程、无 actor/time/field 审计 | profile 更新写 audit + 邮箱变更走验证令牌（复用 AUTH-002） | 是（内部） |
| AUTH-007 | C | tenant.status + platform users/:id/status + SessionGuard 检查 tenant_status | app_user 无 locked/unlock/申诉状态；无锁定审计 | app_user 加 locked_until/failed_attempts + 登录失败锁定 + 平台解除 + 审计表 | 是（内部） |
| AUTH-008 | E（P1） | identity 有 requestIdentityExport（NOT_SUPPORTED） | 无买家/商户数据导出与关闭请求 | 本批不做（P1，且需法务保留规则决策）→ 保持 E，列入第二批 | 否（需决策，P1） |

## 2. ONB 域（5 项）

| ID | 审计状态 | 现有证据 | 实际缺口 | 实施方案 | 可安全完成 |
|---|---|---|---|---|---|
| ONB-001 | C | merchant_profile 表 + PATCH profile + identity entity/person 关系 | 字段按国家配置未硬编码；公开/敏感分离；草稿校验不完整 | 补 merchant_onboarding_profile（draft/submitted 状态 + 敏感字段分离 + 提交校验）；复用 0028 identity 结构 | 是（内部） |
| ONB-002 | B | platform-operations merchant-reviews/decide + 0026 merchant_review + identity case 状态机 | 状态变更 evidence/version 审计链不完整；运行态 PG16 未验证 | 补 review 事件表 + actor/reason/evidence/version 必填校验；隔离 PG16 验证 | 是（内部），运行态隔离验证 |
| ONB-003 | C | merchant-kyb status + provider_verification=NOT_PERFORMED 字段 | 无独立 provider onboarding 状态对象（not_started…enabled…unknown）；无 "未 enabled 不发 Intent" 闸门 | 新建 provider_onboarding_status 表/服务 + 展示来源/更新时间 + 支付资格闸门接入（保持 Mock 语义） | 是（内部状态模型，真实 Provider F） |
| ONB-004 | C | product.category 字段；无准入规则 | 类别 allowed/restricted/review_required/prohibited 未建模；政策版本未关联订单快照 | 新建 category_policy 表 + 发布/结账前校验 + fail-closed（禁止类别不能发布/结账） | 是（内部） |
| ONB-005 | C（P1） | identity appealDecision + platform review | 重大变更冻结 live payment 联动不完整；复审人分离校验弱 | 补 appeal 表 + 不同审核人校验 + 冻结标记；与商户能力限制联动 | 是（内部） |

## 3. SEC 域（7 项）— 优先补验证与真实缺口，不无理由重写

| ID | 审计状态 | 现有证据 | 真实缺口（本批处理） | 实施方案 | 可安全完成 |
|---|---|---|---|---|---|
| SEC-001 | B | AGENTS.md 规则、deployment-environment、安全扫描、CI secret scan | 无机器强制 SDL 门禁；无安全缺陷 severity/owner/due 登记册 | 补 security-findings 登记（本审计报告已有雏形）+ SDL 静态门禁测试 | 是（治理+测试） |
| SEC-002 | B | PlatformGuard/BuyerSessionGuard/CSRF(buyer)/SessionGuard RLS | 平台/商户写路径无 CSRF；管理员/财务强制 MFA 未接；异常登录检测缺 | 平台/商户写路径 double-submit CSRF guard；MFA 强制位接 AUTH-004；异常登录事件 | 是（内部），Provider 回查 F |
| SEC-003 | B | 参数化查询、DTO 校验、React 转义、限流、安全扫描无跨源 fetch | 安全 headers/CSP 未系统验证；SSRF 无专门测试 | 补安全 headers/CSP 静态门禁 + SSRF/注入负向测试；网络分区为部署项 | 是（内部测试），部署 F |
| SEC-004 | B | scrypt、env 密钥、identity 加密文档存储、无硬编码密钥 | PII/KYC 加密分级抽查；密钥轮换流程未落地 | 补敏感字段静态扫描 + 密钥轮换流程文档与 fail-closed 检查 | 是（内部），Provider 密钥 F |
| SEC-005 | B | platform_audit_log、request-id、identity_access_audit | 审计字段完整性（actor/action/entity/result/reason）与禁记字段验证不足 | 补审计字段完整性测试 + 高风险事件清单抽样 | 是（内部），SIEM F |
| SEC-006 | B | identity 数据留存表、删除请求、隐私告知静态页 | 无数据目录（purpose/legal basis/retention/recipient）；导出 NOT_SUPPORTED | 补数据目录文档 + 隐私请求状态机骨架（导出仍标 NOT_SUPPORTED） | 部分（目录可，导出需决策） |
| SEC-007 | B | buyer risk_state、platform risk、退款索引 | 无独立欺诈/撞库检测规则、无风险案件 | 复用 AUTH 登录失败锁定 + 补滥用检测规则骨架（内部模拟） | 是（内部骨架） |

## 4. 跨模块集成检查清单（任务第四节要求）

| 检查项 | 现状 | 本批措施 |
|---|---|---|
| AUTH→TEN→ONB | register 建 tenant+membership 原子；onboarding 独立 profile | 补 onboarding 能力闸门，未审核通过不启用受限能力 |
| ONB→Merchant/Membership | merchant_profile + membership 已接 | onboarding 状态与 merchant 展示联动 |
| AUTH→RBAC→API | SessionGuard + PlatformGuard + 权限位 | 强制 MFA 位 + CSRF guard 覆盖写路径 |
| ONB→KYC/KYB→能力限制 | identity 状态存在；能力闸门弱 | provider enabled + GCOS approved 双闸门（fail-closed） |
| SEC→敏感读写 | RLS + 权限位 | 审计覆盖 + 负向测试 |
| 身份文件→FILE | EncryptedIdentityDocumentStore + 0028 identity_encrypted_object | 访问审计 + 跨商户负向测试 |

## 5. 授权边界与决策请求（集中列出）

**可直接推进（既有授权内）**：AUTH-001/002/003/004/005/006/007 内部骨架；ONB-001~005 内部骨架与能力闸门；SEC-001~007 验证与真实缺口。全部 Mock/内部模拟，不接真实 Provider、不真实 KYC/KYB、不碰真实资金、不改冻结语义。

**需创始人决策（本批不擅自做，列入决策请求）**：
1. AUTH-008 数据导出/关闭的法定保留规则与执行边界（P1）。
2. 新 migration 0030 的 FILE CREATION ONLY 授权：本批只创建 SQL 文件 + 隔离 PG16 验证 Up/Down，不注册权威 V2 registry、不执行生产。
3. 真实邮件/短信 transport、真实 Provider onboarding/KYC、真实资金：全部保持阻断。

## 6. 实施顺序（避免重复改同一模块）

1. Migration 0030（AUTH 新表 + app_user 字段 + ONB/SEC 登记表）— 一次写好 FILE CREATION ONLY。
2. AUTH 模块集中改（crypto/email-verification/mfa/password-reset/session/security-event/service/controller/dto + 测试）— 一次集中。
3. ONB 模块集中改（merchant onboarding + provider status + category policy + appeal + 测试）— 一次集中。
4. SEC 集中改（CSRF guard 平台/商户 + MFA 强制位 + 审计/安全测试）— 一次集中。
5. 统一 typecheck/lint/build/test + 隔离 PG16 migration 验证 + 权限/隔离负向测试。
6. 集中修复 + 复验 + 报告。
