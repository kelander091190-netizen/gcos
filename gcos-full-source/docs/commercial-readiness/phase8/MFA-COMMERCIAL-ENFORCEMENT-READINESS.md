# Phase 8 — MFA 商业化启用前检查

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001`
性质：启用前检查，不是授权切换。当前隔离 API 使用 `MFA_ENFORCEMENT_MODE=shadow`。

## 检查矩阵

| 检查项 | 状态 | 证据/说明 |
|---|---|---|
| TOTP enrollment 真实 API 流程 | PASS | `runtime/P8_B_LIFECYCLE_RUNTIME.evidence.json` |
| TOTP confirm + 恢复码生成 | PASS | 同上；8 个恢复码只展示一次 |
| 高风险操作 step-up | PASS | 生命周期 closure 使用真实 TOTP 通过 |
| 平台账号独立会话与 MFA enroll | PASS | `/platform/auth/mfa/enroll` 与 `/mfa/confirm` 通过平台会话调用 |
| 冻结守卫未修改 | PASS | `session.guard.ts` / `platform.guard.ts` 未改；哈希沿用 Phase 7 结果 |
| 真实 PG16 + 真实 TOTP 集成测试 | PASS | Phase 7 `P7_C_MFA_FLOW.vitest.json` 7/7 |
| 恢复码经 API 完成设备丢失 unbind | GAP | `MfaCodeDto` 只接受 6 位数字，恢复码可能含 `_` |
| 恢复码耗尽人工复核 | GAP | Phase 7 W-P7-005 仍开放 |
| 商业化 enforce 切换授权 | NOT_AUTHORIZED | 本任务明确禁止切换 |
| 真实身份资料 / 生产环境 | NOT_APPLICABLE | 未连接 |

## 结论

```text
MFA_RECOVERY_READINESS: NOT_READY
MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED
COMMERCIAL_RELEASE: NOT_READY
```

只允许在恢复码 API 字符集、设备丢失 unbind 与耗尽复核三项关闭后，单独提交创始人授权切换 enforce。
