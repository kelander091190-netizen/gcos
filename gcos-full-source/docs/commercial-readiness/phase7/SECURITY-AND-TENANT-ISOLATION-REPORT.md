# Phase 7 — 安全与租户隔离报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001` / Workstream D

## 结论
`SECURITY: PASS`

## PG16 安全回归（17 步 PASS）
脚本 `runtime/P7_D_SECURITY_REGRESSION_PG16.py`，证据 `P7_D_SECURITY_REGRESSION_PG16.evidence.json`。
- S1：生命周期表 FORCE RLS 开启；Ops 业务表无 RLS（buyer 行无 tenant_id，按 buyer_ref+scope 约束）。
- S2：gcos_app 无 DELETE/TRUNCATE/ALTER/DROP 授权；DELETE ops_dispute 被拒。
- S3：gcos_app 无 BYPASSRLS/SUPERUSER/CREATEDB/CREATEROLE。
- S4：outbox 无直接 UPDATE 授权（claim/mark 仅 DEFINER）。
- S5：跨租户生命周期 SELECT 被 FORCE RLS 阻断（0 行）。
- S6：审计表 append-only（UPDATE 被拒，INSERT 允许）。
- S7：SQL 注入样式载荷作为惰性数据落库，原样存回，ops_dispute 表完好。
- S8：平台上下文需显式服务端 GUC；无 http_header 类 GUC 依赖函数。
- S9：0030 mfa_enrollment、0031 claim 函数完好。
- S10：0032 未新增 SECURITY DEFINER 函数。

## 冻结边界
- `apps/api/src/auth/session.guard.ts` SHA-256 `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- `apps/api/src/platform/platform.guard.ts` SHA-256 `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- 2/2 与 Phase 6 基线一致；未改 0006/0013/0014/finalize 签名/intent 白名单。
- 付费状态机 `payment-state-machine.ts` 未改。

## 敏感信息与日志
- 对新改源码 + 运行态脚本做凭据扫描：无硬编码密码/密钥/token（测试专用加密密钥仅在运行时 env 注入，不落源码）。
- 导出哈希 / TOTP secret / 恢复码明文均不进入 API 视图或日志审计。

## 浏览器 E2E
`runtime/P7_BROWSER_SMOKE.json`：首页（zh）、语言切换（en）、隐私政策、帮助中心全部 PASS，`console_errors: []`。Phase 7 未改前端代码，E2E 用于确认无回归。

## 未关闭
- 动态 API 驱动的端到端资金/Provider 流程不属本授权，未执行。
- 真实 rate-limit 分布式状态、CSRF 跨站场景沿用 Phase 6 验收，本阶段未重复。
