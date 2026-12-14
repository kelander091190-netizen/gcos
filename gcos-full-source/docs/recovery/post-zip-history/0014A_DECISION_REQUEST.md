# Decision Request — DR-0014A-OIDVECTOR

- 文件：`0014A_DECISION_REQUEST.md`
- 关联任务：`GCOS-MVP05-S2-0014A-OIDVECTOR-TYPE-COMPATIBILITY-REMEDIATION-DESIGN-001`
- 关联 B 阶段任务：`GCOS-MVP05-S2-B-FULL-UP-MIGRATION-EXECUTION-001`
- 日期：2026-11-28
- 状态：**AWAITING FOUNDER DECISION**
- 决策对象：是否批准 0014a 单行类型兼容性修复方案，并授权后续受控实施流程

---

## 一、背景

B 阶段在正确隔离库、正确 SHA、正确连接身份下真实执行冻结账本 step 1–17。

- step 1–14：全部 Migration 退出码 0，已提交。
- step 15 `0014a_cart_guard_fix`：退出码 3，事务回滚。
- step 16–17：未执行。
- 当前数据库仍为 step 14 状态，已由 `B_FINAL_STATE_VERIFICATION.log` 证明。

失败原因不是对象缺失或权限不足，而是 `0014a_cart_guard_fix.sql` 第 62 行存在系统目录类型不兼容：

```sql
AND p.proargtypes = '{}'::oid[];
```

`pg_proc.proargtypes` 是 `oidvector`，右侧是 `oid[]`，PostgreSQL 无对应比较操作符。

---

## 二、决策选项

### 选项 A（推荐）：批准单行 `pronargs = 0` 修复方案

将唯一一行替换为：

```sql
AND p.pronargs = 0;
```

预期新文件 SHA-256：

```text
adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed
```

配套要求：

1. 本 DR 只批准修复方案本身，不直接授权执行；
2. 正式文件修改、账本 SHA 更新、SHA 清单重冻结必须另开受控任务；
3. 续跑 step 15–17 必须再次单独授权；
4. G12、T1–T12、CartModule 切换仍需各自独立授权。

### 选项 B：批准显式转换方案

将唯一一行替换为：

```sql
AND p.proargtypes::oid[] = '{}'::oid[];
```

优点：继续直接检查 `proargtypes` 内部零参数向量。

缺点：依赖显式 `oidvector -> oid[]` 转换，比选项 A 多一层系统目录类型耦合；预期新 SHA 需重新计算，当前草案未冻结该方案。

### 选项 C：不批准修复，保持 B 阶段停止态

- 0014a 正式文件不变；
- 账本不变；
- 数据库保持 step 14；
- step 16–17 及后续测试继续不执行。

---

## 三、推荐意见

推荐 **选项 A**。

理由：

1. 改动最小：仅 1 行、1 个谓词；
2. 语义等价：`gcos_tenant_id()` 在 0001 中明确定义为零参数函数；
3. 类型安全：不依赖 `oidvector` 字面量或数组转换；
4. 边界不变：不改变事务、幂等分支、权限、角色、ACL 或 RLS；
5. 可审计：预期新 SHA 可精确计算并独立复核。

---

## 四、批准范围说明

创始人如批准选项 A，仅表示同意采用该修复方向。它**不自动表示**以下任何事项已获授权：

- 修改正式 `infrastructure/db/0014a_cart_guard_fix.sql`；
- 更新 `postgres_migration_ledger_control.sql`；
- 连接数据库或执行 SQL；
- 执行 step 15、16、17；
- 执行 Down、清理数据库或重建容器/卷；
- 执行 G12、T1–T12；
- 修改应用源码或切换 CartModule；
- 修改备份保留策略或删除旧备份。

上述事项必须由创始人另行明确授权。

---

## 五、需要创始人回答的问题

请创始人选择：

- **批准 A**：采用 `p.pronargs = 0` 单行修复方案；
- **批准 B**：采用 `p.proargtypes::oid[] = '{}'::oid[]` 方案；
- **批准 C**：不修复，保持停止态；
- **其他**：给出其他指定方案。

---

## 六、关联证据

- `docs/recovery/post-zip-history/0014A_OIDVECTOR_DEFECT_ANALYSIS_REPORT.md`
- `docs/recovery/post-zip-history/0014A_MINIMAL_PATCH_DRAFT.diff`
- `docs/recovery/post-zip-history/0014A_ADR_DRAFT.md`
- `GCOS_BACKUP_SYSTEM/B_STEP_15_0014a_cart_guard_fix.log`
- `GCOS_BACKUP_SYSTEM/B_FINAL_STATE_VERIFICATION.log`
- `GCOS_BACKUP_SYSTEM/0014A_OIDVECTOR_REMEDIATION_SHA256.csv`

---

## 七、当前状态

**AWAITING FOUNDER DECISION**
