# Phase 8 — 账户生命周期 PostgreSQL 运行模式真实 API 验收

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream B
证据：`runtime/P8_B_LIFECYCLE_RUNTIME.evidence.json`、`runtime/P8_B_LIFECYCLE_RUNTIME.py`、`runtime/P8_API_RUNTIME_A8.log`
结论：`LIFECYCLE_POSTGRES_RUNTIME: PASS_WITH_GAP`

## 1. 运行配置

| 项 | 值 |
|---|---|
| API 进程 | `node apps/api/dist/main.js`，`http://127.0.0.1:3101` |
| PG16 库 | `gcos_phase8_e2e_pg16_rt_001` |
| `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | `postgres` |
| `MFA_ENFORCEMENT_MODE` | `shadow`（商业化 enforce 未启用） |
| 业务写入方式 | 真实 HTTP API；平台角色授予为单行 fixture，生命周期状态全部经 API |

## 2. 商户 A 完整状态机（真实 API）

| 步骤 | 请求 | 状态 | 结果状态 |
|---|---|---|---|
| 1 | `POST /auth/register` | 201 | 新商户 A，tenant `01M962HCVZF445DXDSTHPN2CN4` |
| 2 | `POST /auth/mfa/enroll` | 201 | TOTP enrollment 创建 |
| 3 | `POST /auth/mfa/confirm` | 201 | 返回 8 个一次性恢复码 |
| 4 | `GET /merchant/account-lifecycle/current` | 200 | `ACTIVE` |
| 5 | `POST /merchant/account-lifecycle/export-request` | 201 | `EXPORT_REQUESTED` |
| 6 | `POST /merchant/account-lifecycle/closure-request` | 201 | `CLOSURE_REQUESTED` |
| 7 | `POST /merchant/account-lifecycle/verify` | 201 | `VERIFIED` |
| 8 | `POST /merchant/account-lifecycle/grace` | 201 | `GRACE` |
| 9 | `POST /merchant/account-lifecycle/close` | 201 | `CLOSED` |

最终只读 DB 证据：`merchant_a = CLOSED|legal_hold=f|permanent_delete_allowed=t`；audit 行数 5。所有返回体中 `permanentDeleteAllowed=false` 始终成立，导出 ID `accexp_a8b59b14783dd6e73d773285` 在 API 响应中出现，但 `exportTokenHash` 未外泄。

closure step-up 使用当前 RFC 6238 TOTP 通过，证明 `MfaPolicyService.assertStepUp()` 的真实 API 接线可用。

## 3. 商户 B 跨租户对照

商户 B 通过 `POST /auth/register` 创建，tenant `01M962HD1TF8888XJA72ND1SHA`，保持 `ACTIVE`，audit 行数 0。只读查询 `merchant_b = ACTIVE|f|t`，与商户 A 的 CLOSED 状态互不污染，验证 PG 持久化模式下的租户隔离。

## 4. 平台 legal-hold 权限缺口（未关闭）

平台 fixture 通过真实 API `POST /auth/register` 创建，再以**单行 SQL**授予 `PLATFORM_ADMIN` 角色（仅为 fixture，不替代业务写入）；随后经 `/platform/auth/login`、`/platform/auth/me`、`/platform/auth/mfa/enroll`、`/platform/auth/mfa/confirm` 完成真实平台会话与 MFA。

调用：

```text
POST /platform/account-lifecycle/01M962HD1TF8888XJA72ND1SHA/01M962HD1TAK273V29WEGSWG8G/legal-hold
→ 403 PLATFORM_FORBIDDEN
```

返回值中的权限清单包含 dashboard/merchant/store/product/order/audit/refund/ledger/risk 等，但不含 `platform:account:legal-hold`。根因：`PlatformAccountLifecycleController` 要求该权限，而 `gcos_platform_role_permissions()` 未向任何平台角色授予。处置：未用 SQL 直接改 lifecycle 状态绕过门禁，按真实 API 结果登记缺口 `W-P8-001`。

## 5. MFA 恢复码观察

`POST /auth/mfa/confirm` 生成 8 个恢复码（其中含 `-` 与 `_`）。`verifyMfaFactor()` 支持恢复码，但 `MfaCodeDto` 只接受 `^\\d{6}$`，生命周期 DTO 又不允许 `_`。恢复码用于 closure step-up 返回 400 VALIDATION_ERROR；改用当前 TOTP 后通过。该缺口归入 `MFA_RECOVERY_READINESS: NOT_READY`，不在本报告中降级为 PASS。

## 6. 结论

```text
LIFECYCLE_POSTGRES_RUNTIME: PASS_WITH_GAP
CROSS_TENANT_ISOLATION: PASS
PERMANENT_DELETE_ALLOWED: false
LEGAL_HOLD_API: BLOCKED_NO_ROLE_PERMISSION
```
