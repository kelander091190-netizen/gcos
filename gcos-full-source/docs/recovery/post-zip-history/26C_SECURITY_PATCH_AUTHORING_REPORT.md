# GCOS-MVP05-S2-POSTGRES-SECURITY-PATCH-AUTHORING-001 — 26C 安全补丁与执行脚本准备报告

- 任务序号：26C
- 任务类型：IMPLEMENTATION PREPARATION / FILE CREATION ONLY
- 依据：26-A、26A1、26A2、26A3、26B
- 日期：2026-11-28
- 最终状态：**BLOCKED — STOP CONDITION TRIGGERED**

> 本报告的 BLOCKED 只表示 26C 发现强制停止条件，因此未创建受影响的 0015 与 G12 验收文件。它**不表示** PostgreSQL Runtime PASS，也**不表示**数据库执行已授权。本轮未连接任何数据库、未执行任何 SQL 或 Migration。

---

## 1. 执行摘要

### 1.1 已创建文件

| # | 文件 | 状态 |
|---:|---|---|
| 1 | `infrastructure/db/0014a_cart_guard_fix.sql` | CREATED / STATIC CHECK PASS |
| 2 | `infrastructure/db/0014a_cart_guard_fix.down.sql` | CREATED / STATIC CHECK PASS |
| 3 | `infrastructure/db/postgres_migration_ledger_control.sql` | CREATED / STATIC CHECK PASS |
| 4 | `docs/recovery/post-zip-history/postgres_migration_ledger_execution_plan.md` | CREATED / STATIC CHECK PASS |
| 5 | `docs/recovery/post-zip-history/26C_SECURITY_PATCH_AUTHORING_REPORT.md` | CREATED |
| 6 | `GCOS_BACKUP_SYSTEM/26C_SECURITY_PATCH_SHA256.csv` | CREATED |

### 1.2 未创建文件

| 文件 | 原因 |
|---|---|
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | 26B 26 函数矩阵与真实 Migration 定义冲突，停止条件触发 |
| `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 同上；且 Down 必须随 Up 的安全模型确定后才能编写 |
| `infrastructure/db/postgres_security_acceptance.sql` | G12 要求 26 个 SECURITY DEFINER 函数精确匹配；当前运行态真实对象至少 27 个，无法在不猜测的前提下编写 |

### 1.3 本轮禁止事项执行情况

- 未连接 PostgreSQL；
- 未执行 SQL、Migration、T1–T12 或回归测试；
- 未修改 0001–0014 冻结 Migration；
- 未修改源码、`CartModule`、`database.module.ts`；
- 未修改 PRD、ADR、冻结决策文件；
- 未进行数据库角色、密码、权限或数据操作；
- 未清理容器、数据卷或旧备份；
- 未操作 Provider、支付、Fee、Ledger。

---

## 2. 只读基线与授权边界核验

### 2.1 新增路径检查

编写前逐一确认九个允许新增路径均不存在；未覆盖任何已有文件。

### 2.2 冻结文件 SHA 对照

| 基线 | 文件数 | 结果 |
|---|---:|---|
| `M26_MIGRATION_SHA256.csv` 所列 0001–0014 Up/Down | 30 | 30/30 SAME，0 MISMATCH |
| 25 / 26-A / 26A1 / 26A2 / 26A3 / 26B 报告 | 6 | 6/6 SAME |
| `GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` | 1 | SAME |

结论：冻结文件 SHA 与基线一致；该停止条件未触发。

---

## 3. 强制停止条件详情

### 3.1 冲突描述

26B §4 声明“26 个 SECURITY DEFINER 函数最终 ACL 矩阵”，并在 §6.1 要求 G12 期望查询返回 26 行。26A1 的目标运行态唯一函数数也是 26，枚举范围为 0006、0007、0009/0010、0013/patch、0014。

但真实 Migration 中：

- `infrastructure/db/0011_website_builder.sql` 第 270–271 行定义：
  `gcos_sync_public_website_index() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public`；
- `0012_website_public_index_acl.sql` 明确说明该函数为 `SECURITY DEFINER`，且没有修改其 Owner、ACL 或 `prosecdef`；
- 26B 的 G7 仍要求执行 0011→0012。

因此，在 0011 执行后，catalog 查询 `WHERE n.nspname='public' AND p.prosecdef` 至少返回 27 个目标运行态函数：

```text
0006: gcos_sync_public_store_index()
0007: 14 个平台函数
0009/0010 目标态: gcos_platform_owner_bootstrap / gcos_platform_owner_revoke
0011: gcos_sync_public_website_index()   <-- 26B/26A1 矩阵未纳入
0013/patch 目标态: 9 个 Quote/Fee 函数
```

### 3.2 为什么必须停止

1. 任务要求“26 个 SECURITY DEFINER 函数数量与清单精确匹配”，而真实定义至少 27 个。
2. 任务明确禁止“自行解决涉及业务含义的冲突”。
3. `gcos_sync_public_website_index()` 的 Owner/ACL 归属需要创始人或 26B 修订明确批准；不能由本轮猜测为 `gcos_public_index_definer` 或任何其他 Owner。
4. 0015 的函数 Owner/ACL、0015 Down 与 G12 验收 SQL 均直接依赖该函数矩阵。

因此按停止条件，本轮不创建 0015 Up/Down 与 `postgres_security_acceptance.sql`。

### 3.3 解除 BLOCKED 所需决策

必须先在 26B 修订或创始人授权中明确：

1. `gcos_sync_public_website_index()` 是否纳入正式 DEFINER 矩阵；
2. 其 Owner 是 `gcos_public_index_definer`、`gcos_platform_definer` 还是其他已批准角色；
3. 其 PUBLIC / `gcos_app` / `gcos_test_app` EXECUTE 终态；
4. 其 `search_path` 是否保持 `public`；
5. G12 断言数量改为 26 还是 27；
6. 0006 与 0011 两个 trigger 函数是否共用同一 Owner，还是按对象拆分。

---

## 4. 0014a 补丁实现与静态检查

### 4.1 已实现内容

`0014a_cart_guard_fix.sql`：

- 显式断言 `public.tenant`、`public.store`、`public.product`、`public.quote`、`public.gcos_tenant_id()`、角色 `gcos_app` 存在；
- 使用 `to_regclass()` 与 catalog 变量，不使用 `'public.*'::regclass` 字面量转换；
- 校验 `public.product(id, store_id, tenant_id)` 均为 `CHAR(26)`；
- 若 `product_id_store_tenant_uq` 不存在，创建 `UNIQUE (id, store_id, tenant_id)`；
- 若已存在，验证 `contype='u'`、`conkey` 精确匹配、已验证、非 deferrable、backing index 归属正确；
- 其他关系上出现同名 constraint 或同名 public index 时 Fail-Closed；
- 不修改冻结 `0014_cart.sql`。

`0014a_cart_guard_fix.down.sql`：

- 要求 `public.product` 存在；
- 要求 `public.cart` 与 `public.cart_item` 已由冻结 0014 Down 删除；
- 若 constraint 定义与 0014a Up 创建的不一致，拒绝 DROP；
- 检查 FK 仍引用该唯一键时 Fail-Closed；
- 检查非内部 catalog 依赖仍存在时 Fail-Closed；
- 仅删除 `product_id_store_tenant_uq`，不触碰其他 Migration 对象。

### 4.2 静态检查结果

| 检查 | Up | Down |
|---|---|---|
| `BEGIN;` / `COMMIT;` | 1 / 1 | 1 / 1 |
| `$$` 配对 | 2（成对） | 2（成对） |
| `'public.<obj>'::regclass` 字面量转换 | 0 | 0 |
| `to_regclass(` 使用 | 5 | 3 |
| Fail-Closed `RAISE EXCEPTION` | 16 | 7 |
| 修改 `public.product` 的 ALTER | 1 | 1 |
| 触碰 `public.cart/cart_item` 的 DDL | 0 | 0 |

结论：文件级静态结构与 Fail-Closed 设计检查 PASS。该结论不代表运行态 PASS。

---

## 5. 版本账本实现与静态检查

### 5.1 已实现内容

`postgres_migration_ledger_control.sql` 创建：

- `gcos_migration_sha_registry`：唯一 Migration ID、方向、文件路径、期望 SHA；
- `gcos_migration_applied`：与 Migration 同事务写入的已应用状态；
- `gcos_migration_attempt`：外部连接记录 attempt、SUCCEEDED、FAILED、UNKNOWN 与人工恢复证据；
- 8 个普通 INVOKER 函数，全部 `REVOKE ALL ... FROM PUBLIC`；
- 注册表种子 32 行，覆盖 0001–0014 Up/Down 与 0014a Up/Down。

关键防重放规则：

- `0009_platform_owner_lifecycle:UP` 在 `0010_platform_owner_audit_identity:UP` 已应用后，抛出 `MIGRATION_REPLAY_FORBIDDEN_AFTER_0010`；
- 同 Migration ID 不同 SHA，抛出 `MIGRATION_SHA_MISMATCH`；
- 同 Migration ID 相同 SHA 重放，抛出 `MIGRATION_ALREADY_APPLIED`；
- 存在未解决 UNKNOWN attempt，抛出 `MIGRATION_OUTCOME_UNKNOWN`；
- UNKNOWN 只能通过创始人授权后的 `gcos_migration_attempt_resolve()` 加证据人工解决；
- `0010:UP` 必须在 `0009:UP` 已应用后执行。

### 5.2 静态检查结果

| 检查 | 结果 |
|---|---|
| 文件大小 | 25,492 bytes |
| 行数 | 567 |
| `BEGIN;` / `COMMIT;` | 1 / 1 |
| `CREATE OR REPLACE FUNCTION` | 8 |
| `REVOKE ALL ON FUNCTION ... FROM PUBLIC` | 8 |
| `GRANT ... TO PUBLIC` | 0 |
| `SECURITY DEFINER` 函数创建 | 0（仅头部注释说明“不使用”） |
| 注册表种子行 | 32 |
| lowercase hex(64) SHA 字面量 | 32 |
| 自比较占位/无效条件 | 0 |

结论：文件级静态结构与防重放规则检查 PASS。该结论不代表运行态 PASS。

---

## 6. 权限矩阵逐项核对结果

| 要求 | 结果 |
|---|---|
| 五个专用 Owner | 设计已读取，但未落地到 0015（BLOCKED） |
| 全部 Owner NOLOGIN / NOSUPERUSER | 未实现 / 未验证 |
| 仅 `gcos_platform_definer_rls` BYPASSRLS | 未实现 / 未验证 |
| 不建立临时 Owner 成员关系 | 未实现 / 未验证 |
| 逐 Owner 最小表权限 | 未实现 / 未验证 |
| 26 个 SECURITY DEFINER 函数 Owner/ACL | BLOCKED：真实对象至少 27 个 |
| PUBLIC EXECUTE 关闭 | 未实现 / 未验证 |
| `gcos_test_app` EXECUTE 关闭 | 未实现 / 未验证 |
| `gcos_app` 仅保留矩阵允许的 21 个函数 | 未实现 / 未验证 |
| 两项嵌套 EXECUTE GRANT | 未实现 / 未验证 |
| 应用连接前 Owner/ACL/RLS/proconfig 验收 | 未实现 / 未验证 |
| 0015 Down fail-closed no-op | 未实现 / 未验证 |

---

## 7. 新增文件 SHA-256 / 大小 / 路径

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0014a_cart_guard_fix.sql` | 7,457 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` |
| `infrastructure/db/0014a_cart_guard_fix.down.sql` | 4,978 | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` |
| `infrastructure/db/postgres_migration_ledger_control.sql` | 25,492 | `0512b2a8b502c7f11ec158715464148b0cc816d87f384f70f67a8c4f0884cf47` |
| `docs/recovery/post-zip-history/postgres_migration_ledger_execution_plan.md` | 9,754 | `5df926c204bd4ed200abee2767734f28c2aeca18f6fb0727cf19de9586807954` |
| `docs/recovery/post-zip-history/26C_SECURITY_PATCH_AUTHORING_REPORT.md` | 见 CSV | 见 CSV |
| `GCOS_BACKUP_SYSTEM/26C_SECURITY_PATCH_SHA256.csv` | 见目录列表 | 自引用 SHA 不适用 |

CSV 路径：`GCOS_BACKUP_SYSTEM/26C_SECURITY_PATCH_SHA256.csv`。  
CSV 对未创建文件记录 `NOT_CREATED` 与停止原因，不填写猜测 SHA。

---

## 8. 未解决问题与阻塞事项

1. 26B 必须修订或由创始人批准第 27 个 SECURITY DEFINER 函数 `gcos_sync_public_website_index()` 的 Owner/ACL/search_path 归属。
2. 0015 Up/Down 未创建，五个 Owner 与 26/27 函数矩阵未落地。
3. `postgres_security_acceptance.sql` 未创建，G12 无法执行。
4. 版本账本 SQL 与方案已创建，但未在任何数据库中执行。
5. 永久备份未执行：此前滚动备份命令因需删除最旧受管备份已被明确拒绝；本轮无新增授权。
6. 数据库执行、T1–T12、CartModule 切换、源码修改、支付/Fee/Ledger/Provider 操作均仍 BLOCKED。

---

## 9. 明确声明

- 本轮未连接任何 PostgreSQL 实例；
- 本轮未执行任何 SQL；
- 本轮未执行任何 Migration；
- 本轮未创建数据库表、角色、函数、策略或数据；
- 本轮未修改任何既有文件；
- 本轮所有 SQL 文件均为 FILE CREATION ONLY / NOT EXECUTED。

---

## 10. 最终状态

**BLOCKED — STOP CONDITION TRIGGERED**

该状态不表示 PostgreSQL Runtime PASS，也不表示数据库执行授权。唯一完成的 PASS 是文件级静态结构检查；数据库侧继续 BLOCKED，等待创始人先解决 26B 的 DEFINER 函数清单冲突。
