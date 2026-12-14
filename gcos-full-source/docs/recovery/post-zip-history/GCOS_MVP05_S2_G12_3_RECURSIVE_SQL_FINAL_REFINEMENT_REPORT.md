# GCOS G12-3 递归 SQL 最终实现设计收尾报告

- 文件：`GCOS_MVP05_S2_G12_3_RECURSIVE_SQL_FINAL_REFINEMENT_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-RECURSIVE-SQL-FINAL-REFINEMENT-001`
- 类型：READ-ONLY IMPLEMENTATION DESIGN
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 当前正式文件 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 本轮 SHA 只读复核结果：**MATCH**
- 最终状态：**DESIGN COMPLETE**

> 本报告只做最后一轮只读技术修正与集成边界确认。未修改正式 G12 SQL，未连接 PostgreSQL，未执行任何 SQL，未修改 Migration、账本、角色、ACL、权限、密码或应用源码。以下代码均为设计草案，不构成文件修改授权或数据库执行授权。

---

## 一、任务范围与不重新设计的安全目标

本轮不重新设计 G12-3 的安全目标，仅在既有递归显式角色成员关系设计上完成最后四项修正：

1. JSONB 状态判断改为 NULL-safe、Fail-Closed；
2. 精确说明 PostgreSQL 16 中 `WHEN OTHERS` 的异常捕获边界；
3. 精确定位递归逻辑在原始 G12-3 中的替换范围与 DO 块复用方式；
4. 明确深度超限与循环同时出现时的判定优先级。

保持不变的安全目标：

- 五个高权限 Owner 角色集合不变；
- `gcos_app`、`gcos_test_app`、`gcos_test_admin` 三类身份全部执行显式路径递归；
- `gcos_test_admin` 不执行 `pg_has_role`；
- `gcos_app`、`gcos_test_app` 保留 `pg_has_role(...,'MEMBER')` 与 `pg_has_role(...,'USAGE')` 检查；
- 最大深度 64；
- 深度超限且仍有下一层边时 FAIL；
- 循环检测 Fail-Closed；
- 保留完整角色路径与每条边的授权证据；
- G12-1、G12-2、G12-4、G12-5 不变。

---

## 二、原始 G12-3 的准确集成位置

### 2.1 正式文件结构

只读读取 `infrastructure/db/postgres_security_acceptance.sql`，当前共 555 行。结构如下：

| 区段 | 行号 | 说明 | 本轮处理 |
|---|---:|---|---|
| 文件头 | 1–13 | G12 用途、SQLSTATE 约定、只读声明 | 不变 |
| `BEGIN;` | 14 | 单一事务开始 | 不变 |
| G12-1 | 16–128 | 27 个 SECURITY DEFINER 函数与 Owner 映射 | 不变 |
| G12-2 | 130–286 | ACL、`proconfig`、nested grant | 不变 |
| G12-3 注释 | 288–290 | `Owner attributes and memberships.` | 不变 |
| G12-3 DO 块 | 291–345 | 本轮唯一涉及区段 | 复用同一 DO 块 |
| G12-4 | 347–470 | 表/列/Schema 权限 | 不变 |
| G12-5 | 472–547 | RLS、policy、public index trigger boundary | 不变 |
| 最终 NOTICE | 549–553 | `G12 ACCEPTANCE: PASS ...` | 不变 |
| `COMMIT;` | 555 | 单一事务结束 | 不变 |

### 2.2 G12-3 DO 块内部结构

| 子段 | 原始行号 | 原文职责 | 本轮处理 |
|---|---:|---|---|
| `DECLARE` | 292–294 | 声明 `r RECORD`、`v_role pg_roles%ROWTYPE` | **仅追加变量**，不删除、不改写已有声明 |
| `BEGIN` | 295 | 块开始 | 不变 |
| Owner 属性断言 | 296–314 | 五个 Owner 的 `rolsuper/rolcanlogin/.../rolbypassrls` 矩阵 | **原样保留，且只执行一次** |
| 直接成员断言 | 316–327 | `pg_auth_members` 单层直接关系检查 | **由最终递归逻辑替换** |
| `pg_has_role` 断言 | 329–343 | 三类身份全部执行 MEMBER 检查 | **由 runtime-only MEMBER/USAGE 逻辑替换** |
| `END` / `$$;` | 344–345 | 块结束 | 不变 |

### 2.3 精确替换范围

- **逻辑替换范围**：原始 G12-3 第 **316–343 行（含首尾）**。
- **声明扩展范围**：原始 G12-3 第 **292–294 行** 内追加变量；不新增独立 DO 块。
- **必须原样保留**：第 **296–314 行** Owner 属性断言。
- **不得移动或重复**：G12-1、G12-2、G12-4、G12-5、最终 NOTICE、`BEGIN;` / `COMMIT;`。

### 2.4 对“原有 runtime 属性 / admin SUPERUSER 断言”的事实核对

正式文件第 288–345 行中：

- 存在 **Owner 属性断言**（第 296–314 行）；
- 存在 **直接成员断言**与三类身份的 `pg_has_role(MEMBER)` 断言（第 316–343 行）；
- **不存在**独立的 runtime `NOSUPERUSER` / `NOBYPASSRLS` 属性断言；
- **不存在**独立的 `gcos_test_admin` SUPERUSER 断言。

因此：

- 本轮不会虚构或声称“原有 runtime 属性块 / admin SUPERUSER 块已保留”；
- 本轮只把原文第 329–343 行的 `pg_has_role` 检查收窄为 runtime-only；
- 若创始人后续要求把 runtime 属性或 admin SUPERUSER 作为正式新增断言写入 G12，必须另行授权，不能在本轮静默补齐；
- 原文中并不存在可删除或可重复的 admin SUPERUSER 断言，故本轮没有删除、也没有重复执行该断言。

---

## 三、NULL-safe、Fail-Closed 的最终 JSONB 判断

### 3.1 原有缺陷

上一版草案使用：

```sql
IF v_audit->>'traversal_complete' <> 'true' THEN
  ...
END IF;
```

当字段缺失或值为 SQL NULL 时，`v_audit->>'traversal_complete'` 返回 NULL，比较结果为 NULL；PL/pgSQL 的 `IF NULL THEN` 按 false 处理，导致检查被静默跳过。这违反 Fail-Closed。

### 3.2 最终判断规则

不再使用 `->>` 做最终门禁，改用 `->` 取得 JSONB 值，并用 `IS DISTINCT FROM` 与 JSONB 布尔字面量精确比较：

```sql
IF v_audit IS NULL THEN
  RAISE EXCEPTION 'FAIL: recursive audit result is NULL for %', r.role_name
    USING ERRCODE = '55000';
END IF;

-- 判定优先级 1：循环
IF (v_audit -> 'cycle_detected') IS DISTINCT FROM 'false'::jsonb THEN
  RAISE EXCEPTION 'FAIL: recursive explicit membership cycle detected for %: %',
    r.role_name, v_audit::text USING ERRCODE = '55000';
END IF;

-- 判定优先级 2：深度超限且仍有下一层边
IF (v_audit -> 'depth_limit_truncated') IS DISTINCT FROM 'false'::jsonb THEN
  RAISE EXCEPTION 'FAIL: recursive explicit membership depth limit truncated for %: %',
    r.role_name, v_audit::text USING ERRCODE = '55000';
END IF;

-- 判定优先级 3：遍历完整性
IF (v_audit -> 'traversal_complete') IS DISTINCT FROM 'true'::jsonb THEN
  RAISE EXCEPTION
    'FAIL: recursive explicit membership audit incomplete for %: %',
    r.role_name, v_audit::text USING ERRCODE = '55000';
END IF;

-- 判定优先级 4：显式 Owner 路径命中
IF (v_audit -> 'owner_hit') IS DISTINCT FROM 'false'::jsonb THEN
  RAISE EXCEPTION
    'FAIL: % has explicit membership path to a high-privilege Owner: %',
    r.role_name, v_audit::text USING ERRCODE = '55000';
END IF;
```

### 3.3 NULL / 缺失 / 非预期值语义

| 字段 | 必须等于 | SQL NULL | JSON null | 字段缺失 | 字符串 `"true"` / `"false"` | 数字 `1` / `0` |
|---|---|---|---|---|---|---|
| `cycle_detected` | `'false'::jsonb` | FAIL | FAIL | FAIL | FAIL | FAIL |
| `depth_limit_truncated` | `'false'::jsonb` | FAIL | FAIL | FAIL | FAIL | FAIL |
| `traversal_complete` | `'true'::jsonb` | FAIL | FAIL | FAIL | FAIL | FAIL |
| `owner_hit` | `'false'::jsonb` | FAIL | FAIL | FAIL | FAIL | FAIL |

说明：

- `->` 对缺失键返回 SQL NULL；SQL NULL `IS DISTINCT FROM 'true'::jsonb` 为 true，因此 FAIL。
- JSON `null` 是 JSONB 值，不等于 JSONB 布尔 `true` / `false`，因此 FAIL。
- `->>` 会把 JSON 布尔转成文本 `'true'` / `'false'`，可能掩盖类型错误；本设计禁用 `->>` 做最终门禁。
- 四个字段全部要求 JSONB **boolean** 类型，不是字符串、不是数字、不是 NULL。

---

## 四、PostgreSQL 16 异常处理的准确语义

### 4.1 `WHEN OTHERS` 的边界

PostgreSQL 16 PL/pgSQL 文档中，`WHEN OTHERS` 匹配所有错误类型，**但不包括**：

- `QUERY_CANCELED`（SQLSTATE `57014`）；
- `ASSERT_FAILURE`（SQLSTATE `P0004`）。

因此本设计中的内层异常块：

```sql
EXCEPTION
  WHEN OTHERS THEN
    IF SQLSTATE = '55000' AND SQLERRM LIKE 'FAIL:%' THEN
      RAISE;
    END IF;
    RAISE EXCEPTION
      'FAIL: recursive explicit membership audit aborted for %: % (SQLSTATE %)',
      r.role_name, SQLERRM, SQLSTATE
      USING ERRCODE = '55000';
END;
```

语义为：

| 异常类型 | 是否被内层 `WHEN OTHERS` 捕获 | 处理 |
|---|---|---|
| 本设计主动抛出的 `FAIL: ...` / `55000` | 是 | 原样重抛，不覆盖原因 |
| 普通 SQL / PL/pgSQL 异常（如 catalog 查询异常、类型异常） | 是 | 包装为 `FAIL: ... (SQLSTATE ...)`，仍以 `55000` FAIL |
| `QUERY_CANCELED` / `57014` | **否** | 穿透内层块，向外传播 |
| `ASSERT_FAILURE` / `P0004` | **否** | 穿透内层块，向外传播 |

### 4.2 外层执行器要求

未捕获异常必须依靠外层执行器停止后续断言，不得吞掉或解释成 PASS：

1. G12 必须使用 `psql -v ON_ERROR_STOP=1 -f postgres_security_acceptance.sql` 或等价执行器；
2. 任一 `QUERY_CANCELED` / `ASSERT_FAILURE` 传播出 DO 块后，必须导致：
   - 当前事务进入 aborted 状态；
   - 后续 G12-4/G12-5 与最终 NOTICE 不再被当作有效 PASS；
   - `COMMIT` 实际变为回滚；
   - 执行器以非零退出码结束；
3. 不得在外层再添加 `EXCEPTION WHEN OTHERS` 吞掉这些异常；
4. `statement_timeout`、用户取消、中断、超时、断言失败均不得解释为 PASS；
5. 若执行器未启用 `ON_ERROR_STOP=1`，psql 可能继续执行后续语句并产生连锁错误，这种情况不得作为验收通过证据。

### 4.3 普通异常包装保持不变

普通异常仍保持上一版逻辑：保留原始 `SQLERRM` 与 `SQLSTATE`，统一转成 `FAIL: ...`，SQLSTATE 设为 `55000`。这不改变异常方向，只是把“工具/环境异常”明确转换为验收失败。

---

## 五、深度超限、循环与完整性判定优先级

### 5.1 判定优先级

当多个异常条件同时出现时，按以下顺序报告失败原因；**优先级只决定报错原因，不改变 FAIL 结论**：

1. `cycle_detected` 不是 JSONB `false` → 报循环 FAIL；
2. `depth_limit_truncated` 不是 JSONB `false` → 报深度超限 FAIL；
3. `traversal_complete` 不是 JSONB `true` → 报遍历不完整 FAIL；
4. `owner_hit` 不是 JSONB `false` → 报显式 Owner 路径 FAIL；
5. 以上均通过 → 该身份递归显式路径检查 PASS。

### 5.2 同时出现时的规则

| 场景 | 报告原因 | 最终结果 |
|---|---|---|
| `cycle_detected=true` 且 `depth_limit_truncated=true` | 循环优先 | FAIL |
| `depth_limit_truncated=true` 且 `traversal_complete=false` | 深度超限优先 | FAIL |
| `cycle_detected=true` 且 `owner_hit=true` | 循环优先 | FAIL |
| `depth_limit_truncated=true` 且 `owner_hit=true` | 深度超限优先 | FAIL |
| `cycle_detected=false`、`depth_limit_truncated=false`、`traversal_complete=false`、`owner_hit=true` | 遍历不完整优先 | FAIL |
| 全部状态正确、`owner_hit=false` | 无 | PASS |

### 5.3 深度边界

- `v_max_depth = 64`；
- 仅 `w.depth < v_max_depth` 的节点继续展开；
- 节点深度达到 64 且 `EXISTS (SELECT 1 FROM pg_auth_members m2 WHERE m2.member = m.roleid)` 时，`depth_limit_truncated=true`；
- 深度 64 且无下一层边，不判截断；
- 若 `v_max_depth = 0` 且起点存在子边，则种子行标记 `depth_truncated=true` 并 FAIL；
- 深度超限不得静默截断后继续判定 PASS。

---

## 六、最终递归 SQL 草案

> 以下为完整 G12-3 DO 块的设计草案。正式文件不修改、不落盘、不执行。

```sql
-- ---------------------------------------------------------------------------
-- G12-3: Owner attributes and memberships.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;

  v_owner_roles   TEXT[] := ARRAY[
    'gcos_platform_definer_rls','gcos_platform_definer','gcos_ops_definer',
    'gcos_public_index_definer','gcos_s1_owner'
  ];
  v_runtime_roles TEXT[] := ARRAY['gcos_app','gcos_test_app'];
  v_admin_roles   TEXT[] := ARRAY['gcos_test_admin'];
  v_check_roles   TEXT[] := ARRAY['gcos_app','gcos_test_app','gcos_test_admin'];
  v_max_depth     INTEGER := 64;
  v_start_oid     OID;
  v_owner_count   INTEGER;
  v_audit         JSONB;
BEGIN
  -- A. Original Owner attribute assertion: formal lines 296-314, unchanged.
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

  -- B. Owner set must resolve to exactly five roles.
  SELECT count(DISTINCT rolname)
    INTO v_owner_count
    FROM pg_roles
   WHERE rolname = ANY(v_owner_roles);

  IF v_owner_count <> 5 THEN
    RAISE EXCEPTION 'FAIL: expected 5 Owner roles, resolved %', v_owner_count
      USING ERRCODE = '55000';
  END IF;

  -- C. Recursive explicit membership path audit.
  --    v_admin_roles participates only through v_check_roles here.
  --    No pg_has_role is executed for gcos_test_admin.
  FOR r IN SELECT unnest(v_check_roles) AS role_name LOOP
    BEGIN
      SELECT oid INTO v_start_oid
        FROM pg_roles
       WHERE rolname = r.role_name;

      IF v_start_oid IS NULL THEN
        RAISE EXCEPTION 'FAIL: identity role % missing', r.role_name
          USING ERRCODE = '55000';
      END IF;

      WITH RECURSIVE walk (
        start_oid,
        current_oid,
        depth,
        oid_path,
        role_path,
        edge_evidence,
        cycle,
        owner_hit,
        depth_truncated
      ) AS (
        SELECT s.oid,
               s.oid,
               0,
               ARRAY[s.oid]::oid[],
               ARRAY[s.rolname]::text[],
               ARRAY[]::jsonb[],
               false,
               EXISTS (
                 SELECT 1 FROM pg_roles o
                  WHERE o.oid = s.oid
                    AND o.rolname = ANY(v_owner_roles)
               ),
               (v_max_depth = 0
                AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = s.oid))
          FROM pg_roles s
         WHERE s.oid = v_start_oid

        UNION ALL

        SELECT w.start_oid,
               m.roleid,
               w.depth + 1,
               w.oid_path || m.roleid,
               w.role_path || pg_get_userbyid(m.roleid),
               w.edge_evidence || jsonb_build_object(
                 'from_role',      pg_get_userbyid(m.member),
                 'to_role',        pg_get_userbyid(m.roleid),
                 'grantor',        pg_get_userbyid(m.grantor),
                 'admin_option',   m.admin_option,
                 'inherit_option', m.inherit_option,
                 'set_option',     m.set_option
               ),
               (m.roleid = ANY(w.oid_path)),
               EXISTS (
                 SELECT 1 FROM pg_roles o
                  WHERE o.oid = m.roleid
                    AND o.rolname = ANY(v_owner_roles)
               ),
               (w.depth + 1 = v_max_depth
                AND EXISTS (
                  SELECT 1 FROM pg_auth_members m2
                   WHERE m2.member = m.roleid
                ))
          FROM walk w
          JOIN pg_auth_members m
            ON m.member = w.current_oid
         WHERE NOT w.cycle
           AND w.depth < v_max_depth
      ),
      agg AS (
        SELECT bool_or(owner_hit) AS owner_hit,
               bool_or(cycle) AS cycle_detected,
               bool_or(depth_truncated) AS depth_truncated,
               count(*) AS path_count,
               max(depth) AS max_depth,
               jsonb_agg(
                 jsonb_build_object(
                   'depth', depth,
                   'cycle', cycle,
                   'owner_hit', owner_hit,
                   'depth_truncated', depth_truncated,
                   'role_path', role_path,
                   'role_path_oids', oid_path,
                   'edges', to_jsonb(edge_evidence)
                 )
                 ORDER BY depth, role_path
               ) AS path_evidence
          FROM walk
      )
      SELECT jsonb_build_object(
        'identity', r.role_name,
        'owner_hit', owner_hit,
        'cycle_detected', cycle_detected,
        'depth_limit_truncated', depth_truncated,
        'traversal_complete',
          (path_count > 0 AND NOT cycle_detected AND NOT depth_truncated),
        'max_depth', max_depth,
        'path_evidence', path_evidence
      )
      INTO v_audit
      FROM agg;

      -- NULL-safe, Fail-Closed gates: JSONB boolean exact match only.
      IF v_audit IS NULL THEN
        RAISE EXCEPTION 'FAIL: recursive audit result is NULL for %', r.role_name
          USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'cycle_detected') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION
          'FAIL: recursive explicit membership cycle detected for %: %',
          r.role_name, v_audit::text
          USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'depth_limit_truncated') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION
          'FAIL: recursive explicit membership depth limit truncated for %: %',
          r.role_name, v_audit::text
          USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'traversal_complete') IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION
          'FAIL: recursive explicit membership audit incomplete for %: %',
          r.role_name, v_audit::text
          USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'owner_hit') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION
          'FAIL: % has explicit membership path to a high-privilege Owner: %',
          r.role_name, v_audit::text
          USING ERRCODE = '55000';
      END IF;

    EXCEPTION
      WHEN OTHERS THEN
        -- QUERY_CANCELED and ASSERT_FAILURE are NOT caught by WHEN OTHERS.
        IF SQLSTATE = '55000' AND SQLERRM LIKE 'FAIL:%' THEN
          RAISE;
        END IF;
        RAISE EXCEPTION
          'FAIL: recursive explicit membership audit aborted for %: % (SQLSTATE %)',
          r.role_name, SQLERRM, SQLSTATE
          USING ERRCODE = '55000';
    END;
  END LOOP;

  -- D. Runtime-only pg_has_role assertion.
  --    gcos_test_admin is intentionally excluded.
  FOR r IN SELECT unnest(v_runtime_roles) AS role_name LOOP
    IF EXISTS (
      SELECT 1 FROM pg_roles granted
       WHERE granted.rolname = ANY(v_owner_roles)
         AND pg_has_role(r.role_name, granted.rolname, 'MEMBER')
    ) OR EXISTS (
      SELECT 1 FROM pg_roles granted
       WHERE granted.rolname = ANY(v_owner_roles)
         AND pg_has_role(r.role_name, granted.rolname, 'USAGE')
    ) THEN
      RAISE EXCEPTION
        'FAIL: % has MEMBER/USAGE on a high-privilege Owner', r.role_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;
```

---

## 七、最终递归 SQL 结构总览

| 步骤 | 内容 | 结果 |
|---:|---|---|
| A | Owner 属性断言，原文 296–314 行原样保留 | 只执行一次；异常即 FAIL |
| B | Owner 集合必须解析出 5 个角色 | 数量不符即 FAIL |
| C | 三类身份递归遍历 `pg_auth_members` | 全部身份都检查显式路径 |
| C1 | `WITH RECURSIVE walk` | 维护路径、深度、循环、命中、截断标记 |
| C2 | `agg` | 同语句聚合完整性、循环、截断、命中与路径证据 |
| C3 | `jsonb_build_object` → `v_audit` | 单次输出，不跨语句引用 CTE |
| C4 | NULL-safe 四字段门禁 | NULL / 缺失 / 非 JSONB boolean / 非预期值全部 FAIL |
| C5 | `EXCEPTION WHEN OTHERS` | 普通异常包装；`QUERY_CANCELED` / `ASSERT_FAILURE` 不外捕 |
| D | runtime-only `pg_has_role(MEMBER/USAGE)` | admin 不执行；runtime 保留检查 |

---

## 八、原有安全断言保留矩阵

| 断言 | 原始位置 | 本轮处理 | 是否重复执行 |
|---|---:|---|---|
| G12-1：27 个 DEFINER 函数与 Owner 映射 | 19–128 | 原样保留 | 否 |
| G12-2：ACL / `proconfig` / nested grant | 133–286 | 原样保留 | 否 |
| G12-3：Owner 属性矩阵 | 296–314 | 原样保留 | 否，仅一次 |
| G12-3：直接 `pg_auth_members` 单层检查 | 316–327 | 由递归显式路径检查替换 | 否，不保留旧单层块 |
| G12-3：三类身份 `pg_has_role(MEMBER)` | 329–343 | 由 runtime-only MEMBER/USAGE 替换，admin 排除 | 否，不保留旧三类循环 |
| G12-3：独立 runtime NOSUPERUSER/NOBYPASSRLS | 不存在 | 未新增 | 否 |
| G12-3：独立 admin SUPERUSER 断言 | 不存在 | 未新增、未重复 | 否 |
| G12-4：表/列/Schema 权限 | 350–470 | 原样保留 | 否 |
| G12-5：RLS/policy/trigger boundary | 475–547 | 原样保留 | 否 |
| 最终 NOTICE | 549–553 | 原样保留 | 否 |
| `BEGIN;` / `COMMIT;` | 14 / 555 | 原样保留 | 否 |

---

## 九、静态测试矩阵

> 以下均为静态预期，本任务未执行任何测试。

| # | 场景 | 预期 | 触发检查点 |
|---:|---|---|---|
| 1 | 当前基线：无显式路径，admin 为 SUPERUSER | PASS | 递归 `owner_hit=false`；admin 不执行 `pg_has_role` |
| 2 | runtime 直接成为 Owner 成员 | FAIL | `owner_hit=true` |
| 3 | runtime 经中间角色成为 Owner 成员 | FAIL | 递归 `owner_hit=true`；runtime `pg_has_role` 同时命中 |
| 4 | admin 直接成为 Owner 成员 | FAIL | 递归 `owner_hit=true` |
| 5 | admin 经中间角色成为 Owner 成员 | FAIL | 递归 `owner_hit=true`，不依赖 SUPERUSER 隐式语义 |
| 6 | admin 仅 SUPERUSER 隐式权限、无显式路径 | PASS | `pg_auth_members` 无路径；admin 不执行 `pg_has_role` |
| 7 | `traversal_complete` 为 SQL NULL | FAIL | `IS DISTINCT FROM 'true'::jsonb` |
| 8 | `traversal_complete` 字段缺失 | FAIL | `->` 返回 SQL NULL，随后 FAIL |
| 9 | `traversal_complete` 为 JSON null | FAIL | JSONB null 不等于 JSONB true |
| 10 | `traversal_complete` 为字符串 `"true"` | FAIL | 字符串不等于 JSONB boolean true |
| 11 | `owner_hit` 为 SQL NULL / 缺失 | FAIL | `IS DISTINCT FROM 'false'::jsonb` |
| 12 | `owner_hit` 为字符串 `"false"` | FAIL | 字符串不等于 JSONB boolean false |
| 13 | `cycle_detected=true` | FAIL | 优先级 1 |
| 14 | `depth_limit_truncated=true` | FAIL | 优先级 2 |
| 15 | 循环与深度超限同时出现 | FAIL | 循环优先报因；结果仍 FAIL |
| 16 | 深度 64 且无下一层边 | PASS | 不判截断 |
| 17 | 深度 64 且仍有下一层边 | FAIL | `depth_limit_truncated=true` |
| 18 | 普通 catalog 异常 | FAIL | `WHEN OTHERS` 包装为 `55000` |
| 19 | `QUERY_CANCELED` / `57014` | FAIL | 不被 `WHEN OTHERS` 捕获；外层非零退出 |
| 20 | `ASSERT_FAILURE` / `P0004` | FAIL | 不被 `WHEN OTHERS` 捕获；外层非零退出 |
| 21 | runtime `pg_has_role(...,'USAGE')` 为 true | FAIL | runtime-only MEMBER/USAGE 断言 |
| 22 | 原有 Owner 属性被改动 | FAIL | 原文 296–314 行断言 |
| 23 | G12-4/G12-5 被意外删除或重复 | FAIL | 静态结构核对不允许 |

---

## 十、兼容性说明

- 正式 `postgres_security_acceptance.sql` SHA-256 仍为 `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`；
- 本草案只替换 G12-3 第 316–343 行，并在同 DO 块 `DECLARE` 中追加变量；
- Owner 属性断言第 296–314 行原样保留且只执行一次；
- G12-1、G12-2、G12-4、G12-5、最终 NOTICE、`BEGIN;` / `COMMIT;` 均不变；
- PostgreSQL 16 支持 `WITH RECURSIVE`、`jsonb_build_object`、`jsonb_agg`、`IS DISTINCT FROM` 与 `pg_auth_members.inherit_option/set_option`；
- 查询只读取 catalog，可在只读事务中执行；
- 所有主动失败仍以 `RAISE EXCEPTION ... SQLSTATE 55000` 表达；
- `QUERY_CANCELED` 与 `ASSERT_FAILURE` 明确不转为 `55000`，由外层执行器非零退出处理。

---

## 十一、未修改、未执行事项

本任务明确未执行：

- 未修改 `infrastructure/db/postgres_security_acceptance.sql`；
- 未修改任何 Migration 或冻结账本；
- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未执行 G12、G12-3、G12-4、G12-5 的任何实际断言；
- 未修改角色、ACL、权限、密码或数据库配置；
- 未执行 GRANT / REVOKE；
- 未执行 T1–T12；
- 未切换 CartModule；
- 未修改应用源码；
- 未把历史 G12 的 G12-3 FAIL 结果改写成 PASS；
- 未静默新增正式文件中不存在的 runtime 属性或 admin SUPERUSER 断言。

本报告不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**DESIGN COMPLETE**

完成后立即停止，等待创始人审查和批准。
