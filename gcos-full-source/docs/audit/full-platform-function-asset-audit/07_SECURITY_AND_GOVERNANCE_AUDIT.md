# 07 安全与治理审计

本审计只做静态检查与既有证据复核，未执行任何可能改变安全状态的操作。结论区分"源码存在""测试通过""生产授权完成"。

## 1. 冻结边界（本审计重新计算 SHA-256）

| 文件 | 当前 SHA-256 | 期望前缀 | 结论 |
|---|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | `ae4ce7cd…` | 未变 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | `1f2cf6c2…` | 未变 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | `b2eb4b06…` | 未变 |

硬边界复核：GCOS 不做 MoR、不托管商户本金、不建 GCOS 钱包、不自行二次清算；资金状态分为 Provider 权威状态、GCOS 业务结算资格、展示信息三层，不得混同。

## 2. 认证、会话与 MFA

- `SessionGuard`：`gcos_session`，商户/买家会话权威；`PlatformGuard`：`gcos_platform_session`，两者不可互认。
- 登录限流：`AUTH_RATE_LIMITED` 15 分钟 5 次是正确 fail-closed 行为；历史截图期间曾触发，未绕过。
- MFA：TOTP enroll/confirm/unbind/recovery、step-up challenge 真实存在；生产 `MFA_ENFORCEMENT_MODE=enforce` 未授权，`.env.example` 为内部/shadow 口径。
- Step-up：Phase 18 审计 11 项声明操作，7 个真 handler 全部挂失败关闭 ticket gate，4 项显式 `NO_REAL_HANDLER`；不得把声明当真实 handler。
- 账户恢复：一次性 token hash、TTL、单次消费、FOR UPDATE、审计链路存在；真实邮件投递未接。

**风险**：生产 MFA enforce 未授权；refresh 轮换/闲置超时未闭合；4 项 step-up 声明无真实 handler。

## 3. RBAC 与租户隔离

- 商户权限：`MerchantRoleGuard` + `RequireMerchantPermission`，前端 `merchant-permissions.ts` 仅 UX-only 菜单过滤，不作为授权权威。
- 平台权限：`PlatformGuard` + `RequirePlatform`；静态解析 256 路由中 244 条带 Nest Guard 或类级 Guard；83 个 `RequirePlatform`、53 个 `RequireMerchantPermission` 装饰器。
- 租户上下文：`db/database.module.ts` 的 `withTenant` / `withAuthenticatedTenant`，`SET LOCAL` + ULID 校验；FORCE RLS 74 条。
- Phase 11/14：provider binding、mfa recovery request 补 tenant_id 与 DEFINER helper；0041 修正无租户会话的租户派生。
- 退款 tenant 校验、平台财务 scope、Ops ownerScope/ownerId/tenantId 参数化过滤已有 P1/P14/P15 证据。

**风险**：团队邀请与商户成员自助 M-12 未实现；Fulfillment/MerchantEntityBinding 仍 memory；V2 控制表未完全回填。

## 4. API 防护覆盖

| 项目 | 数量 | 判定 |
|---|---:|---|
| API 路由 | 256 | 静态解析 |
| 带 Nest Guard | 244 | 覆盖良好 |
| 无 Nest Guard | 12 | 公开/健康检查/内部 token/webhook 契约；需分项确认 |
| `RateLimit` 装饰器 | 42 | 主要认证/敏感端点 |
| `RequireHighRiskStepUp` | 16 | 高风险操作声明 |
| `RequireMfaStepUp` | 1 | legal hold release |

无 Nest Guard 的 12 条包括：`POST /buyer/session`、`GET /health/live|ready`、公开店铺/website、`/internal/payment-events/*`、`/provider-webhooks/:providerId`、`/quotes/:quoteId/history`。其中 Provider webhook 当前不能冒充真实验签；内部 payment event 依赖服务端 token/常量比较，不是 Provider 权威验签。

## 5. 审计与不可篡改

- `platform_audit_log`、`ops_audit_entry`、`refund_audit_log`、`financial_audit_log`、`identity_access_audit` 均有 Migration 与源码路径。
- Financial Ledger append-only + idempotency + reversal state；账本记录是 observation-only，不代表真实资金。
- 审计搜索已有页面，但服务端条件查询不足：当前前端对最多 200 条结果做 includes，需后端条件查询。
- Ops 审计统一 UI 未闭合。

## 6. 健康探针与运维安全

- `apps/api/src/health/health.service.ts` 当前仍返回 `dependencies: { database: 'skipped', redis: 'skipped' }`。Phase 19 明确列为遗留：ready 探针不能声称真实 DB/Redis 连接健康。
- 备份制度 `GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004`：唯一权威源 E 盘工作区，I 盘仅备份，不得反向覆盖。
- Phase 19/19A 收尾备份：CRC PASS、12/12 恢复样本、NON_DESTRUCTIVE；审计未创建新备份。
- 生产 DB、云部署、生产邮件、真实 Provider、真实资金均未授权。

## 7. 测试与扫描证据（继承最新阶段报告，本审计未重跑全量）

| 项目 | 结果 | 来源 |
|---|---|---|
| Typecheck / Lint / Format / Build | PASS | Phase 19/19A final report |
| Unit/Integration | 1,368 passed / 171 skipped / 0 failed | `PHASE19_FINAL_ACCEPTANCE_REPORT.md` §3 |
| 三端 E2E | 41/41 PASS，0 console error | `runtime/PHASE19_E2E_ALL.log` |
| 响应式 | 18/18 + 30/30 PASS，0 溢出 | Phase 19/19A |
| 敏感扫描 | 0 hit（排除依赖） | Phase 19/19A |
| 冻结哈希 | 3/3 未变 | 本审计重新计算 + 阶段报告 |
| Migration baseline / ledger | 21/21、54/54 | Phase 19/19A |

注意：171 skipped 是跳过，不计入通过；本审计没有把任何 skip 作为 PASS。

## 8. 安全结论

```text
FREEZE_BOUNDARY: PASS
TENANT_ISOLATION_SOURCE: PASS
RBAC_SOURCE: PASS
MFA_IMPLEMENTATION: PASS_WITH_GAPS
MFA_PRODUCTION_ENFORCE: NOT_AUTHORIZED
STEP_UP_REAL_HANDLER: PASS (7/7), 4 NO_REAL_HANDLER
PROVIDER_WEBHOOK_SIGNATURE: NOT_IMPLEMENTED_EXTERNAL_BLOCKED
NOOP_NOTIFICATION_DELIVERY: YES
SECURITY_RISK_EXISTS: YES
COMMERCIAL_RELEASE: NOT_READY
```
