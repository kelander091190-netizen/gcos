# GCOS Phase 9 — 实施报告

任务编号：`GCOS-PHASE9-INTERNAL-READINESS-GAP-CLOSURE-001`
性质：内部就绪缺口关闭，**不是商业发布授权**。

## 1. 实施摘要

Phase 9 以 Phase 8 正式报告与 `PHASE8-REMAINING-WORK-REGISTER.md` 为基线，关闭平台 legal-hold 权限、MFA 设备丢失恢复与人工复核、剩余进程级故障注入、M0 baseline 权威来源恢复四类缺口，并完成集中安全与全量回归。所有业务写入均经真实 API，Worker 为真实进程，数据库为隔离 PG16；SQL 仅用于只读证据。

实施前备份：`GCOS_BACKUP_20261207_010935`（34,292 文件，3,444,237,499 字节，20 ZIP，CRC PASS，恢复样本 12/12 PASS，`PRUNE_SKIPPED` / NON_DESTRUCTIVE）。

## 2. Workstream A — Platform Legal Hold 权限与租户边界

- 新增 `infrastructure/db/0033_phase9_legal_hold_permission.sql` / `.down.sql`，只重定义 `gcos_platform_role_permissions()`：
  - `PLATFORM_OWNER` / `PLATFORM_ADMIN` 增加 `platform:account:legal-hold`、`platform:account:recovery-approve`；
  - `PLATFORM_SUPPORT` / `PLATFORM_VIEWER` 不增加；商户角色不变。
- 修复 `PostgresAccountLifecycleStore.applyLegalHold()` / `releaseLegalHold()` 未校验目标的问题：新增 `assertLegalHoldTarget()`，要求 active tenant membership + 未删除 tenant/user，非法目标返回 403。
- `account-lifecycle.controller.ts` DTO 正则允许恢复码中的 `_`。
- 真实 API 证据：`runtime/P9_A_LEGAL_HOLD.evidence.json`，10 步 PASS（ADMIN 201、SUPPORT/VIEWER 403、商户身份 401、非法目标 403、DB 只读确认 legal_hold/audit/权限矩阵/gcos_app 最小权限）。

## 3. Workstream B — MFA 恢复能力

- 新增 `0034_phase9_mfa_recovery_request.sql` / `.down.sql`：设备丢失恢复请求表，只存 `email_token_hash`，无 DELETE 授权。
- 新端点：
  - `POST /auth/mfa/recovery/request`（反枚举，30 分钟 TTL，仅已启用 MFA 的账户落库）；
  - `POST /auth/mfa/recovery/complete`（APPROVED + 邮箱 token + 未使用恢复码，单事务消费）；
  - `POST /platform/auth/mfa/recovery/:requestId/review`（`platform:account:recovery-approve`，仅审批，不接触认证因子）。
- `verifyMfaFactor()` 恢复码消费改为原子 UPDATE，修复并发重复消费窗口。
- `/auth/mfa/unbind` 接受 TOTP 或恢复码 step-up，成功状态码 201。
- 真实 API 证据：`runtime/P9_B_MFA_RECOVERY.evidence.json`，22 步 PASS，覆盖错误码、重新生成失效、并发单成功、email-only 拒绝、SUPPORT 403、ADMIN 201、跨租户 409、旧会话撤销、重放 409、审计与哈希格式。
- SOP：`MFA_RECOVERY_SOP.md`。

## 4. Workstream C — 进程级故障注入

- 新增默认惰性的注入点：Worker `AFTER_CLAIM` / `AFTER_DELIVER_BEFORE_MARK` hook 与 `GCOS_P9_LEASE_MS`；API `PRE_COMMIT` hook；测试专用 relay 间隔覆盖（默认仍 60s）。
- 按 Phase 8 原始登记执行 G-F-06～G-F-10：
  - G-F-07 Worker claim 后 SIGKILL → 第二 Worker 重新 claim → SENT；
  - G-F-08 租约过期后第二 Worker 抢占，旧 Worker mark 被 `OPS_OUTBOX_MARK_FENCED` 拒绝；
  - G-F-09 PG16 `docker pause` 注入 DB 不可用窗口，恢复后业务写入成功；
  - G-F-10 API 在 PRE_COMMIT 被 SIGKILL，无孤儿业务行/outbox，重试后 SENT；
  - G-F-06 重复 Ops 请求按原始登记如实记录为“已验证的非幂等设计限制”，不宣称幂等。
- 证据：`runtime/P9_C_FAULT_INJECTION.evidence.json`，5 场景执行完成，4 PASS + 1 DOCUMENTED_LIMITATION。

## 5. Workstream D — M0 Baseline

- 找到权威恢复包并恢复到 `baseline/m0/`；`scripts/verify-baseline.mjs` 仅在根目录 manifest 缺失时使用恢复包路径，SHA-256/size 校验条件不变。
- `pnpm verify:baseline` PASS：21 baseline files verified OK。
- 来源追溯见 `M0_BASELINE_SOURCE_TRACE.md`。

## 6. Workstream E — 集中验收

- 全量测试：shared 53、contracts 76、web 220、worker 19、API 827 passed / 171 skipped（总计 1195 passed / 171 skipped）。
- typecheck / lint / build 全仓 EXIT 0。
- Migration 账本工具 PASS（34 个历史文件）；0033/0034 在快照库完成 Up→Down→Up PASS。
- 冻结守卫哈希 2/2 匹配；敏感信息扫描 17 文件 0 命中；默认运行模式未改；安全回归 14 项 PASS。

## 7. 变更文件

主要源码/配置：`postgres-ops-store.ts`、`worker.ts`、`postgres-outbox-source.ts`、`main.ts`、`account-security.controller.ts`、`account-security.service.ts`、`platform-auth.controller.ts`、`account-lifecycle.controller.ts`、`api-error.ts`、`scripts/verify-baseline.mjs`、`infrastructure/db/0033*`、`infrastructure/db/0034*`、两份 Phase 9 静态测试。未修改 `session.guard.ts`、`platform.guard.ts`、PAY-SM、支付/资金/退款/Checkout/D-7/FeeLine 语义、0030–0032 语义。

## 8. 结论

```text
PHASE9_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_READINESS: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```

“GAPS” 仅指已如实登记的商业化前置条件与 G-F-06 非幂等设计限制，不代表内部缺口未执行或测试失败。
