# Docker 恢复被安全策略阻断

**时间：** 2026-12-02 15:17 GMT+8  
**授权：** 创始人已授权 Docker Desktop / Engine 恢复与 C1 重检  
**实际动作：** 请求启动 `C:\Program Files\Docker\Docker\Docker Desktop.exe`  
**结果：** `DOCKER_API_TIMEOUT` + 安全策略阻断

---

## 1. 原始阻断输出

```text
DOCKER_DESKTOP_START_REQUESTED
DOCKER_API_TIMEOUT

PROGRAM BLOCKED BY SECURITY POLICY - The sandbox prevented a program on the configured Program Blacklist from starting:
  - wsl.exe (C:\Program Files\WSL\wsl.exe)
This block cannot be approved or bypassed from the current command. Do NOT retry this program, launch it through another shell or script, or attempt an equivalent workaround.
If the user wants to allow this program, they must remove it from Security Center -> Command Security -> Program Blacklist.
```

---

## 2. 处置

```text
RETRY: NO
EQUIVALENT WORKAROUND: NO
DOCKER API: STILL UNAVAILABLE
C1: STILL FAILED — BLOCKED
DATABASE CONNECTION: NONE
MIGRATION: NONE
```

该阻断由环境安全策略触发，不能在本会话中批准或绕过。用户必须自行从安全中心解除 `wsl.exe` 黑名单后，才可重新尝试 Docker 恢复与 C1 只读预检。

---

## 3. 对后续工作的影响

本轮仍可继续完成不依赖 Docker/数据库的离线授权项：

1. Phase B 执行器门禁最小修复；
2. 0015 人工确认路径；
3. 离线测试与独立复核；
4. SHA 与备份。

但 Phase B 真实数据库 Roundtrip 仍保持：

```text
PHASE B REAL DATABASE ROUNDTRIP: STOPPED — BLOCKED
```
