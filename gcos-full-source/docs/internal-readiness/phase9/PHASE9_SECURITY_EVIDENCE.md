# GCOS Phase 9 — 安全与租户隔离证据

## 1. 验证范围

隔离 PG16 容器 `gcos-mvp05-s2-pg16-test`，业务库 `gcos_phase8_e2e_pg16_rt_001`，快照库 `gcos_phase9_migration_safety_001`；真实 API 3102/3103，真实 Worker 进程。所有业务写入经 HTTP，SQL 只做只读证据与隔离快照生命周期验证。

## 2. PG16 安全回归（14/14 PASS）

证据：`runtime/P9_E_SECURITY_REGRESSION.evidence.json`

| 检查 | 实测 | 期望 |
| --- | --- | --- |
| `gcos_app` 非 SUPERUSER / NOBYPASSRLS | PASS | PASS |
| OWNER 具备 legal-hold | true | true |
| ADMIN 具备 legal-hold | true | true |
| OWNER 具备 recovery-approve | true | true |
| ADMIN 具备 recovery-approve | true | true |
| SUPPORT 无 legal-hold | true | true |
| VIEWER 无 recovery-approve | true | true |
| 恢复请求表无 DELETE 授权 | PASS | PASS |
| 邮箱 token 仅哈希存储 | PASS | PASS |
| outbox 无残留 PENDING | PASS | PASS |
| outbox 终态无残留 lease | PASS | PASS |
| membership RLS / FORCE | true:true | true:true |
| account_lifecycle RLS / FORCE | true:true | true:true |
| legal hold 行存在 | PASS | PASS |

## 3. 租户与平台身份隔离

`P9_A_LEGAL_HOLD.evidence.json` 的真实 API 结果：

- PLATFORM_ADMIN 对合法目标 apply legal hold → 201；
- PLATFORM_SUPPORT / PLATFORM_VIEWER → 403；
- 商户租户身份访问平台 legal-hold 路由 → 401；
- 非法 `tenantId/userId` → 403，且不再创建生命周期行；
- DB 只读确认 `legal_hold=true`、审计行 >0、权限矩阵与最小权限角色一致。

MFA 恢复侧：

- SUPPORT review → 403；
- ADMIN review → 201；
- 跨租户用户完成他人恢复请求 → 409；
- 恢复成功后旧会话 → 401，新会话重放已完成请求 → 409。

## 4. 恢复码与令牌安全

- `mfa_recovery_request.email_token_hash` 全部为 64 位小写十六进制摘要；
- `mfa_recovery_code` 只存哈希，消费采用单语句原子 `UPDATE ... RETURNING id`；
- 重新 enrollment 销毁旧恢复码；
- complete 与 unbind 均在单事务内销毁全部恢复码并撤销会话；
- 明文 token / 恢复码未写入数据库、日志或交付文档。

## 5. Outbox 安全

- `gcos_app` 无直接 UPDATE 权限，claim/mark 只经 0031 `SECURITY DEFINER` 函数；
- `SKIP LOCKED` 防并发重复 claim；`lease_owner` fencing 使过期 Worker 的 mark 抛出 `OPS_OUTBOX_MARK_FENCED`；
- Worker SIGKILL 后无部分状态；API PRE_COMMIT SIGKILL 后无孤儿业务行/outbox；
- 终态 outbox 无残留 lease_owner，无 PENDING 堆积，NOOP sink 无外部投递副作用。

## 6. 迁移与账本边界

- `verify:migration-ledger` PASS：34 个历史文件；
- 0033/0034 未纳入该工具口径，已在 `runtime/P9_E_MIGRATION33_34_LIFECYCLE.evidence.json` 于快照库完成 Up→Down→Up，并在 Phase 9 证据索引记录 SHA-256；未把 0033/0034 冒充为已注册到旧账本；
- 0033 down 恢复 0026 权限矩阵；0034 down 只删除恢复请求表，仅隔离快照库执行。

## 7. 敏感信息与冻结边界

- 敏感信息扫描：17 个 Phase 9 变更/交付文件，0 命中；
- `session.guard.ts` / `platform.guard.ts` SHA-256 与 Phase 6/7/8 基线一致；
- 未改 PAY-SM、支付/资金/退款语义、Checkout D-7、FeeLine、0030–0032 语义；
- 默认 `memory` / `shadow` / `off` 模式未改，MFA commercial enforce 未启用。

## 8. 结论

```text
SECURITY_REGRESSION: PASS
PLATFORM_TENANT_ISOLATION: PASS
FROZEN_MODULES_INTEGRITY: PASS
DEFAULT_MODE_UNCHANGED: PASS
PRODUCTION_DATABASE_TOUCHED: NO
REAL_PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED
COMMERCIAL_RELEASE: NOT_READY
```
