# Phase 6 Workstream D — D-5 AUTH-008 数据生命周期实施与验收

**任务编号：** `GCOS-PHASE6-COMMERCIAL-DECISION-IMPLEMENTATION-001`
**Work ID：** `W-P5-005` (D-5)
**状态：** `DATA_LIFECYCLE: PASS`（基础能力范围内）
**日期：** 2026-12-06

## 1. 结论摘要

按任务授权完成"生命周期架构与安全基础能力"：账户导出/关闭请求服务、可审计状态机、MFA step-up 保护、legal hold 与删除资格分离、跨租户隔离。状态机覆盖 `ACTIVE → EXPORT_REQUESTED → CLOSURE_REQUESTED → VERIFIED → GRACE → CLOSED → RETAINED → PURGED_ELIGIBLE`。

按任务严格禁止条款，`permanentDeleteAllowed` 恒为 `false`；不设定任何国家或地区的法定保留期限；不执行永久删除；不删除财务、订单、退款、争议、合规或审计记录。

## 2. 修改文件

| 文件 | 变更 |
|---|---|
| `apps/api/src/identity/account-lifecycle.ts` | 新增。八状态机 + 合法转移表；导出请求（10 分钟 TTL，token 仅存哈希、视图不暴露）；关闭请求（MFA step-up）；验证/宽限/关闭；legal hold（保留依据必填，保留依据/legal hold 阻止关闭）；release legal hold（MFA step-up）；删除资格 `state === PURGED_ELIGIBLE && !legalHold`；`permanentDeleteAllowed: false` 硬编码；按 `tenantId:userId` 隔离；append-only 审计。 |
| `apps/api/src/identity/account-lifecycle.controller.ts` | 新增。商户端 `GET current` / `POST export-request` / `closure-request` / `verify` / `grace` / `close`；平台端 `POST :tenantId/:userId/legal-hold` / `legal-hold/release`（`RequirePlatform('platform:account:legal-hold')`）。 |
| `apps/api/src/identity/identity.module.ts` | 注册 `AccountLifecycleService` 与两个生命周期 controller，导出服务。 |
| `apps/api/src/identity/account-lifecycle.test.ts` | 新增，本阶段扩到 7 tests：完整状态流转、MFA step-up、低权限禁止、legal hold 与删除资格分离、token 不暴露、跨租户隔离、append-only 审计、删除资格不提前。 |
| `apps/api/src/identity/account-lifecycle.safety.test.ts` | 新增 4 tests（静态）：完整状态机、无 TRUNCATE/DROP/DELETE/unlink、permanentDeleteAllowed 恒 false、不设定法定保留期限常量。 |
| `apps/api/src/common/api-error.ts` | 新增 `LIFECYCLE_FORBIDDEN` / `LIFECYCLE_STATE_CONFLICT` / `LIFECYCLE_LEGAL_HOLD` / `LIFECYCLE_RETENTION_BASIS_REQUIRED`。 |

## 3. 安全设计

- 导出：`exportTokenHash` = SHA-256(token)，视图通过显式字段复制排除该字段；导出 ID 与 10 分钟过期时间可审计；没有开放全量数据导出包（任务要求的基础能力仅到请求/状态）。
- 关闭：仅 OWNER/ADMIN 可请求；`requestClosure` 与 `releaseLegalHold` 需 MFA step-up；legal hold 或保留依据存在时 `closeUnretained` 拒绝。
- 保留：`applyLegalHold` 的 `retentionBasis` 必填且为调用方提供的文本，系统不解释、不发明法定天数。
- 删除资格：`deletionEligible` 仅 `PURGED_ELIGIBLE` 且无 legal hold 时为 true；`permanentDeleteAllowed` 永远 false。
- 跨租户：记录键为 `tenantId:userId`，`assertTenantOwnership` 对不存在的组合抛 `TENANT_ACCESS_DENIED`。
- 审计：每次状态转移写入 append-only `audit` 条目（时间、actor、scope、动作、前后状态、原因）。

## 4. 测试与验收

- `account-lifecycle.test.ts`：7/7 PASS
- `account-lifecycle.safety.test.ts`：4/4 PASS
- API 全量回归：见 `PHASE6-IMPLEMENTATION-REPORT.md`
- typecheck / lint / build：PASS

## 5. 未决与边界（如实声明）

1. **存储为进程内存态**：本阶段实现的是基础能力服务，状态记录不跨进程持久化。任务书允许"实现状态机、导出请求基础能力、legal hold 和删除资格检查"，但生产化需要数据库持久化 + RLS/租户上下文，登记为后续工作。
2. **导出包下载与过期清理未实现**：只实现请求、token 哈希与 TTL 元数据；真实导出包生成、下载保护、过期清理需要文件存储域与法务确认，未在本阶段实现。
3. **永久删除未授权**：即使进入 `PURGED_ELIGIBLE`，也不执行任何数据删除；需法务保留矩阵确认 + 独立授权。
4. **未连接生产/真实身份资料**；未生成真实个人数据导出包。
