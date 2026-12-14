# Phase 8 — 安全与租户隔离回归报告

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream F
证据：`runtime/regression/01-typecheck.log` … `06-baseline.log`、`runtime/P8_B_LIFECYCLE_RUNTIME.evidence.json`、`runtime/P8_API_RUNTIME_A8.log`
结论：`SECURITY: PASS_WITH_GAPS`

## 1. 负向 HTTP 检查（隔离 API）

| 检查 | 结果 | 说明 |
|---|---|---|
| `GET /merchant/account-lifecycle/current`（无会话） | 401 | 生命周期读受会话保护 |
| `GET /platform/account-lifecycle/x/y/legal-hold`（无平台会话） | 404/未授权 | 平台路由未对普通会话开放 |
| `GET /buyer/ops/disputes`（无 buyer 会话） | 401 | Buyer Ops 读受保护 |
| `POST /buyer/ops/tickets`（无 buyer 会话） | 401 | Buyer Ops 写受保护 |
| `POST /buyer/ops/tickets`（有 buyer 会话、无 CSRF token） | 403 | CSRF 闸门有效 |
| `POST platform legal-hold`（无平台会话） | 401 | 平台会话与普通商户会话不混用 |
| `POST /buyer/session` | 200 | 正向对照 |

Buyer Ops 写路径使用 `gcos_buyer_session` + `gcos_buyer_csrf` + `x-csrf-token` + 同源 Origin/Referer；平台路径使用 `gcos_platform_session`。普通 `/auth/login` 的 `gcos_session` 不能访问平台路由。

## 2. 租户隔离

- 生命周期商户 A 通过真实 API 迁移至 `CLOSED`，audit=5；商户 B 保持 `ACTIVE`，audit=0。只读 DB 证据显示两者状态与审计互不污染。
- PG 持久化路径使用 `app.tenant_id` 与 server-side-only `app.platform_context='1'`；`permanentDeleteAllowed=false` 在所有 API 返回中保持。
- Ops outbox 采用 Phase 4/6 已验证的 0031 安全模型：无 `tenant_id`、RLS false/false、`gcos_app` 仅 SELECT/INSERT、claim/mark 走 SECURITY DEFINER、`lease_owner` fencing。本阶段未削弱该模型。

## 3. 冻结边界

- `session.guard.ts` 哈希 `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`。
- `platform.guard.ts` 哈希 `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`。
- 2/2 与 Phase 7 基线匹配。PAY-SM、退款/结算/Ledger/Checkout、0030/0031/0032 业务语义未改。

## 4. 敏感信息扫描

对 Phase 8 交付目录与运行证据执行敏感信息扫描：`0 hits`。运行证据中存在 TOTP secret、恢复码与 session token 等业务测试数据（均由隔离 API 当场生成，属于一次性 Mock 凭据），未输出生产密钥、Provider 凭据或真实身份资料；这些值仅作为运行证据留存于隔离文档。报告中不重复列出具体值。

## 5. 缺口

1. 平台 legal-hold 控制器要求 `platform:account:legal-hold`，但 `gcos_platform_role_permissions()` 未授予任何平台角色，真实 API 返回 403（`W-P8-001`）。
2. 恢复码生成字符集与 `MfaCodeDto` / 生命周期 DTO 校验模式不一致，设备丢失恢复 API 未就绪（`W-P8-002`）。
3. 5 项进程级故障注入未执行，见 `OUTBOX-FAULT-INJECTION-REPORT.md`（`W-P8-003`～`W-P8-007`）。
4. Ops 列表接口在 guest buyer 会话下返回空数组，与 DB 行数不一致，需产品化复核（`W-P8-008`）。
5. `verify:baseline` 因缺少 `GCOS_M0_BASELINE_MANIFEST.md` 无法作为自动化门禁执行（`W-P8-009`）。

## 6. 结论

```text
NEGATIVE_HTTP_CHECKS: PASS
TENANT_ISOLATION: PASS
FROZEN_GUARDS: PASS (2/2 manual hash match)
SENSITIVE_SCAN: PASS (0 hits)
SECURITY: PASS_WITH_GAPS
```
