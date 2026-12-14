# 工作流 C：平台运营与风险争议

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`WORKSTREAM_C: PASS_WITH_GAPS`

## 真实实施
- 新增 `apps/api/src/platform/platform-audit-query.service.ts`：在冻结 SECURITY DEFINER 函数 `gcos_platform_audit_list(token, limit)` 返回的行集上做服务端有界条件查询（actionType/targetType/actorRole/result/targetId/from/to）。关键设计：
  - 不直接 SELECT `platform_audit_log`，不放宽函数权限。
  - 先以最大有界窗口 500 取权威行，再过滤、按请求 limit（clamp 1..500）截断，避免条件查询被前置截断饿死。
  - 非法时间窗/非法 result 值 fail-closed 返回空集，而非静默放宽。
  - 保持权威 append-only 顺序（created_at DESC）。
- `platform.controller.ts` 的 GET /platform/audit 接入过滤参数；`platform.module.ts` 注册服务。
- 新增 `apps/api/src/platform/platform-risk-policy.ts`：确定性风险评分（按租户聚合权重→分级）与 SLA 升级（按严重级别 8/24/48/72h，绝对起点 openedAt，终态停止时钟，坏时间戳 fail-closed）。纯领域、无 I/O、不改 ticket/dispute，仅产出咨询判定供运营商通过既有权限命令处置。
- Ops Ticket/Dispute：现有 `ops.ticket.service.ts` / `ops.dispute.service.ts`（create/respond/resolve/close 等完整状态机）复核存在，本阶段不重复实现。

## 修改文件
apps/api/src/platform/{platform-audit-query.service.ts,platform-risk-policy.ts,platform-audit-risk.test.ts,platform.controller.ts,platform.module.ts}

## 执行命令与结果
- `pnpm exec vitest run src/platform/platform-audit-risk.test.ts` → 8 passed（过滤/时间窗/fail-closed/limit clamp + 风险聚合/SLA  breach/终态）
- 真实 E2E：平台审计路由挂载、未授权 401、平台管理员登录 201、已授权查询 200（详见运行态证据）。

## 缺口（如实）
- 隔离库 `platform_audit_log` 当前为空，条件过滤正确性由 8 项单元测试覆盖；运行态验证的是路由/鉴权/空集行为。
- 风险评分与 SLA 为咨询性纯判定，未接 Ops Ticket/Dispute 的自动升级写路径（需运营口径授权）。
