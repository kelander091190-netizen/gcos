# GCOS Commercial V1 Phase 2 — PG16 Runtime Acceptance

任务编号：`GCOS-COMMERCIAL-V1-PHASE2-IMPLEMENTATION-001`
验收对象：`gcos_commercial_v1_pg16_rt_001`（D-4 授权目标库）
PostgreSQL：16.6
结论：**PHASE 2 PG16 RUNTIME ACCEPTANCE: PASS**
商业发布状态：**COMMERCIAL RELEASE STATUS: NOT READY**

## 1. 身份与基线

| 项目 | 结果 | 证据 |
|---|---|---|
| 目标库 | `gcos_commercial_v1_pg16_rt_001` | `evidence/PHASE2_PG16_VERIFICATION.out` |
| 服务端版本 | PostgreSQL 16.6 | 同上 |
| 0026 Up 源文件 SHA-256 | `fd8525059b31a1083cb082bb16bd2c97e5f0479116539b9e7fa8f9caeb94685e` | 注册表 + 本地 `sha256sum` |
| 0026 Down 源文件 SHA-256 | `79f2346d2f1b55fb35ef99ff78c2421e2cc5ef1ed84b66f9e956af2ab6d3a2b9` | 同上 |
| 0026 注册 | UP/DOWN 均已注册，`step_order=28`，`enabled=true` | `evidence/PHASE2_PG16_VERIFICATION.out` |

## 2. Migration 生命周期

| 检查项 | 结果 | 说明 |
|---|---|---|
| 0026 Up 对象存在 | PASS | `merchant_review` 表、7 个 0026 函数、专用 owner 均存在 |
| 0026 UP 当前状态 | PASS | `gcos_migration_current_v2` 与 `gcos_migration_applied_v2` 均记录 UP / generation 1 / 授权 SHA |
| 0026 UP attempt | PASS | attempt 35，`SUCCEEDED` / `COMMITTED` |
| Down 非空保护 | PASS | attempt 36，`FAILED` / `ROLLED_BACK` / SQLSTATE `55000` |
| Down 拒绝原因 | PASS | `COMMERCIAL_V1_0026_DOWN_REFUSED_NONEMPTY: merchant_review_non_not_submitted=1` |
| Down 拒绝后对象完整 | PASS | 复验仍见 7 个函数、表、RLS 与权限矩阵；当前状态仍 UP |
| Down→Up 空表生命周期 | PASS（先前执行） | 同一目标库先前完成：非空 Down 拒绝、清空后 Down 移除对象、再 Up 恢复对象与 14 位权限矩阵；本轮未重复清空业务数据 |

证据文件：

- `evidence/PHASE2_PG16_VERIFICATION.sql`
- `evidence/PHASE2_PG16_VERIFICATION.out`
- `evidence/PHASE2_PG16_VERIFICATION.err`
- `evidence/PHASE2_PG16_DOWN_NONEMPTY_REFUSAL.out`
- `evidence/PHASE2_PG16_DOWN_NONEMPTY_REFUSAL.err`
- `evidence/PHASE2_PG16_DOWN_ATTEMPT_ID.txt`

说明：UP 账本记录是本轮对已存在 0026 对象状态的受控对账记录，不重复执行业务 SQL；SHA 与注册表一致。Down 非空保护是本轮真实重新执行，失败后由控制函数记录 FAILED attempt。

## 3. 结构与安全

| 检查项 | 结果 | 证据值 |
|---|---|---|
| `merchant_review_state` 枚举 | PASS | 1 |
| `merchant_review` 列 | PASS | `tenant_id,state,reason_code,reviewer_user_id,reviewed_at,policy_version,created_at,updated_at` |
| RLS / FORCE RLS | PASS | `relrowsecurity=t`, `relforcerowsecurity=t` |
| 表 owner | PASS | `gcos_commercial_v1_definer` |
| 7 个 0026 函数 owner | PASS | 全部为 `gcos_commercial_v1_definer` 且 `SECURITY DEFINER` |
| definer 角色属性 | PASS | `rolcanlogin=f`, `rolbypassrls=t`, 非 superuser / createdb / createrole / inherit |
| 新增 LOGIN reader | PASS（无） | 相关 reader / definer 角色均 `rolcanlogin=false` |
| `gcos_app` 直读财务/退款表 | PASS（0 授权） | `direct_select_tables=0` |

## 4. D-2 权限矩阵

| 角色 | `refund:resolve` | 结果 |
|---|---|---|
| PLATFORM_OWNER | 有 | PASS |
| PLATFORM_ADMIN | 有 | PASS |
| PLATFORM_SUPPORT | 无 | PASS |
| PLATFORM_VIEWER | 无 | PASS |

完整矩阵见 `evidence/PHASE2_PG16_VERIFICATION.out` 的 `===PERMISSION_MATRIX===`。`platform:refund:resolve` 仅 OWNER/ADMIN 拥有，符合创始人最终修订。

## 5. DEFINER 函数门禁

| 检查项 | 结果 |
|---|---|
| 无 token-hash 调用被拒 | PASS（`TOKEN_GATE_NEGATIVE_PASS`，SQLSTATE 42501） |
| SUPPORT 无 `platform:ledger:read` 调用 ledger 函数被拒 | PASS（`SUPPORT_DENY_LEDGER_PASS`，SQLSTATE 42501） |
| OWNER token 调用 event / journal / refund / review 四个 list 函数 | PASS（分别返回 5 条投影） |
| `gcos_app` 直读财务/退款表 | PASS（拒绝，0 授权） |

## 6. KYB 与退款策略

| 检查项 | 结果 | 说明 |
|---|---|---|
| KYB 状态流转 | PASS（先前执行） | `NOT_SUBMITTED → PENDING → APPROVED`；`APPROVED → REJECTED` 被拒绝 |
| 审计行 | PASS（先前执行） | `action=MERCHANT_REVIEW_DECIDE`，`owner_scope=PLATFORM`，`tenant_id=NULL` |
| `tenant.status` 不被 KYB 自动改变 | PASS（先前执行） | 运营状态仍权威 |
| 普通 Mock 退款策略 B | PASS | 无权威 quote/journal → `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` / HTTP 422；不创建退款、不伪造 journal |
| 前端不可退款提示 | PASS | 商户端显示不可退款；平台端缺证据禁用 submit/resolve |

策略 B 的源码与测试证据见 `apps/api/src/refund/tests/refund-policy-b.test.ts`；API 全量测试 `500 PASS / 159 skipped / 0 FAIL`。

## 7. 最终判定

- `Phase 2 Source Closure`：见最终交付报告。
- `Phase 2 PG16 Runtime Acceptance`：**PASS**。
- `Commercial V1 Release Readiness`：**NOT READY**。真实 Provider、真实资金、KYB 法律流程、生产部署与 S6–S8 均未在本任务授权范围内。
