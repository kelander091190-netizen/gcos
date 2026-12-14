# GCOS-PHASE5-AUTH-AND-DATA-LIFECYCLE-DECISIONS-001

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001` / D-4、D-5  
性质：AUTH-004 MFA 与 AUTH-008 数据权利/账户生命周期决策材料；不实施、不启用强制 MFA

## 1. AUTH-004 现状

| 角色类别 | 示例 | PRD 要求 | 当前实现 |
|---|---|---|---|
| 平台高权限 | OWNER/ADMIN、FINANCE、POLICY_APPROVER | 必须启用 MFA | TOTP 能力存在，强制门禁未接线 |
| 平台低权限 | SUPPORT、VIEWER | 未强制 | 无强制 |
| 商户高权限 | OWNER/ADMIN | 建议启用 MFA | 能力存在，未强制 |
| 商户低权限 | SUPPORT/VIEWER | 未强制 | 无强制 |

源码证据：`apps/api/src/auth/account-security.service.ts` 的 `beginMfaEnrollment()`、`confirmMfa()`、`verifyMfaFactor()`；TOTP/RFC6238、AES-256-GCM、恢复码；未接平台强制 gate。

## 2. 共享身份根 vs 共享 MFA 因子

- `app_user` 作为登录根，可同时承载平台与商户身份；这只是账号体系统一。
- 共享根身份**不必然意味着**共享 MFA 因子。
- 推荐：不自动共享因子；按场景/step-up 决定复验；审计绑定关系。

## 3. MFA 三种策略

| 策略 | 内容 | 优点 | 代价 |
|---|---|---|---|
| 最小安全 | 仅平台高权限强制 MFA；商户建议 | 摩擦最小，满足 PRD 平台硬要求 | 商户高权限账号风险仍在 |
| **推荐** | 平台高权限 + 商户 OWNER/ADMIN 强制；高风险操作 step-up；不默认共享因子 | 平衡安全与体验 | 需实现策略/恢复流程 |
| 严格 | 所有角色强制；所有敏感写 step-up；恢复双人审批 | 安全最高 | 支持成本和 onboarding 摩擦高 |

### 高风险操作清单

费用政策发布、国家开放、Provider live 开关、大额退款、权限提升、批量导出、永久删除、身份资料访问、密钥轮换。

### 设备变更与恢复

- 绑定：要求已认证会话 + 密码/TOTP 复验；恢复码一次显示。
- 设备丢失：身份复验 + 恢复码；无恢复码进入人工审批队列，禁止仅凭邮件重置。
- 重新绑定：撤销旧因子、旧恢复码，审计 actor/request id/时间。

## 4. AUTH-008 现状

- PRD AUTH-008：数据访问/导出/关闭；导出范围依权限；法定/财务/争议保留项不得一键抹除；商户关闭前检查未完成订单、账单、域名、文件和订阅。
- 当前 `identity.service.ts` 的 `requestIdentityExport()` 为 NOT_SUPPORTED 语义；`requestIdentityDelete()` 仅处理身份对象级删除；无完整账户关闭。
- 主状态 E NOT_IMPLEMENTED。

## 5. 账户生命周期状态机

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> EXPORT_REQUESTED: 请求导出
    EXPORT_REQUESTED --> ACTIVE: 短效导出完成
    ACTIVE --> CLOSURE_REQUESTED: 用户/平台发起关闭
    CLOSURE_REQUESTED --> VERIFIED: 身份与未结项核验
    VERIFIED --> GRACE: 进入宽限期
    GRACE --> CLOSED: 无保留
    GRACE --> RETAINED: 命中法定/财务/争议保留
    RETAINED --> PURGED_ELIGIBLE: 法务确认保留期届满
    CLOSED --> RETAINED
```

## 6. 数据分类与保留矩阵（期限待法务填写）

| 数据类 | 关闭后处理 | 是否可删除 | 是否可匿名化 | 保留依据 |
|---|---|---|---|---|
| app_user 基本身份 | 匿名化或受限保留 | 否/待法务 | 是/待法务 | 审计与账户关联 |
| Session / token hash | 立即撤销并清除 | 是 | 不适用 | 安全 |
| MFA enrollment / recovery code | 撤销并清除 | 是 | 不适用 | 安全 |
| MerchantProfile / KYB 摘要 | 保留必要事实，原件按 Provider 规则 | 待确认 | 部分 | KYB/AML |
| 订单 / 交付记录 | 保留 | 否 | 部分 | 合同/财务/消费者 |
| Ledger / 财务事件 | 保留 | 否 | 否 | 财务审计 |
| 争议 / 退款证据 | 保留 | 否 | 否 | 争议/法律 |
| 文件对象 | 按租户和交付状态处理 | 待确认 | 待确认 | 交付/隐私 |
| 审计日志 | append-only 保留 | 否 | 否 | 安全/合规 |
| 通知/工单 | 按保留策略 | 待确认 | 部分 | 运营/争议 |

**不得假设各国家法定保留期限。** 表中“待确认”必须由法务按 corridor 填写。

## 7. 删除与匿名化方案

- 删除：仅对无保留依据的个人数据执行，且需身份复验与审计。
- 匿名化：保留业务事实，断开用户标识与可重识别字段；是否足够满足请求需法务确认。
- 多租户边界：所有导出/关闭/删除均限定 tenant_id，禁止跨租户影响。
- 法律保留：命中后从 CLOSED 进入 RETAINED，任何删除任务必须 fail-closed。

## 8. 实施阶段建议

1. 创始人裁决 MFA 策略与 AUTH-008 生命周期。
2. 法务提供各 corridor 保留矩阵。
3. 授权后实现 MFA gate、step-up、恢复流程。
4. 授权后实现受控导出、关闭前检查、匿名化与 legal hold。
5. 以隔离 PG16 + 浏览器 E2E 验收，不接真实邮件/身份 Provider。

## 9. 风险

- 强制 MFA 影响 onboarding 转化；恢复流程过松会抵消 MFA。
- 匿名化残留可重识别风险；硬删除破坏财务与争议证据。
- 法定保留期限未确认前不得声称合规。
