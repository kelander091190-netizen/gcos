# DR-MLR-ROUNDTRIP-001 正式批准记录

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001`  
**请求编号：** `DR-MLR-ROUNDTRIP-001`  
**批准选项：** `OPTION B — SUCCESSOR CONTROL FILE`  
**批准时间：** 2026-12-02 02:52:14 GMT+8  
**批准渠道：** 创始人用户在收到待签决策草稿后明确回复：

```text
批准
```

---

## 1. 授权生效判定

```text
FORMAL AUTHORIZATION: IN EFFECT
APPROVED OPTION: B — SUCCESSOR CONTROL FILE
PHASE A: AUTHORIZED
PHASE B: NOT AUTHORIZED
SIGNATURE METADATA: NOT SUPPLIED; NOT FABRICATED
```

项目既有门禁禁止伪造签署。本记录不填写创始人姓名或签署日期字段，仅记录用户通过对话明确表达的“批准”及其时间。该“批准”紧跟在包含 `OPTION B — SUCCESSOR CONTROL FILE` 与完整授权范围的决策文本之后，构成对 Option B 的正式确认。

---

## 2. 已批准范围

- 建立版本化 successor Migration Ledger 控制文件，并转为新的唯一权威控制来源。
- 旧文件 `infrastructure/db/postgres_migration_ledger_control.sql` 保留原文件、原 SHA-256 与历史证据，标记为 `HISTORICAL — NOT AUTHORITATIVE`。
- 修复 UP/DOWN 方向化状态模型与完整生命周期。
- 修复 DOWN 完全逆序与 registry 驱动的执行器。
- 修复 UNKNOWN 状态转换、全局阻断和受控恢复。
- 将 0001–0022 纳入统一权威注册来源。
- 更新派生 Ledger、校验器、状态索引及 SHA 清单。
- 完成阶段 A 离线测试、独立复审和重新冻结。

---

## 3. 强制约束

```text
不得删除或覆盖旧冻结文件。
不得修改冻结的 0006、0013、0014、0015 Migration 文件。
不得静默重写历史 Migration 执行记录。
不得让旧控制文件和 successor 同时作为权威来源。
必须证明实际执行器完全使用 successor。
必须证明 0001–0022 注册和 SHA 完整性。
如发现无法兼容的历史状态，必须停止并提交具体恢复方案。
```

---

## 4. 明确未授权事项

```text
阶段 B 隔离数据库真实 UP → DOWN → UP: NOT AUTHORIZED
生产数据库/Redis: NOT AUTHORIZED
真实支付 Provider / 生产凭证 / 邮件服务: NOT AUTHORIZED
云生产部署: NOT AUTHORIZED
删除或清理任何备份: NOT AUTHORIZED
S6–S8: NOT AUTHORIZED
```
