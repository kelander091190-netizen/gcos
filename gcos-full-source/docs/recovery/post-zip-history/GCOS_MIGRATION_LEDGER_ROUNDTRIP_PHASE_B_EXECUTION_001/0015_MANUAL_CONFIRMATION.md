# 0015 Down 人工确认路径

**编号：** `0015-MANUAL-DOWN-CONFIRMATION-001`  
**目标库：** `gcos_mvp05_rt_down_test`  
**依据：** 创始人聊天批准 `DR-PHASE-B-EXECUTION-UNBLOCK-001` 项 C「授权人工路径」  
**时间：** 2026-12-02 15:20 GMT+8  
**性质：** 0015 人工确认/恢复门禁文件；不是创始人签署，不代填签署栏。

---

## 1. 强制令牌

```text
0015 DOWN MANUAL PATH: AUTHORIZED
NO AUTOMATIC DOWN: CONFIRMED
FOUNDER CHAT APPROVAL: PRESENT
```

---

## 2. 人工确认内容

创始人已通过聊天授权建立 0015 Down 单独人工确认与恢复路径。执行器在 DOWN 阶段遇到 `0015_security_definer_owner_hardening` 时：

1. 不得自动执行 `0015_security_definer_owner_hardening.down.sql` 中的 fail-closed no-op 内容；
2. 不得调用直接 SQL 绕过 successor V2 控制函数；
3. 仍须通过 `gcos_migration_attempt_begin_v2`、`gcos_migration_assert_attempt_allowed_v2`、`gcos_migration_mark_applied_v2`、`gcos_migration_attempt_finish_v2` 记录受控账本状态转换；
4. evidence_ref 必须额外包含 `MANUAL-NOOP-CONFIRMED`；
5. 日志必须记录 `MANUAL_0015_DOWN_NOOP_CONFIRMED`；
6. 任何证据缺失即 `STOP`，不得静默跳过。

---

## 3. 安全边界

```text
自动 Down: FORBIDDEN
直接 SQL 改写账本: FORBIDDEN
跳过 0015: FORBIDDEN
伪造 SUCCEEDED: FORBIDDEN
生产库使用: FORBIDDEN
旧 harness / 旧控制文件: FORBIDDEN
```

本文件只授权 0015 的人工账本状态转换路径；不扩大 Phase B 授权范围，不改变任何冻结 Migration 文件内容。

---

## 4. 当前状态

```text
0015 DOWN MANUAL PATH: AUTHORIZED
NO AUTOMATIC DOWN: CONFIRMED
FOUNDER CHAT APPROVAL: PRESENT
TARGET DATABASE: gcos_mvp05_rt_down_test
PHASE B REAL DATABASE ROUNDTRIP: STILL BLOCKED BY C1 DOCKER IDENTITY
```
