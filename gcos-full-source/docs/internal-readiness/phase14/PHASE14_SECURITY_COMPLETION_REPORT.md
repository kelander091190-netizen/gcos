# Phase 14 安全完成报告

任务：GCOS Phase 14 P1-D（SEC-04：MFA 恢复请求租户隔离）
边界：不改 PAY-SM、Checkout、Refund R2、FeeLine、Financial Ledger 冻结语义；不改冻结 Guard；不启用商业 MFA enforce；不接真实 Provider/资金/身份资料。

## 1. 问题

Phase 13 缺口 SEC-04：`mfa_recovery_request` 表无 tenant_id，平台复核依赖应用层约束但数据层缺少租户隔离，跨租户读取缺少数据库级防线。

## 2. 实施

数据层（Migration 0041）：
- 新增 `mfa_recovery_request.tenant_id CHAR(26)`，从 `membership` 回填（app_user 无 tenant_id 列），NOT NULL + FK(tenant) + 索引。
- `ENABLE` + `FORCE` RLS，策略 `tenant_id = gcos_tenant_id() OR app.platform_context='1'`；平台复核仅用服务端设置的 `app.platform_context`，从不接受客户端 tenantId。
- 新增 DEFINER 函数 `gcos_user_primary_tenant_id(p_user_id)`：因 MFA 恢复发生在无租户会话（设备丢失），应用角色无法在 RLS 下读 membership；该函数以 owner 身份读 membership，仅返回确定性主租户 id；`REVOKE FROM PUBLIC` + `GRANT TO gcos_app`。
- Down 脚本完整回滚（含 `NO FORCE ROW LEVEL SECURITY`），经 Up→Down→Up 验证 before==after_down。

应用层（`account-security.service.ts`）：
- `requestMfaRecovery()`、`completeMfaRecovery()` 的 tenant 派生从错误的 `app_user.tenant_id`（该列不存在）改为 `gcos_user_primary_tenant_id()`。
- `reviewMfaRecovery()` 保持 `app.platform_context='1'` 服务端设置。

## 3. 验证证据

| 检查 | 结果 | 证据 |
|---|---|---|
| 0040/0041 Up→Down→Up | PASS | `runtime/P14_MIGRATION_40_41_LIFECYCLE.evidence.json`（before=after_down=`false\|0\|0\|false\|falsefalse`） |
| 回填正确性 | 53/53 匹配，0 NULL | XT-04 |
| RLS 无上下文读 | 0 行（默认拒绝） | XT-01 |
| RLS platform_context 读 | 53 行 | XT-02 |
| RLS 错误租户读 | 0 行（无跨租户泄漏） | XT-03 |
| DEFINER helper 权限 | gcos_app=true，PUBLIC=false；未知用户返回 NULL | XT-05 |
| 冻结 Guard 哈希 | session `ae4ce7cd…`/platform `1f2cf6c2…` 未变 | 本轮 sha256 核验 |
| PAY-SM 哈希 | `b2eb4b06…` 未变 | 本轮 sha256 核验 |
| M0 baseline | 21/21 PASS | `verify-baseline.mjs` |
| 敏感信息扫描 | 0 hit（无硬编码密码/密钥） | 本轮扫描（TOTP secret 为运行时变量，非硬编码） |

跨租户负向证据文件：`runtime/P14_MFA_RECOVERY_CROSS_TENANT.evidence.json`。

## 4. 保留边界

- 商业化 MFA enforce 仍未授权（APP_INTERCEPTOR 内部 shadow 不变）。
- 真实邮件/短信发送、真实身份复核仍未授权；MFA 恢复的 `delivery` 仍为 LOCAL_DELIVERED。
- multiple-membership 用户取确定性主租户（created_at, tenant_id 排序），代码库无多重成员关系，回填 53/53 一致。
- authenticated 浏览器 E2E 未做（见 `PHASE14_AUTHENTICATED_E2E_REPORT.md`）。

## 5. 判定
`PHASE14_SECURITY: PASS`（MFA 恢复请求数据层租户隔离闭合，跨租户负向测试通过，冻结边界未破）。
`COMMERCIAL_RELEASE: NOT_READY`。
