# Phase 23 差距登记册

## G-01 B-02 退款申请 BLOCKED

按冻结 `reason + amount` 契约提交后返回 500；缺 `gcos_buyer_order_resolve_internal`。依赖 Migration 0043，未授权执行。不得手工建函数绕过。

## G-02 B-03 权威履约 BLOCKED

合法 Buyer Session 查询返回 500；缺 `gcos_buyer_fulfillment_view`。依赖 Migration 0043，未授权执行。

## G-03 Migration 依赖缺口

0028、0042、0043 在 Registry/Current/Attempt 三表均无记录；`identity_entity` 不存在。需独立 Migration 执行申请与完整依赖闭包复核。

## G-04 团队邀请持久化缺口

无 invitation 持久化表；当前为进程内 Map；重启后不保证存在。默认通知 SUPPRESSED，真实邮件 NOOP。

## G-05 财务审批/期间锁定缺口

只有 `evaluateApproval()` 与 `transitionPeriod()` 纯领域函数；无 HTTP 工作流、无审批/期间表、无并发持久化。

## G-06 ClamAV 实际扫描 BLOCKED

无 ClamAV/MinIO/Worker 容器运行证据；`scan_result=0`、`worker_task=0`。不得用单测冒充真实扫描。

## G-07 Ops Ticket/Dispute 完整链未验证

路由与表存在，未完成创建到关闭的三端联动 E2E。

## G-08 B-05/M-14 身份绑定未完整验证

Buyer Session 与 cart recover PASS；跨设备 Claim、正式账号绑定、重复/并发 Claim 与审计未全链验证。

## G-09 默认运行模式仍多为 memory

OPS、AccountLifecycle、Fulfillment、MerchantEntityBinding 默认 memory；未在线 cutover。

## G-10 错误分类 GAP

B-02/B-03 缺依赖时返回可重试 `INTERNAL_ERROR`；应收敛为明确依赖错误码，但本阶段不改冻结语义。

## G-11 Web 构建期上游绑定

`pnpm build` 不带 `API_UPSTREAM` 时生成的 Web 产物会默认代理到 3001，浏览器公开目录失败；已用明确 `API_UPSTREAM` 重建解决。发布 SOP 必须记录该构建参数。
