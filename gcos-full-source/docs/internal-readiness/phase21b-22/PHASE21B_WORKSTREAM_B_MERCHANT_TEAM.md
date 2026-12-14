# 工作流 B：商户团队与经营管理

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`WORKSTREAM_B: PASS_ISOLATED`

## 真实实施
`team_members` 此前是全库唯一明确 `NOT_IMPLEMENTED` 模块。本阶段实现完整商户团队自助管理：
- 领域/服务：`apps/api/src/merchant/merchant-team.service.ts`
  - 成员列表：从 RLS 保护的 `membership JOIN app_user` 真实读取，派生权限。
  - 邀请：仅 OWNER，目标账号必须已存在（不凭空创建身份）；令牌经 `deliverOneTimeToken('team_invitation')` 投递，默认 SUPPRESSED；进程内 fail-safe 存储（无真实邮件传输授权）。
  - 接受：服务端从 `app_user` 解析 email 匹配、token 哈希匹配，membership 在被调用方 RLS 作用域内插入；OWNER 不可经此路径创建。
  - 重发/取消/角色修改/移除：OWNER-only（controller guard + service 纵深防御）；OWNER 角色受保护；禁止自移除。
  - 权限矩阵：从权威 `MERCHANT_ROLE_PERMISSIONS` 派生；所有变更写 `merchant_permission_audit`（租户 RLS）。
- HTTP：`apps/api/src/merchant/merchant-team.controller.ts`（9 路由，tenant/actor 仅来自 SessionGuard）。
- DTO/错误码：`merchant-team.dto.ts`（whitelist/forbidNonWhitelisted 防伪造）、`api-error.ts` additive TEAM_* 码；`token-delivery.ts` additive `team_invitation` purpose。
- 前端：`apps/web/src/lib/team-api.ts`、`apps/web/src/app/dashboard/settings/team/page.tsx`、`merchant-shell.tsx` 导航解锁。
- Overview 模块状态：`merchant.service.ts` 中 team_members 由 NOT_IMPLEMENTED 更新为 INTERNAL_SIMULATION（如实）。

## 修改文件
apps/api/src/merchant/{merchant-team.dto.ts,merchant-team.service.ts,merchant-team.controller.ts,merchant-team.service.test.ts,merchant.module.ts,merchant.service.ts}、apps/api/src/auth/token-delivery.ts、apps/api/src/common/api-error.ts、apps/web/src/lib/team-api.ts、apps/web/src/app/dashboard/settings/team/page.tsx、apps/web/src/components/merchant-shell.tsx

## 执行命令与结果
- `pnpm exec vitest run src/merchant/merchant-team.service.test.ts` → 14 passed（DTO 白名单/RBAC 矩阵/OWNER 保护/邀请 fail-closed/成员投影）
- `pnpm typecheck` / `pnpm lint` / `pnpm format:check` / `pnpm build` → PASS
- 真实 E2E（隔离 PG16，虚构账号）：见 `PHASE21B22_RUNTIME_E2E.md`，9 路由挂载、401 fail-closed、注册 201、成员/权限 200、邀请 201 且 SUPPRESSED token=null、授予 OWNER 被 400 拦截。

## 缺口（如实）
- 邀请存储为进程内 fail-safe，服务重启后失效；无真实邮件/通知传输授权，非生产持久化——标记 INTERNAL_SIMULATION。
- 接受邀请完整浏览器 E2E 未执行：默认环境令牌 SUPPRESSED（正确 fail-closed）；接受逻辑由单元测试覆盖，需显式 LOCAL_DELIVERED opt-in 才能做端到端浏览器验证。
- 未改变 Membership 权威来源与 RBAC 矩阵语义；无 Git 仓库，按文件状态记录。
