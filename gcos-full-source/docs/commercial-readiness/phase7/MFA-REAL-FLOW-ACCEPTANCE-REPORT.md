# Phase 7 — MFA 真实因子流程验收报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001` / Workstream C

## 结论
`MFA_REAL_FLOW: PASS` · `MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED`

## 验证方式
使用**真实** `AccountSecurityService` + 真实 `pg.Pool` 连接隔离 PG16 库 `gcos_phase7_mfa_pg16_rt_001`，用 RFC 6238 真实 TOTP code 驱动完整因子生命周期。测试以 `GCOS_MFA_RUNTIME=1` 门控，默认测试套件跳过。证据：`runtime/P7_C_MFA_FLOW.vitest.json`（7/7 PASS）。

## 验证项（7/7 PASS）
1. 注册：secret 以 AES-256-GCM 加密落库，confirmed 前 disabled；密文不含明文 secret。
2. 用真实 TOTP 确认 → 启用因子 + 签发 8 个一次性恢复码（互不相同）。
3. 错误形状 code 不误启用。
4. step-up 接受真实 TOTP 与恢复码；恢复码**恰好一次**消费，重用被拒。
5. 无 code 的 step-up fail-closed（MFA_STEP_UP_REQUIRED）。
6. 解绑需活体因子；错误因子解绑被拒；解绑后因子 disabled 且恢复码销毁（设备丢失安全）。
7. 失败登录锁定（5 次 → 15 分钟）与显式解锁可用。

## 源码改动
- `account-security.service.ts`：新增 `disableMfa(userId, code, requestId)`（step-up + 原子销毁恢复码 + 审计）。
- `account-security.controller.ts`：新增 `POST auth/mfa/unbind`（限流 + SessionGuard）。
- `mfa-enforcement.interceptor.ts`：`MFA_SAFE_HANDLERS` 纳入 `unbindMfa`，避免设备丢失恢复永久锁死。
- `phase1-crypto.ts`：新增 `currentTotp()` 测试辅助（不改 verify 语义）。
- `common/api-error.ts`：新增 `MFA_NOT_ENABLED`。
- `test-db.config.ts`：新增 Phase 7 MFA 隔离库到允许列表（additive）。
- 冻结守卫 `session.guard.ts` / `platform.guard.ts` **未改**（哈希 2/2 匹配）。

## 防锁死矩阵与启用前检查表
见 `runtime/P7_C_MFA_ANTILOCKOUT_MATRIX.md`：角色 × 强制 MFA × 可达恢复路径；商业化 enforce 启用前 7 项检查全部 PENDING。

## 边界
- 未启用商业化 MFA enforce（未切生产/预生产 `MFA_ENFORCEMENT_MODE=enforce`）。
- 平台侧 `beginPlatformMfa/confirmPlatformMfa` 端点未在本次运行态验证（内部既有实现）。
- 恢复码耗尽后的人工身份复核 SOP 为外部依赖。
- 测试加密密钥为隔离测试专用，未出现在任何源码/报告，生产密钥禁止输出。
