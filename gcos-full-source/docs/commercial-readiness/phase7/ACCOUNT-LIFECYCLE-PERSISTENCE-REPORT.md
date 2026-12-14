# Phase 7 — 账户生命周期持久化报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001` / Workstream B

## 结论
`ACCOUNT_LIFECYCLE_PERSISTENCE: PASS`

## 实现
- `apps/api/src/identity/lifecycle-persistence-mode.ts`：`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory|postgres`。刻意**不设 shadow**：法律保留/删除资格状态不允许双权威。
- `apps/api/src/identity/postgres-account-lifecycle.store.ts`：0032 `account_lifecycle` + `account_lifecycle_audit` 持久化。
  - `tx()`：单事务 `SET LOCAL app.tenant_id` + 业务 UPDATE + append-only audit INSERT。
  - 完整状态机：ACTIVE → EXPORT_REQUESTED/CLOSURE_REQUESTED → VERIFIED → GRACE → CLOSED → RETAINED → PURGED_ELIGIBLE，非法迁移 fail-closed。
  - materialize：首次访问创建 ACTIVE 记录（ON CONFLICT DO NOTHING），重复请求幂等。
  - legal hold：RETAINED 状态原地更新 + audit；其余状态经迁移到 RETAINED。
  - `assertTenantOwnership()`：FORCE RLS 下跨租户记录不可见。
  - `dryRunCleanup()`：只 SELECT 满足 `PURGED_ELIGIBLE AND legal_hold=false AND retention_basis IS NULL` 的候选，**不执行删除**。
- `apps/api/src/identity/account-lifecycle.facade.ts`：按 mode 分流，两分支共享同一状态矩阵/角色门禁/`permanentDeleteAllowed=false`。
- `apps/api/src/identity/account-lifecycle.controller.ts`：Merchant/Platform 两个控制器注入 facade，端点改 await。
- `apps/api/src/identity/identity.module.ts`：注册 store + facade。

## 共享安全不变量（抽取自 account-lifecycle.ts）
`ACCOUNT_LIFECYCLE_TRANSITIONS`、`assertLifecycleTransition`、`assertMerchantLifecycleRole`、`toLifecycleView`（显式排除 `exportTokenHash`）。
- `permanentDeleteAllowed` 恒 false；`deletionEligible` 仅在 `PURGED_ELIGIBLE && !legalHold` 为真。
- 不假定任何法定保留期限（retention_basis 为文本依据，非期限计算）。

## 证据
- facade 单测 4 项 PASS（memory/postgres 路由、fail-closed、两模式 permanentDeleteAllowed=false）。
- PG16 脚本 `runtime/P7_B_LIFECYCLE_PG16.py`，证据 `P7_B_LIFECYCLE_PG16.evidence.json`，**24 步 PASS**：
  - 全状态机跨连接持久化；audit 7 行完整且无 DELETE 权限；export_token_hash 列存在且视图不外泄；legal hold 阻断 closure 与删除资格；FORCE RLS 跨租户读为 0；平台 GUC 可见跨租户；dry-run 只选 PURGED_ELIGIBLE 且零删除；DELETE 被拒。

## 未关闭
- 真实 API 进程默认 mode 仍为 memory；在线数据迁移/切换需单独授权。
- 导出包实际生成与下载授权（payload/过期强制）属后续工作，本阶段只做申请状态 + 哈希 + 过期字段基础能力。
