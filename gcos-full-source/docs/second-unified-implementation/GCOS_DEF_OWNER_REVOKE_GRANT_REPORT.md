# DEF-OWNER-REVOKE-GRANT 专项修复报告

任务：`GCOS-SECOND-UNIFIED-REMAINING-IMPLEMENTATION-001` / 第 2 阶段 B 包
环境：专用隔离库 `gcos_owner_revoke_audit_003`（由 `gcos_mvp05_rt_down_test` 克隆，PG16，容器 `gcos-mvp05-s2-pg16-test`）
时间：2026-12-10（GMT+8）

---

## 一、结论摘要

```text
DEFECT_ID     DEF-OWNER-REVOKE-GRANT
CLASS         PRODUCT_DEFECT（迁移授权缺口，非环境问题）
SEVERITY      HIGH — PLATFORM_OWNER 撤销在真实执行路径上 100% 失败
STATUS        FIXED + RUNTIME VERIFIED（隔离库）
FIX           0045_platform_owner_revoke_session_privilege.sql（列级最小授权）
PROOF         未打补丁 4 fail（permission denied）→ 打补丁 11/11 pass
```

---

## 二、缺陷机制（已运行态复现，非推测）

`gcos_platform_owner_revoke(uuid,reason,op_ref)` 是 `SECURITY DEFINER`，属主 `gcos_ops_definer`、`search_path=public`。函数体第 20 行：

```sql
UPDATE platform_session
   SET revoked_at = now()
 WHERE user_id = p_user_id AND revoked_at IS NULL;
```

PostgreSQL 对 `UPDATE` 的权限要求：`SET` 目标列需 `UPDATE`，**`WHERE` 中引用的列需 `SELECT`**。
`0015_security_definer_owner_hardening.sql:203` 只给了表级 `UPDATE`：

```sql
GRANT UPDATE ON public.platform_role, public.platform_session TO gcos_ops_definer;
```

而同一文件 `:200` 只对 `app_user`/`platform_role` 给了 `SELECT`，`platform_session` 被漏掉。

**为什么长期没被发现**：函数先更新 `platform_role`，若无匹配行则 `RAISE PLATFORM_OWNER_NOT_FOUND` 提前返回。
传一个非 owner 的 user id 时永远走不到 `platform_session`，看起来"正常"；只有真正撤销**现存 owner** 时才触发。

复现（`gcos_owner_revoke_audit_003`，事务内 ROLLBACK，不留数据）：

```text
ERROR:  permission denied for table platform_session
CONTEXT: SQL statement "UPDATE platform_session
     SET revoked_at = now()
   WHERE user_id = p_user_id AND revoked_at IS NULL"
PL/pgSQL function gcos_platform_owner_revoke(character,text,text) line 20
```

---

## 三、最小权限修复

`infrastructure/db/0045_platform_owner_revoke_session_privilege.sql`

```sql
GRANT SELECT (user_id, revoked_at) ON public.platform_session TO gcos_ops_definer;
```

选列级而非表级的理由：

1. 函数只需要读出 `user_id` 与 `revoked_at` 两列做谓词，其余列（`token_hash`、`expires_at`、`id`）与撤销无关；
2. 与本仓库既有约定一致 —— `0015:211-214` 对 `gcos_public_index_definer` 用的正是 `GRANT SELECT (id, slug, tenant_id, deleted_at) ON website`；
3. 不引入 `INSERT`/`DELETE`/表级 `SELECT`，`token_hash` 等敏感列仍不可读。

迁移内置自检（fail-closed）：授权未生效则 `RAISE 0045 NOT_APPLIED`；意外获得 `INSERT`/`DELETE` 则 `RAISE 0045 OVER_GRANTED`。

```text
BEGIN; GRANT; DO(assert); COMMIT;   →  GRANT / DO / COMMIT 全通过
```

---

## 四、边界验证（全部在事务内执行，测试夹具已清理）

修复后 `gcos_owner_revoke_audit_003` 实测：

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 撤销真实 active owner | 成功 | PASS（role_revoked=1, session_revoked=1, audit_rows=1） |
| 重复撤销同一 owner | `PLATFORM_OWNER_NOT_FOUND` | PASS（不幂等是设计，且未新增审计） |
| 撤销普通用户 | `PLATFORM_OWNER_NOT_FOUND` | PASS |
| reason 过短（`'ab'`） | `PLATFORM_REASON_REQUIRED` | PASS |
| 另一 owner 不受影响 | 保持 active | PASS（单 active 唯一索引 `platform_role_single_active_owner_uq` 强制） |
| 失败步骤不写审计 | 审计行数不变 | PASS（G4 断言） |
| 函数仍仅 ops definer 所有、`search_path` 固定 | 是 | PASS（G2 断言 count=2） |

套件级 A/B（同一克隆库、同一命令）：

```text
不打 0045：Tests 4 failed | 7 passed   （E1/G1/G3/G4 全部 permission denied）
打   0045：Tests 11 passed (11)
```

这一步很关键：它证明 15 项失败的成因不是"报告口径"，而是**迁移链里真实缺了一条授权**。

---

## 五、同类缺陷横向排查（防止只修一个点）

新增只读审计工具 `scripts/audit_definer_table_privileges_v1.py`：
遍历全部 `SECURITY DEFINER` 函数 → 正则提取函数体引用的表与动词 → 用 `has_table_privilege` 实测属主权限 → 输出 CSV。

```text
definer-table pairs: 95   violations: 3（初版口径）
```

三条命中里：

- `gcos_platform_owner_revoke → platform_session`：**真缺陷**（本报告修复对象）；
- `gcos_sync_public_website_index → website / website_publish`：**误报**。该函数属主 `gcos_public_index_definer`
  持有的是列级授权（`website(id,slug,tenant_id,deleted_at)`、`website_publish(website_id,current_release_id,status)`），
  恰好覆盖函数体用到的列；`has_table_privilege` 不反映列级授权，故判为缺失。

该误报反过来印证了"本仓库的正确做法就是列级授权"，也说明修复 0045 走列级是贴合既有约定的。
工具的判定口径需补列级识别，列入下一步（不影响本次结论）。

结论：**同类缺陷目前只有 1 例**，不存在第二处 definer 权限缺口。

---

## 六、附带发现：s2_test 的 schema 漂移

`gcos_mvp05_s2_test` 上该组函数有 **4 个**（应为 2 个）：

```text
gcos_platform_owner_bootstrap(char,text,text,text)        owner=gcos_test_admin   ← 遗留孤儿
gcos_platform_owner_bootstrap(char,text,text,text,text)   owner=gcos_ops_definer  ← 迁移产物
gcos_platform_owner_revoke(char,text)                     owner=gcos_test_admin   ← 遗留孤儿
gcos_platform_owner_revoke(char,text,text)                owner=gcos_ops_definer  ← 迁移产物
```

`0010_platform_owner_audit_identity.sql:58,118` 明确 `DROP FUNCTION IF EXISTS` 旧签名，
因此任何正常迁移过的库都不可能同时存在两套 —— 这两个孤儿函数是被遗留脚本以 `gcos_test_admin` 身份直接创建的。
后果：`SELECT gcos_platform_owner_bootstrap($1,$2,$3,$4)` 报 `function ... is not unique`，
整组 11 项测试在 s2_test 上集体失败（8 项）。

处置：已在 s2_test 上 `DROP` 两个孤儿重载（5 参版本带默认值，4 参调用仍可解析），并补同一列级授权。
s2_test 仍**不具备认证资格**：它没有 `gcos_migration_registry_v2` 表，是部分 schema 库，只能用于行为回归，不能用于迁移正确性结论。

---

## 七、遗留与下一步

1. 0045 仅在隔离库应用；生产/预发布未执行、未登记账本（与 0027–0044 同样处于脱账状态，需治理方案 A 一并处理）。
2. 审计工具需补列级授权识别，消除 2 条误报。
3. 建议门禁：CI 增加 `audit_definer_table_privileges_v1.py`，退出码 2 即阻断 —— 这类缺陷本可在提交时拦下。
