# 账户关闭前置检查 — 真实 HTTP + DB 证据

- 缺陷来源：`GCOS_FINAL_ACCOUNT_LIFECYCLE_REPORT.md`（`verifyClosure` 名义验证前置条件，实际只做状态转换）。
- 修复：`apps/api/src/identity/postgres-account-lifecycle.store.ts` 新增 `assertClosurePrerequisites()`，在同一事务内以 `app.tenant_id`/`app.user_id` GUC 查询进行中订单、未结争议、未结退款；退款通过 `gcos_refund_list_by_buyer` DEFINER 函数读取（`gcos_app` 对 `refund_request` 无 SELECT，直接读会 permission denied）；任一项未结即拒绝，不推进 VERIFIED。
- 配套修复：`apps/api/src/identity/account-lifecycle.ts` 的 `lifecycleFail` 与 `assertTenantOwnership` 改为 `JSON.stringify(apiError(...))`，使 `AllExceptionsFilter` 保留语义错误码（此前被映射为 `NOT_SUPPORTED`）。

## 实测环境
- HEAD 声明 `86b9750189a289ece6a569eb26e77f22946ae837`（E 盘无 .git，来自交付克隆只读核验）。
- API 3110，`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres`，隔离库 `gcos_lead_0066b`，商户 `merchant.mxrh2gjj@example.test`（`PhaseE!Str0ngPass2026`）。
- 夹具：`customer_order(id='CLOSURETESTAAAAAAAAAAAAAAA', tenant_id='01MA1VYMEJG2VZ9B8ZHX028BAQ', order_no='GC-20261218-A1B2C3D4', buyer_email=上述商户邮箱, status='pending_payment')`，DB count=1。

## 真实请求与响应
`POST /api/v1/auth/login {"email":"merchant.mxrh2gjj@example.test","password":"..."}` → cookie `gcos_session`。
`POST /api/v1/merchant/account-lifecycle/verify`（带该 cookie）→ **HTTP 403**：
```json
{"error":{"code":"ACCOUNT_CLOSURE_OPEN_ORDERS","message":"Closure verification rejected: open orders exist for this buyer","request_id":"4b16daa9-7c41-48bc-9592-b7d47efba738","retryable":false}}
```

## 验证结果
- `tsc --noEmit` exit 0；`vitest run src/identity` 12 files / 71 tests passed。
- `pnpm --filter @gcos/api build` exit 0。
- 未实现任何不可逆删除；`permanentDeleteAllowed` 仍为 false；删除范围/保留期属 ChatGPT 决策（DEC-06）。
