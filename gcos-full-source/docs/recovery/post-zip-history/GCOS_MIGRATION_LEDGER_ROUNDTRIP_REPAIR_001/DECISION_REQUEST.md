# Decision Request — Migration Ledger Roundtrip Repair 冻结控制文件处置

**任务编号：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001`  
**请求编号：** `DR-MLR-ROUNDTRIP-001`  
**状态：** `PENDING FOUNDER DECISION`  
**提出日期：** 2026-12-02  
**阻断原因：** 阶段 A 必须改变冻结账本控制文件及其配套冻结清单，当前授权不允许。

---

## 1. 请求摘要

独立审计 `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001` 判定当前账本不能安全支持 `UP → DOWN → UP`。修复这些 P0/P1 根因必须改变：

```text
infrastructure/db/postgres_migration_ledger_control.sql
docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RT_MIGRATION_HARNESS.py
docs/MIGRATION_EXECUTION_LEDGER.md
scripts/verify-migration-ledger.mjs
相关最终 SHA 清单/状态索引
```

其中控制文件在 `FINAL_SHA256.txt:24` 被冻结，执行器在 `FINAL_SHA256.txt:36` 被冻结。按任务书停止条件：

```text
如果必须改变冻结控制文件，停止并提交 Decision Request，不得自行修改。
```

当前未修改任何冻结文件，未连接数据库，未执行任何 SQL/Migration。

---

## 2. 必须修复的根因

| 编号 | 根因 | 所在文件 | 是否必然触及冻结文件 |
|---|---|---|---|
| MLR-P0-01 | APPLIED 主键只有 `migration_id`，方向盲 | 控制 SQL | 是 |
| MLR-P0-02 | `assert_allowed()` 未按方向查询 APPLIED | 控制 SQL | 是 |
| MLR-P0-03 | `attempt_begin()` 未按方向查询 APPLIED | 控制 SQL | 是 |
| MLR-P0-04 | DOWN `step_order` 非 UP 完全逆序 | 控制 SQL + harness | 是 |
| MLR-P0-05 | 既有 Down PASS 绕过 Ledger | harness/验收脚本 | 需重新建立真实 Ledger 生命周期 |
| MLR-P1-01 | 0001–0015 seed 与 0016–0022 harness 注册双源 | 控制 SQL + harness + 派生 ledger | 是 |
| MLR-P1-02 | 执行器忽略 `step_order`，按硬编码列表执行 | harness | 是 |
| MLR-P1-03 | `attempt_finish()` 可二次改写 UNKNOWN | 控制 SQL | 是 |
| MLR-P1-05 | UNKNOWN 全局阻断非结构约束 | 控制 SQL | 是 |
| MLR-P2-01 | `attempt_resolve()` 证据仅非空检查 | 控制 SQL | 是 |

---

## 3. 请求创始人选择

### 选项 A — 原地受控解冻并重冻结控制文件（推荐）

授权阶段 A 对 `infrastructure/db/postgres_migration_ledger_control.sql` 进行定向源码修复，并在修复后按既有治理方式重新冻结。

授权范围包括：

1. 将 APPLIED 唯一身份改为 `(migration_id, direction)` 或等价方向化状态表；
2. `assert_allowed()` / `attempt_begin()` / `mark_applied()` / `attempt_finish()` / `attempt_resolve()` 全部按 `(migration_id, direction)` 处理；
3. 明确合法状态转换 `UP → DOWN → UP`，禁止同方向重放；
4. 重算所有 DOWN `step_order` 为 UP 完全逆序，且同方向唯一；
5. 将 0001–0022 纳入单一权威注册来源；
6. 修改 `RT_MIGRATION_HARNESS.py`，按 registry 的 `direction + step_order` 排序执行，不再按硬编码列表替代排序；
7. `attempt_finish()` 只接受 `ATTEMPTING`，UNKNOWN 仅经 `attempt_resolve()` 终态化；
8. 增加全局 UNKNOWN 结构门禁或离线可证明的等价门禁；
9. 为 `attempt_resolve()` 增加可验证证据引用要求；
10. 更新派生 `docs/MIGRATION_EXECUTION_LEDGER.md`、`scripts/verify-migration-ledger.mjs` 与本轮 SHA 清单；
11. 完成后重新冻结并生成新的权威 SHA 清单。

选择此选项意味着明确承认：

```text
postgres_migration_ledger_control.sql 的当前 SHA f2bab425... 不再作为修复后权威 SHA；
修复后必须重新冻结，并保留旧 SHA 作为历史快照证据。
```

### 选项 B — 建立 successor 控制文件并转移权威来源

保留 `postgres_migration_ledger_control.sql` 为历史冻结快照，不原地修改；新建版本化 successor 控制文件（例如 `postgres_migration_ledger_control_v2.sql`）作为新的权威来源。

授权范围包括：

1. 新建 successor 控制 SQL，实现完整方向化生命周期；
2. 明确声明旧控制文件为 `HISTORICAL — NOT AUTHORITATIVE`；
3. 将 harness 指向 successor registry；
4. 将 0001–0022 全部纳入 successor 单一注册源；
5. 更新派生 ledger、校验器、最终 SHA 清单和状态索引；
6. 保留旧冻结 SHA 与旧文件作为历史证据。

选择此选项意味着明确承认：

```text
权威控制源发生转移；转移本身是治理决策，不是单纯新增文件。
```

### 选项 C — 不授权冻结文件变更

保持冻结控制文件不变，阶段 A 停止。后果：

```text
GCOS-MIGRATION-LEDGER-ROUNDTRIP-REPAIR-001 阶段 A: BLOCKED
完整 UP → DOWN → UP: 不支持
下一阶段交易功能开发: BLOCKED
既有 Down PASS: 仅 SQL 结构 Down PASS，不得解释为 Ledger 生命周期 PASS
```

---

## 4. 无论选择何项均保持的边界

```text
阶段 B 隔离数据库真实 Roundtrip: 仍未授权，需另行授权
生产数据库/Redis: NOT AUTHORIZED
SQL/DDL/DML 在阶段 A: NOT AUTHORIZED
现网 Migration 执行: NOT AUTHORIZED
生产部署: NOT AUTHORIZED
支付 Provider / 真实资金 / 邮件: NOT AUTHORIZED
商业发布: NOT READY
S6–S8: NOT AUTHORIZED
```

---

## 5. 授权后阶段 A 验收标准

创始人若选择 A 或 B，阶段 A 完成必须至少满足：

1. 冻结/受控 successor 的 0001–0022 注册 SHA 与磁盘文件 48/48 一致；
2. `step_order` UP 升序、DOWN 完全逆序、同方向唯一；
3. 离线状态机测试证明同方向重复执行阻断、不同方向合法执行允许；
4. 离线测试证明 `attempt_finish()` 不能改写 UNKNOWN；
5. 离线测试证明全局 UNKNOWN 阻断；
6. 离线测试证明 `attempt_resolve()` 缺证据/无 APPLIED/有 APPLIED 三类负向路径；
7. harness 排序由 registry 驱动，不再由硬编码列表替代；
8. 派生 ledger 与校验器覆盖 0001–0022；
9. 独立复审通过；
10. 新 SHA 清单与旧冻结清单关系清晰，历史 SHA 可追溯；
11. 阶段 B 仍明确标注 `NOT AUTHORIZED`。

---

## 6. 创始人决定

请勾选一项：

```text
☒ A — 原地受控解冻并重冻结控制文件
☐ B — 建立 successor 控制文件并转移权威来源
☐ C — 不授权冻结文件变更，阶段 A 保持 BLOCKED
```

补充约束（可选）：

```text
____________________________________________________________________
____________________________________________________________________
```

创始人签署：

```text
签署人：________________________
签署日期：____________________
```

> 本文件为待决请求，不代表任何授权已经生效，也不代表创始人已经签署。
