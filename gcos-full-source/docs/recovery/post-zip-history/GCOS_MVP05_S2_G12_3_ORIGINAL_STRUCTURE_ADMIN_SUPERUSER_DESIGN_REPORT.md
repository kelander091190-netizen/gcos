# GCOS G12-3 原始结构适配型 SUPERUSER 断言设计报告

- 文件：`GCOS_MVP05_S2_G12_3_ORIGINAL_STRUCTURE_ADMIN_SUPERUSER_DESIGN_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-ORIGINAL-STRUCTURE-ADMIN-SUPERUSER-DESIGN-001`
- 类型：READ-ONLY DESIGN REVIEW
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`（只读，不修改）
- 当前 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 最终状态：**DESIGN COMPLETE**

> 本报告只针对当前正式 G12-3 的**原始结构**设计独立 migration admin SUPERUSER 断言。此前递归设计报告中的 `v_admin_roles`、`v_runtime_roles`、递归 CTE、JSONB `v_audit`、runtime-only MEMBER/USAGE 方案均**不是正式文件现有结构**，未被当作前置条件。

---

## 一、正式文件 SHA 复核

只读命令：

```bash
sha256sum "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql"
```

输出：

```text
335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f *E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql
```

结论：SHA 与任务给定值一致，正式文件未修改。

---

## 二、实际结构证据

### 2.1 G12-3 原文（第 288–345 行）

```sql
-- ---------------------------------------------------------------------------
-- G12-3: Owner attributes and memberships.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('gcos_platform_definer_rls', TRUE),
      ('gcos_platform_definer', FALSE),
      ('gcos_ops_definer', FALSE),
      ('gcos_public_index_definer', FALSE),
      ('gcos_s1_owner', FALSE)
    ) AS v(rolname, expect_bypassrls)
  LOOP
    SELECT * INTO v_role FROM pg_roles WHERE rolname=r.rolname;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: Owner role % missing', r.rolname USING ERRCODE='55000';
    END IF;
    IF v_role.rolsuper OR v_role.rolcanlogin OR v_role.rolcreatedb
       OR v_role.rolcreaterole OR v_role.rolreplication OR v_role.rolinherit
       OR v_role.rolbypassrls IS DISTINCT FROM r.expect_bypassrls THEN
      RAISE EXCEPTION 'FAIL: Owner role % attributes mismatch', r.rolname USING ERRCODE='55000';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM pg_auth_members m
      JOIN pg_roles member_role ON member_role.oid=m.member
      JOIN pg_roles granted_role ON granted_role.oid=m.roleid
     WHERE member_role.rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
       AND granted_role.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                                   'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
  ) THEN
    RAISE EXCEPTION 'FAIL: app/test/admin has membership in a high-privilege Owner'
      USING ERRCODE = '55000';
  END IF;

  FOR r IN
    SELECT * FROM (VALUES
      ('gcos_app'),('gcos_test_app'),('gcos_test_admin')
    ) AS v(member_name)
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_roles granted
       WHERE granted.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                                 'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
         AND pg_has_role(r.member_name, granted.rolname, 'MEMBER')
    ) THEN
      RAISE EXCEPTION 'FAIL: % has MEMBER/USAGE on a high-privilege Owner', r.member_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;
```

### 2.2 缺项核对

对正式文件全文只读检索：

- `v_admin_roles` — 无匹配；
- `v_runtime_roles` — 无匹配；
- `WITH RECURSIVE` — 无匹配；
- `v_audit` — 无匹配；
- `cardinality(` — 无匹配；
- `NOSUPERUSER` — 无匹配。

结论：正式 G12-3 确为原始结构，不存在递归/JSONB/数组变量前置条件。

---

## 三、两种实现方案比较

### 方案 A：直接针对 `gcos_test_admin` 使用 `IF NOT EXISTS`

```sql
IF NOT EXISTS (
  SELECT 1
    FROM pg_roles pr
   WHERE pr.rolname::text = 'gcos_test_admin'
     AND pr.rolsuper IS TRUE
) THEN
  RAISE EXCEPTION
    'FAIL: migration admin gcos_test_admin must exist and be SUPERUSER (rolsuper=true)'
    USING ERRCODE = '55000';
END IF;
```

### 方案 B：在 DECLARE 增加 `v_admin_roles TEXT[]`，再使用 `cardinality()`

需在 `DECLARE` 增加：

```sql
v_admin_roles TEXT[] := ARRAY['gcos_test_admin'];
```

并在 `BEGIN` 内增加 NULL/空数组守卫与计数断言。

### 3.1 对比表

| 维度 | 方案 A：直接 IF NOT EXISTS | 方案 B：v_admin_roles + cardinality |
|---|---|---|
| 修改范围 | 仅 G12-3 `BEGIN` 内增加一个 IF 块，约 8 行 | `DECLARE` 增加 1 行 + `BEGIN` 内 2 个 IF 块，约 14 行，涉及两处 |
| Fail-Closed | 角色缺失 → NOT EXISTS=true → FAIL；非 SUPERUSER → 无匹配 → FAIL；`IS TRUE` 排除 NULL；无数组边界问题 | 角色缺失/非 SUPERUSER → 计数不足 FAIL；需显式 NULL/空数组守卫；数组元素 NULL/重复名也 FAIL；逻辑更复杂 |
| 未来管理员替换维护方式 | 改字面量 `'gcos_test_admin'` 一处。注意现有 G12-3 第 321、331 行已硬编码三个身份，替换管理员本来就需要同步改这些位置 | 理论上改数组一处，但第 321、331 行仍硬编码身份，形成双配置源；若只改数组不改旧字面量，会出现断言与成员检查不一致 |
| SQL / PL/pgSQL 兼容性 | PostgreSQL 16 完全支持 `EXISTS`、`::text`、`IS TRUE`、`RAISE ... USING ERRCODE`；无新变量 | `cardinality()` 与 `= ANY(text[])` 在 PG16 可用；需显式 `::text`；兼容性亦成立但依赖更多语法面 |
| 对现有 G12-3 侵入程度 | 最低：不改 DECLARE、不改 Owner 属性矩阵、不改成员关系检查 | 中等：改 DECLARE，引入新变量和数组语义，与原始硬编码风格不一致 |
| 是否依赖不存在的前置结构 | 否 | 需要新增变量，但不是递归 CTE；仍可行但超出“最小”目标 |
| 与本任务“不改变现有检查”的契合度 | 完全契合 | 契合但修改面更大 |

### 3.2 推荐方案

**推荐方案 A。**

理由：

1. 当前正式 G12-3 是硬编码身份风格（第 321、331 行），方案 A 与该风格一致，不引入第二套配置源。
2. 只新增一个独立 IF 块，不触碰 `DECLARE`，最小差异、最低侵入。
3. Fail-Closed 完整：角色缺失、非 SUPERUSER、理论 NULL 均 FAIL；没有空数组/NULL 数组/重复元素等数组边界风险。
4. 满足任务全部硬性要求：存在性、SUPERUSER 属性、SQLSTATE 55000、不依赖 `v_admin_roles`、不要求递归 CTE、不改 Owner 属性矩阵与成员关系检查。
5. 方案 B 的数组变量虽更“可配置”，但在当前原始结构中会与既有硬编码身份列表形成漂移风险；若未来整体迁移到递归设计，可再统一评估。

---

## 四、最终 SQL 草案（方案 A）

```sql
-- Minimal migration-admin SUPERUSER assertion for original G12-3 structure.
-- Insert after the Owner attribute matrix (after line 314 END LOOP;)
-- and before the direct pg_auth_members check (before line 316).
IF NOT EXISTS (
  SELECT 1
    FROM pg_roles pr
   WHERE pr.rolname::text = 'gcos_test_admin'
     AND pr.rolsuper IS TRUE
) THEN
  RAISE EXCEPTION
    'FAIL: migration admin gcos_test_admin must exist and be SUPERUSER (rolsuper=true)'
    USING ERRCODE = '55000';
END IF;
```

### 4.1 插入位置

- **之后**：第 314 行 Owner 属性矩阵 `END LOOP;`；
- **之前**：第 316 行直接 `pg_auth_members` 成员关系检查 `IF EXISTS (`。

该位置满足：

- 不改变 Owner 属性矩阵；
- 不改变直接成员关系检查；
- 不改变三类身份 `pg_has_role` 检查；
- 不新增 DECLARE 变量；
- 不要求递归 CTE 或 JSONB `v_audit` 先落盘。

### 4.2 语义逐项核对

| 场景 | 行为 |
|---|---|
| `gcos_test_admin` 存在且 `rolsuper=true` | `EXISTS` 命中 → 不进入 FAIL → PASS |
| `gcos_test_admin` 不存在 | `NOT EXISTS` 为 true → FAIL |
| 角色存在但 `rolsuper=false` | 无匹配行 → `NOT EXISTS` 为 true → FAIL |
| `rolsuper` 理论 NULL | `IS TRUE` 排除 → FAIL |
| 角色名大小写/拼写变化 | 字面量不匹配 → FAIL |
| `pg_roles.rolname` 为 `name` 类型 | `::text` 显式转换，语义明确 |
| SQLSTATE | `55000`，与 G12-3 现有全部失败一致 |

---

## 五、与现有 G12-3 历史 FAIL 的关系

明确说明：

- 本设计**不修改**第 329–343 行三类身份 `pg_has_role(...,'MEMBER')` 检查；
- 因此历史 G12-3 因 `gcos_test_admin` 为 SUPERUSER 而产生的 `pg_has_role` 隐式权限误报**不会被本断言修复**；
- 加入本断言后，G12-3 仍可能在后续原有 `pg_has_role` 检查处 FAIL；
- 修复该误报需要另行授权修改成员关系检查或采用递归/身份分类方案，本任务不授权、不设计落盘。

---

## 六、设计测试矩阵

> 全部为静态设计预期，未执行。

| 编号 | 场景 | 预期 | 依据 |
|---|---|---|---|
| T01 | 基线：`gcos_test_admin` 存在且为 SUPERUSER | PASS | `EXISTS` 命中 |
| T02 | `gcos_test_admin` 角色不存在 | FAIL | `NOT EXISTS=true` |
| T03 | `gcos_test_admin` 存在但 `rolsuper=false` | FAIL | `IS TRUE` 不匹配 |
| T04 | `rolsuper` 理论 NULL | FAIL | `IS TRUE` 排除 |
| T05 | 管理员名称变更但字面量未更新 | FAIL | 字面量不匹配 |
| T06 | Owner 属性矩阵被改动 | FAIL | 原有检查未修改 |
| T07 | 存在直接 Owner 成员关系 | FAIL | 原有第 316–327 行未修改 |
| T08 | 原有 `pg_has_role` 对 admin SUPERUSER 误报 | FAIL（历史行为保持） | 原有第 329–343 行未修改，本设计不修复 |
| T09 | runtime `NOSUPERUSER` / `NOBYPASSRLS` 检查 | NOT COVERED | 本任务不新增 |
| T10 | 递归 CTE / JSONB `v_audit` | NOT INTRODUCED | 本任务不落盘递归 |
| T11 | 新断言 SQLSTATE | 55000 | 与 G12-3 一致 |
| T12 | 插入位置正确 | PASS | 第 314 行后、第 316 行前 |
| T13 | G12-1 / G12-2 / G12-4 / G12-5 未变化 | PASS | 本设计仅涉及 G12-3 新增块 |

---

## 七、未修改、未执行事项

本轮明确未执行：

- 未修改 `infrastructure/db/postgres_security_acceptance.sql`；
- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未修改 Migration、账本或冻结文件；
- 未修改角色、ACL、权限或密码；
- 未落盘递归 CTE、JSONB `v_audit` 或 runtime-only 方案；
- 未新增 runtime `NOSUPERUSER` / `NOBYPASSRLS` 检查；
- 未执行 G12 或 T1–T12；
- 未扩大本任务范围。

本报告不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**DESIGN COMPLETE**

完成后立即停止，等待创始人审查。
