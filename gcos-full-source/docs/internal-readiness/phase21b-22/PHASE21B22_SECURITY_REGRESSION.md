# Phase 21B+22 安全回归报告

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`SECURITY_REGRESSION: PASS`

## 冻结边界与既有安全回归
- 三哈希未变：PAY-SM `b2eb4b06…`、session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`（实施前后一致）。
- 全量 API 1004 passed / 0 failed 包含既有安全回归（CSRF/RateLimit/MFA/Ops 权限/退款 tenant 校验/敏感扫描等）全部通过。
- 新增安全相关测试：团队 DTO 白名单防伪造（tenantId/role/invitedBy 不可注入）、RBAC 矩阵 least-privilege、OWNER 保护、邀请 fail-closed；审计条件查询 fail-closed；审批 self-approval 禁止；模板投影不含 tenant_id。

## 新增代码的权限模型
- 团队所有端点 tenant/actor 仅来自 SessionGuard 的 `req.auth`；写操作需 MEMBER_MANAGE（权威矩阵 OWNER-only），service 层二次 assertOwner。
- 平台审计过滤不绕过冻结 DEFINER 的 `gcos_platform_require(token,'platform:audit:read')`。
- 运行态验证：未授权团队访问 401、未授权审计访问 401、授予 OWNER 角色 400。

## 敏感信息
新增源码敏感模式扫描 0 hit；虚构邮箱仅 `@example.test`；无真实 Provider 凭证/真实资金/真实身份资料/生产邮件配置进入代码或报告。
