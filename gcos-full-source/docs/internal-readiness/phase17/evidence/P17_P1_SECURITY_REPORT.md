# P17 P1 权限与资金相关安全修复报告

依据 Phase 16 `P16_SECURITY_DB_AUDIT.md` 的 RISK-03～08。所有修复均在隔离源码/隔离 PG16 中验证；冻结 PAY-SM / Refund R2 / Financial Ledger / FeeLine 语义未改。

| 项 | 问题 | 实际处理 | 结论 |
| --- | --- | --- | --- |
| P1-1 (RISK-04) | MFA 强制角色枚举与 DB 不一致 | `apps/api/src/auth/mfa-policy.ts` 改为真实枚举：merchant `MERCHANT_OWNER`；platform `PLATFORM_OWNER` / `PLATFORM_ADMIN`。删除不存在的 legacy 角色引用。 | 已修复 |
| P1-2 (RISK-04) | Step-up 未挂到真实 handler | 在 `apps/api/src/identity/account-lifecycle.controller.ts:174` 的 `releaseLegalHold` 挂 `@RequireMfaStepUp('legal_hold_release')`。该 handler 已有 service 内 MFA code 校验；shadow 模式下装饰器只写审计、不阻断。 | **部分关闭**：11 项高风险声明中仅 1 项存在明确独立 handler；其余 10 项未臆造映射，待授权清单后补齐 |
| P1-3 (RISK-05) | Provider 权威状态客户端可控 | `merchant-provider-account.service.ts` 对客户端提交状态一律服务端覆盖：`PENDING_PROVIDER_CONFIRMATION` / `UNKNOWN` / `NOT_CONFIGURED` / `NOT_CONFIGURED`，来源 `PROVIDER_SUBMISSION_UNVERIFIED`，`providerLastVerifiedAt=null`；写路由加 `MerchantRoleGuard + OwnerOnly`。 | 已修复；真实 Provider 事件回查仍外部阻塞 |
| P1-4 (RISK-06) | Onboarding 权限位未登记 | `onboarding.controller.ts` 的 review / provider-status 路由改用 DB 矩阵已存在的 `platform:merchant:suspend` 与 `platform:audit:read`，不新增权限位、不扩大授权范围。 | 已修复；负向测试确认旧未登记位不再被引用 |
| P1-5 (RISK-08) | 平台退款 tenantId 未校验归属 | `platform-refund.controller.ts` 对显式 `tenantId` 先验证是否在可见商户集合内，越界返回 `REFUND_FORBIDDEN`/403；不通过客户端输入直接扩大 tenant 范围。 | 已修复 |
| P1-6 | 历史退款数据读路径 500 | 只读适配器对 2026-12-03 隔离夹具的残缺 `quote_snapshot_jsonb` 返回 null（不可授权），对 `to_status=NULL` 的历史审计条目省略状态历史；绝不补造金额/状态。 | 已修复，fail-closed |

## 测试证据

- `apps/api/src/auth/phase17-p1-security.test.ts`：7 项，覆盖真实角色枚举、Provider 状态服务端覆盖、写路由 OWNER-only、权限位在 DB 矩阵中存在、跨租户 tenantId 403、step-up 装饰器挂载。
- `apps/api/src/refund/tests/refund-legacy-snapshot.test.ts`：6 项，覆盖残缺快照返回 null、完整快照原样解析、错误类型仍抛错、NULL 审计跳过、真实转换仍解析。
- `apps/api/src/providers/provider-foundation.test.ts`：MFA 恢复审计与状态变更同事务断言（格式化兼容）。
- 全量结果见 `P17_GATE_TEST.log`；浏览器端的三端退款/权限流程见 `P17_BROWSER_E2E_SUMMARY.json`。

## 未越界声明

- 未修改冻结语义、未开启真实 Provider、未改变退款状态机或 Ledger 记账规则。
- Step-up 的 10 项未映射操作只登记，不做表面 UI 或装饰器堆砌冒充完成。

```text
P1_SECURITY_REMEDIATION: PASS_WITH_GAPS
STEP_UP_HANDLER_COVERAGE: 1/11 (PARTIAL)
FROZEN_HASHES: 3/3 unchanged
```
