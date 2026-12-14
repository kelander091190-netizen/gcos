# GCOS PostgreSQL Migration Ledger Execution Plan — 26C 配套方案

- 任务：GCOS-MVP05-S2-POSTGRES-SECURITY-PATCH-AUTHORING-001 / 26C
- 类型：IMPLEMENTATION PREPARATION / FILE CREATION ONLY
- 状态：**BLOCKED — 26C 权限矩阵停止条件已触发**
- 本文件状态：方案已创建；未连接数据库、未执行 SQL、未执行 Migration。

> 重要：本方案只描述账本控制的设计与未来授权执行方式。它不授权任何数据库连接、SQL 执行或 Migration 执行。26C 的最终状态为 BLOCKED，原因是 26B 的 26 个 SECURITY DEFINER 函数矩阵与真实 Migration 定义存在第 27 个函数 `gcos_sync_public_website_index()` 的冲突，详见 `26C_SECURITY_PATCH_AUTHORING_REPORT.md`。

---

## 1. 目标

把 26B 中关于 0009/0010 防重放、版本账本、SHA 绑定、事务结果记录与失败恢复边界的要求，转化为：

1. 可审查的 Markdown 执行方案（本文件）；
2. 可计算 SHA-256 的 SQL 控制文件 `infrastructure/db/postgres_migration_ledger_control.sql`；
3. 与 G0–G18 门禁衔接的执行顺序与停止规则。

本阶段不创建任何运行时账本表，不在数据库中插入任何数据，也不验证账本控件的运行态行为。

---

## 2. 权威依据

| 依据 | 用途 |
|---|---|
| 26B §2 | Migration 依赖顺序 |
| 26B §7 | G0–G18 门禁 |
| 26-A §防重放门禁 | 0009 不得在 0010 后重放 |
| `M26_MIGRATION_SHA256.csv` | 0001–0014 Up/Down SHA-256 基线 |
| `0014a_cart_guard_fix.sql` / `.down.sql` | 26C 新增补丁 SHA-256 |
| 26C 停止条件 | 未知事务结果不得重试；冲突不得猜测补齐 |

---

## 3. 账本对象

控制文件创建以下对象；本阶段只写文件，不执行：

| 对象 | 作用 |
|---|---|
| `public.gcos_migration_sha_registry` | Migration 唯一标识、方向、文件路径、期望 SHA-256 |
| `public.gcos_migration_applied` | 已提交应用的 Migration 状态；与 Migration 同事务写入 |
| `public.gcos_migration_attempt` | 外部编排连接记录尝试、成功、失败、UNKNOWN 与人工恢复证据 |
| `gcos_migration_assert_no_unknown_attempt` | UNKNOWN 未解决时阻断新尝试 |
| `gcos_migration_validate_registry` | 注册 existence 与 SHA 精确匹配 |
| `gcos_migration_assert_allowed` | 执行前门禁：SHA、已应用、0009/0010 防重放、开放 attempt |
| `gcos_migration_attempt_begin` | 外部连接开启 attempt |
| `gcos_migration_mark_applied` | Migration 事务内原子记录 APPLIED |
| `gcos_migration_attempt_finish` | 外部连接记录 SUCCEEDED / FAILED / UNKNOWN |
| `gcos_migration_attempt_resolve` | 创始人授权后人工解决 UNKNOWN |
| `gcos_migration_registry_seed` | 幂等写入注册表；SHA 冲突 fail-closed |

所有函数均为普通 INVOKER 函数，**不是 SECURITY DEFINER**，且在创建后 `REVOKE ALL ... FROM PUBLIC`。它们不改变 26B 正在审查的 DEFINER Owner/ACL 矩阵。

---

## 4. Migration 唯一标识与 SHA 绑定

唯一标识格式：

```text
<migration_id>:<UP|DOWN>
```

示例：

```text
0009_platform_owner_lifecycle:UP
0010_platform_owner_audit_identity:UP
0014a_cart_guard_fix:UP
```

关键 SHA-256：

| Migration | Direction | 文件 | SHA-256 |
|---|---|---|---|
| 0009_platform_owner_lifecycle | UP | `infrastructure/db/0009_platform_owner_lifecycle.sql` | `e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0` |
| 0010_platform_owner_audit_identity | UP | `infrastructure/db/0010_platform_owner_audit_identity.sql` | `b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94` |
| 0014a_cart_guard_fix | UP | `infrastructure/db/0014a_cart_guard_fix.sql` | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` |
| 0014a_cart_guard_fix | DOWN | `infrastructure/db/0014a_cart_guard_fix.down.sql` | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` |

注册表同时包含 0001–0014 的全部 Up/Down SHA，来源为 `M26_MIGRATION_SHA256.csv`，不凭记忆填写。

---

## 5. 两阶段执行协议

### 5.1 阶段 A — 外部连接开启 attempt

由编排器使用独立连接调用：

```sql
SELECT public.gcos_migration_attempt_begin(
  '0009_platform_owner_lifecycle',
  'UP',
  'e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0',
  'EVIDENCE_REF'
);
COMMIT;
```

该连接必须立即提交。这样即使后续 Migration 回滚，attempt 记录仍然保留。

### 5.2 阶段 B — Migration 事务内执行

在目标 Migration 事务中，按以下顺序：

1. `SELECT public.gcos_migration_assert_allowed(migration_id, direction, sha);`
2. 执行对应 Migration 文件；
3. `SELECT public.gcos_migration_mark_applied(migration_id, direction, sha, evidence_ref);`
4. 提交事务。

`gcos_migration_applied` 与 Migration 处于同一事务，因此：

- 提交成功 → APPLIED 行与 Migration DDL 同时可见；
- 回滚 → 两者都不可见；
- 外部 attempt 仍保留并可记录 FAILED 或 UNKNOWN。

### 5.3 阶段 C — 外部连接关闭 attempt

```sql
SELECT public.gcos_migration_attempt_finish(
  <attempt_id>, 'SUCCEEDED' | 'FAILED' | 'UNKNOWN',
  <sqlstate>, <error_message>, <evidence_ref>
);
COMMIT;
```

- `SUCCEEDED` 必须存在匹配 APPLIED 行；
- `FAILED` 必须不存在匹配 APPLIED 行；
- `UNKNOWN` 不推断结果，不自动重试。

---

## 6. 0009/0010 防重放规则

### 6.1 禁止 0009 在 0010 后重放

若满足以下条件，`gcos_migration_assert_allowed` 与 `gcos_migration_attempt_begin` 均抛出 `MIGRATION_REPLAY_FORBIDDEN_AFTER_0010`：

- `migration_id = '0009_platform_owner_lifecycle'`
- `direction = 'UP'`
- `public.gcos_migration_applied` 已有 `0010_platform_owner_audit_identity:UP`

原因：0009 定义旧 4 参 bootstrap / 2 参 revoke 函数；0010 已 DROP 旧签名并建立 5 参 / 3 参新签名。重放 0009 会重新产生旧签名并遮蔽新签名，造成 actor identity spoofing 风险。

### 6.2 0010 前置条件

执行 `0010_platform_owner_audit_identity:UP` 前必须已应用 `0009_platform_owner_lifecycle:UP`，否则抛出 `MIGRATION_PRECONDITION_FAILED`。

### 6.3 SHA 不一致禁止误判已执行

若 `migration_id` 已有 APPLIED 行但 SHA 与当前文件不同，抛出 `MIGRATION_SHA_MISMATCH`。不得把“同编号不同内容”的 Migration 视为已执行。

### 6.4 同 SHA 也禁止重放

若同一 `migration_id` 已应用且 SHA 相同，抛出 `MIGRATION_ALREADY_APPLIED`。账本刻意不支持幂等重放。

---

## 7. UNKNOWN 事务结果处理

### 7.1 记录 UNKNOWN 的场景

包括但不限于：

- 数据库提交后连接断开，编排器未收到确认；
- 客户端超时但服务器可能已经提交；
- 网络中断、进程崩溃、日志中断导致无法证明事务结果。

### 7.2 立即停止规则

任何 attempt 被记录为 `UNKNOWN` 后：

- 不得自动重试；
- 不得自动执行 Down；
- 不得跳过该 Migration；
- 不得启动后续 Migration；
- `gcos_migration_assert_no_unknown_attempt` 会阻断同 `migration_id/direction` 的新 attempt。

### 7.3 人工检查边界

只有在创始人另行授权后，DBA 才能：

1. 以迁移管理员或 superuser 连接；
2. 查询 `gcos_migration_applied` 与数据库 catalog；
3. 对照服务器日志、DDL 结果与证据文件；
4. 使用 `gcos_migration_attempt_resolve(attempt_id, 'SUCCEEDED'|'FAILED', evidence_ref)` 记录结论；
5. 重新执行 G0–G18 对应门禁。

`SUCCEEDED` 解析必须有匹配 APPLIED 行；`FAILED` 解析必须无匹配 APPLIED 行。否则抛出 `MIGRATION_RESOLUTION_INCONSISTENT`。

---

## 8. 失败恢复与重新授权边界

| 场景 | 允许动作 | 禁止动作 |
|---|---|---|
| Migration 明确返回错误且事务回滚 | 记录 FAILED，保留证据，停止 | 自动重试、跳过、自动 Down |
| Migration 成功且 APPLIED 行存在 | 记录 SUCCEEDED，进入下一门禁 | 再次执行同一迁移 |
| 结果未知 | 记录 UNKNOWN，停止全部后续动作 | 猜测、重试、人工直接改账本 |
| SHA 不匹配 | 停止，报告文件与基线差异 | 覆盖注册表、修改冻结文件 |
| 0009 后发现 0010 已应用 | 停止并报告重放风险 | 强行重放 0009 |
| 创始人授权人工恢复 | 按 §7.3 执行 | 绕过证据要求 |

---

## 9. 与 G0–G18 的衔接

1. **G0**：创始人授权、依据 SHA 一致、隔离容器健康、备份前置问题解决。
2. **G3**：0002–0007 执行时使用账本；应用连接保持断开。
3. **G5/G6**：0009/0010 严格按 §6 执行；0010 后禁止重放 0009。
4. **G9/G10**：先 `0014a:UP`，再冻结 `0014:UP`；不得修改冻结原件。
5. **G11**：0015 依赖 26B 权限矩阵修订完成；26C 当前 BLOCKED，未创建 0015。
6. **G12**：验收 SQL 依赖 27 个 DEFINER 函数冲突解决；26C 当前未创建验收 SQL。
7. **G13–G18**：只有在 G12 PASS 且创始人批准对应事项后才可继续。

---

## 10. 本阶段明确未执行

- 未连接任何 PostgreSQL 实例；
- 未执行任何 SQL、Migration、VACUUM、ANALYZE；
- 未创建账本表、函数或任何数据库对象；
- 未插入、更新或删除任何数据；
- 未修改 0001–0014 冻结 Migration；
- 未修改源码、CartModule、`database.module.ts`；
- 未清理容器、卷、测试数据或旧备份。

---

## 11. 结论

账本方案与控制 SQL 已完成文件级准备，但 26C 整体因 26B 权限矩阵与真实 Migration 定义冲突而处于 **BLOCKED**。在创始人批准修订 26B 的 26 函数矩阵、明确 `gcos_sync_public_website_index()` 的 Owner/ACL 归属之前，不得创建 0015 补丁或 G12 验收 SQL，也不得进入任何数据库执行阶段。
