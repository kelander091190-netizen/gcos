# Decision Request — Phase B Execution Unblock

**请求编号：** `DR-PHASE-B-EXECUTION-UNBLOCK-001`  
**关联状态：** `STOP — BLOCKED`  
**当前停止点：** C1 实时隔离身份预检  
**目标库：** `gcos_mvp05_rt_down_test`  
**创始人签署要求：** 已由创始人明确豁免；聊天批准有效；不代签

---

## 1. 为什么必须停止

C1 实时身份预检失败：Docker API 不可用，无法证明隔离容器 `gcos-mvp05-s2-pg16-test` 正在运行、端口 `127.0.0.1:55432` 有效、卷 `gcos-mvp05-s2-pg16-test-data` 已挂载。按最终执行计划，C1 失败必须 `STOP — BLOCKED`，不得继续连接数据库或启动服务规避。

证据：`C1_LIVE_IDENTITY_EVIDENCE.txt`、`PHASE_B_PRECHECK_STOP_RECORD.md`。

---

## 2. 已通过项

```text
创始人批准：RECEIVED VIA CHAT
签署形式：WAIVED BY FOUNDER
唯一目标库：gcos_mvp05_rt_down_test
静态验证：11/11 PASS
Registry：48 rows / 24 ids
DOWN：exact reverse
文件 SHA：48/48 PASS
successor SHA：a1ee16cadfd03d1cfd5099338fe74d3d961128f5582d92a72a4e0a5df09c62c2
legacy：HISTORICAL — NOT AUTHORITATIVE
```

---

## 3. 需要创始人决定的事项

### A. Docker / 隔离环境恢复

是否授权恢复 Docker Desktop / Docker Engine，然后重新执行 C1 只读身份预检？

```text
[ ] AUTHORIZE Docker Desktop / Engine recovery and C1 recheck
[ ] DO NOT AUTHORIZE — keep STOP — BLOCKED
```

限制：

```text
仅恢复本地隔离 Docker 环境。
不得连接生产 DB/Redis。
不得使用生产凭证。
不得改变目标库。
恢复后必须重新执行 C1；C1 仍失败则继续 STOP。
```

### B. 执行器 Phase B 门禁启用

只读检查发现 `scripts/migration_ledger_executor_v2.py` 仍硬编码：

```python
PHASE_B_AUTHORIZED = False
```

这会令 `--apply UP/DOWN` 永远返回 `PHASE_B_NOT_AUTHORIZED`。是否授权最小源码门禁修复，使 Phase B apply 仅在以下条件同时满足时可用：

```text
1. 创始人聊天批准登记存在；
2. 唯一目标库登记存在且为 gcos_mvp05_rt_down_test；
3. 环境变量 GCOS_PHASE_B_AUTHORIZED=1；
4. C1/C3/C4/C5/C7 已通过；
5. 旧 harness / 直接 SQL / 硬编码 DOWN 不参与执行。
```

```text
[ ] AUTHORIZE minimal executor gate repair + offline tests + independent review
[ ] DO NOT AUTHORIZE — keep Phase A hard-disabled executor
```

### C. 0015 Down 特殊路径

0015 Down 设计为 fail-closed no-op，不得自动执行。是否授权为 0015 建立单独人工确认与恢复记录路径（仍不自动 Down），用于满足 T2/T3 生命周期验收？

```text
[ ] AUTHORIZE 0015 manual confirmation/recovery path
[ ] DO NOT AUTHORIZE — roundtrip must stop before 0015 Down
```

---

## 4. 不授权时的结果

若 A/B/C 任一未授权，Phase B 保持停止：

```text
PHASE B REAL DATABASE ROUNDTRIP: STOPPED — BLOCKED
NO DATABASE CONNECTION
NO BACKUP
NO MIGRATION
COMMERCIAL RELEASE: NOT READY
```

---

## 5. 推荐决策

```text
RECOMMENDED: AUTHORIZE A + B + C
理由：
- A 关闭 C1 实时身份阻断；
- B 使唯一授权入口在执行阶段可用；
- C 明确 0015 的人工路径，避免自动 Down 与 T2 计数目标冲突。
```

即使全部授权，执行仍需完成 C1/C3/C4/C5/C7 实际门禁；任何失败继续 STOP。商业发布、生产 DB/Redis、支付 Provider、邮件、云部署、S6–S8 均不在本请求范围内。
