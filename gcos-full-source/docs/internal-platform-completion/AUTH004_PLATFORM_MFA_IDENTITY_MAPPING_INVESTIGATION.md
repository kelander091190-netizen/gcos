# AUTH-004 平台强制 MFA 身份映射调查报告

任务编号：`GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2-IMPLEMENTATION-001`（P3.2/P3.3）
性质：**只读调查 + 方案建议**。本批**不选定方案、不启用强制 MFA、不改任何身份表或认证入口**。
基线：工作区 `GCOS_WORKSPACE_20261127`（对应 `GCOS_BACKUP_20261206_155607` 之后的第一批成果）。

---

## 1. 当前数据关系（源码与迁移证据）

| 实体 | 定义 | 主键/外键 | 认证域 | 证据 |
|---|---|---|---|---|
| `app_user` | 0001 | `id CHAR(26) PK` | 商户/通用身份根 | `infrastructure/db/0001_auth_tenant.sql:24` |
| `app_session` | 0001 | `user_id → app_user.id` | 商户会话（gcos_session） | 0001:32 |
| `platform_role` | 0007 | `user_id PK, FK → app_user.id` | 平台角色（GLOBAL，无 RLS） | `0007_platform_admin.sql:37` |
| `platform_session` | 0007 | `user_id FK → app_user.id` | 平台会话（独立 cookie） | 0007:53 |
| `platform_audit_log` | 0007 | append-only | 平台审计 | 0007:69 |
| `mfa_enrollment` | 0030（FILE CREATION ONLY） | `user_id UNIQUE, FK → app_user.id` | TOTP MFA | `0030_auth_onboarding_security.sql` |

**核心结论**：平台身份并非独立表。`platform_role.user_id` 与 `platform_session.user_id` 均为 `REFERENCES app_user(id)`，与 `mfa_enrollment.user_id` 指向**同一身份根**。因此"platform_user 与 app_user 的映射"在当前 schema 下不是两张表之间的关联，而是**同一 `app_user.id` 上的三个角色/凭据切面**。不存在 1:N 或多身份合并问题。

平台角色枚举（0007）：`PLATFORM_OWNER / PLATFORM_ADMIN / PLATFORM_SUPPORT / PLATFORM_VIEWER`，独立于商户 `membership_role`。
权限位由 DB 函数 `gcos_platform_role_for_user` 返回，不经客户端 claim。

## 2. 现有认证入口

| 入口 | 凭据 | 解析方式 | 代码 |
|---|---|---|---|
| 商户会话 | `gcos_session` cookie（HttpOnly/SameSite=Lax/Secure） | `SessionGuard` → `app_session` token 摘要 | `apps/api/src/auth/session.guard.ts` |
| 平台会话 | `gcos_platform_session` cookie（独立域） | `PlatformGuard` → SECURITY DEFINER `gcos_platform_resolve_session(token_hash)` | `apps/api/src/platform/platform.guard.ts:44` |
| 平台登录 | 邮箱+密码 → 平台 cookie | `PlatformAuthController` / `PlatformService` | `platform-auth.controller.ts` |
| MFA enroll/confirm/verify | 会话内 | `AccountSecurityService`（TOTP + 恢复码） | `account-security.service.ts` |

隔离性：平台 cookie 不能认证商户，反之亦然（0007 注释明确）；MFA 服务目前只对商户 `SessionGuard` 暴露端点，**平台守卫路径完全未接入 MFA**。

## 3. 可能的映射方案（不选定）

### 方案 A：直接复用 `app_user.id`（零新表）
- 强制 MFA 检查：`PlatformGuard.canActivate` 内以 `req.platform.userId`（即 `app_user.id`）查 `mfa_enrollment.enabled`。
- 未启用 → 拒绝平台敏感操作并返回专用错误码，前端引导至 MFA enroll。
- 优点：与现有 FK 完全一致；无数据迁移；`mfa_enrollment` 已按 `user_id UNIQUE` 建模。
- 风险：平台与商户共享一个 MFA 因子——商户侧启用 MFA 即自动满足平台侧（若平台希望"独立第二因子"则不满足）；`mfa_enrollment` 目前仍是 0030 FILE CREATION ONLY，未在任何库执行。
- 迁移影响：无 schema 变更；仅守卫逻辑与错误码、前端引导。

### 方案 B：平台专用 MFA 域（新表 `platform_mfa_enrollment`）
- 新增平台独立 MFA 表，键 `user_id → app_user.id`，但因子独立。
- 优点：平台与商户因子隔离，满足更高安全分级。
- 风险：新增 migration（需授权 + 隔离 PG16 验证）；同一人管理两套 TOTP，运营复杂；0030 与 0007 的失败关闭语义需重新对齐。
- 迁移影响：新 migration + adapter + DI 接线 + 双端点。

### 方案 C：角色阈值 + 共享因子（方案 A 的变体）
- 仅 `PLATFORM_OWNER / PLATFORM_ADMIN`（或有敏感权限位者）强制，VIEWER/SUPPORT 可选。
- 优点：按风险分级，落地阻力小。
- 风险：阈值定义需产品/安全确认；枚举冻结在 0007，改角色枚举需改冻结迁移（禁止）。
- 迁移影响：无 schema 变更；阈值配置来源需决策（环境变量 / 平台设置表）。

## 4. 推荐方案（建议，非决定）

**建议方案 A（直接复用 `app_user.id`），并对高权限角色叠加方案 C 的阈值思路**——理由：
1. 与现有 FK 关系零冲突，无数据迁移，风险最低；
2. 0030 已按 `user_id UNIQUE` 建模，天然支持"一人一因子";
3. 平台/商户共享因子在 INTERNAL_SIMULATION 阶段可接受；若未来需要因子隔离，可在不破坏 `app_user.id` 主键的前提下演进到方案 B。

**但该推荐不得在本批执行**：需创始人先确认"平台与商户是否允许共享 MFA 因子"这一安全策略问题，再单独授权实施。

## 5. 前置依赖与阻断

- 0030 尚未在任何库执行（FILE CREATION ONLY）；`mfa_enrollment` 表不存在于运行态 → 方案 A 的守卫检查在 0030 执行前无法工作。
- 平台强制 MFA 会改变现有平台登录/审核流程，需前端引导与回归测试（第二批 P3.4 明确禁止启用）。
- 决策请求：共享 vs 独立因子（A vs B）、强制范围（全员 vs 高权限角色）。

## 6. 结论

```text
INVESTIGATION_STATUS: COMPLETE_AND_ACCEPTED（只读调查范围）
IDENTITY_RELATIONSHIP: platform_role.user_id / platform_session.user_id / mfa_enrollment.user_id
                       ALL reference app_user.id — single identity root (1:1)
RECOMMENDATION: 方案 A（复用 app_user.id）+ 高权限阈值；不选定、不启用
MFA_ENFORCEMENT_ENABLED: NO
SCHEMA_OR_AUTH_ENTRY_CHANGED: NO
```
