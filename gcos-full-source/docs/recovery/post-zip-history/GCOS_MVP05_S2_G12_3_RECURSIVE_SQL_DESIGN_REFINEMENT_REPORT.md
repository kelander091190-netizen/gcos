# GCOS G12-3 递归显式角色成员关系 SQL 实现级设计修订报告

- 文件：`GCOS_MVP05_S2_G12_3_RECURSIVE_SQL_DESIGN_REFINEMENT_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-RECURSIVE-SQL-DESIGN-REFINEMENT-001`
- 类型：READ-ONLY SQL IMPLEMENTATION DESIGN
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 当前 G12 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 设计依据：
  - `GCOS_MVP05_S2_G12_3_SUPERUSER_SEMANTICS_DESIGN_REPORT.md`
  - `GCOS_MVP05_S2_G12_3_INDIRECT_MEMBERSHIP_SUPPLEMENT_REPORT.md`
- 最终状态：**DESIGN COMPLETE**

> 本报告只做实现级设计。未修改 G12 正式 SQL，未连接 PostgreSQL，未执行任何 SQL，未修改角色、ACL、Migration 或冻结账本。以下代码均为设计草案。

---

## 一、必须修正的问题与总体结论

上一版补充设计中的递归 CTE 存在作用域缺陷：CTE 只在所属 SQL 语句内有效，不能在后续独立语句中再次引用 `explicit_path`。本修订将：

1. 在**同一条 SQL 语句**中完成递归遍历、聚合和结果输出；
2. 一次返回 `owner_hit`、`cycle_detected`、`depth_limit_truncated`、`traversal_complete` 与完整路径证据；
3. 对深度上限、循环、遍历不完整和任何 SQL 异常一律 Fail-Closed；
4. 保留全部原有安全边界，不改变 Owner、runtime、admin 分类。

---

## 二、CTE 作用域修正说明

### 2.1 错误模式（不得采用）

上一版草案逻辑等价于：

```sql
WITH RECURSIVE explicit_path AS (...)
SELECT ... INTO v_hit FROM explicit_path;

IF EXISTS (SELECT 1 FROM explicit_path WHERE cycle) THEN
  ...
END IF;  -- 错误：explicit_path 已超出作用域
```

问题：`explicit_path` 只存在于第一个 `WITH` 语句内，第二个 `SELECT` 无法访问。

### 2.2 正确模式

把递归结果直接送入同一语句的聚合 CTE：

```sql
WITH RECURSIVE walk (...) AS (
  ...
),
agg AS (
  SELECT
    bool_or(owner_hit) AS owner_hit,
    bool_or(cycle) AS cycle_detected,
    bool_or(depth_truncated) AS depth_truncated,
    count(*) AS path_count,
    max(depth) AS max_depth,
    jsonb_agg(...) AS path_evidence
  FROM walk
)
SELECT jsonb_build_object(...) INTO v_audit FROM agg;
```

后续 PL/pgSQL 只读取 `v_audit`，不再引用 `walk` 或 `agg`。

---

## 三、PostgreSQL 16 递归查询完整草案

> 以下为 G12-3 成员关系检查部分的替换设计草案，不落盘、不执行。

```sql
DO $$
DECLARE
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
  r               RECORD;
BEGIN
  -- 0. Owner 集合必须完整解析
  SELECT count(DISTINCT rolname)
    INTO v_owner_count
    FROM pg_roles
   WHERE rolname = ANY(v_owner_roles);

  IF v_owner_count <> 5 THEN
    RAISE EXCEPTION 'FAIL: expected 5 Owner roles, resolved %', v_owner_count
      USING ERRCODE = '55000';
  END IF;

  -- 1. 三类身份全部执行递归显式路径检查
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
        -- seed: depth 0, only the starting role itself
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

        -- recursive step: follow member -> roleid edges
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

      IF v_audit->>'traversal_complete' <> 'true' THEN
        RAISE EXCEPTION
          'FAIL: recursive explicit membership audit incomplete for %: %',
          r.role_name, v_audit::text
          USING ERRCODE = '55000';
      END IF;

      IF v_audit->>'owner_hit' = 'true' THEN
        RAISE EXCEPTION
          'FAIL: % has explicit membership path to a high-privilege Owner: %',
          r.role_name, v_audit::text
          USING ERRCODE = '55000';
      END IF;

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
  END LOOP;

  -- 2. Migration admin: SUPERUSER assertion (unchanged requirement)
  --    仅对 v_admin_roles 执行，不执行 pg_has_role。
  -- 3. Runtime roles: NOSUPERUSER / NOBYPASSRLS +
  --    pg_has_role(...,'MEMBER') / pg_has_role(...,'USAGE')
  --    均为 false 的原有检查保持不变。
  -- 4. Owner 属性与 BYPASSRLS 矩阵保持原样。
END
$$;
```

---

## 四、深度上限与 Fail-Closed 处理

| 项目 | 设计 |
|---|---|
| 最大深度 | `v_max_depth = 64`，可在正式修订时由创始人批准调整 |
| 展开条件 | 仅 `w.depth < v_max_depth` 的节点继续展开 |
| 深度截断判定 | 节点深度达到 64 且 `EXISTS (SELECT 1 FROM pg_auth_members m2 WHERE m2.member = m.roleid)` 时，`depth_truncated=true` |
| 处理 | `depth_truncated=true` 时 `traversal_complete=false`，立即 FAIL |
| 无下一层边 | 深度 64 且无子边，不判截断，可视为完整 |
| 种子特例 | 若 `v_max_depth=0` 且起点有子边，标记截断并 FAIL |
| SQL 异常 | 超时、catalog 错误、角色解析失败等由 `EXCEPTION WHEN OTHERS` 转成 FAIL |
| 原则 | 任何无法证明遍历完成的情形一律 FAIL，不静默截断、不跳过 |

---

## 五、循环检测逻辑

- `oid_path` 保存从起点到当前节点的 OID 路径；
- 递归时计算 `cycle = (m.roleid = ANY(w.oid_path))`；
- `WHERE NOT w.cycle` 阻止继续扩展循环节点，避免无限递归；
- `bool_or(cycle)` 汇总为 `cycle_detected`；
- 任一路径出现循环即 `traversal_complete=false`，立即 FAIL；
- PostgreSQL 16 原则上禁止循环成员关系，此逻辑为防御性 Fail-Closed。

循环证据保留在 `path_evidence` 中，包括：

- 完整 `role_path` / `role_path_oids`；
- `depth`；
- `cycle=true`；
- 造成循环的边及其 `grantor` / options。

---

## 六、完整路径证据结构

`v_audit` 示例结构：

```json
{
  "identity": "gcos_test_admin",
  "owner_hit": true,
  "cycle_detected": false,
  "depth_limit_truncated": false,
  "traversal_complete": true,
  "max_depth": 2,
  "path_evidence": [
    {
      "depth": 2,
      "cycle": false,
      "owner_hit": true,
      "depth_truncated": false,
      "role_path": ["gcos_test_admin", "bridge_role", "gcos_s1_owner"],
      "role_path_oids": [16390, 16401, 16388],
      "edges": [
        {
          "from_role": "gcos_test_admin",
          "to_role": "bridge_role",
          "grantor": "gcos_test_admin",
          "admin_option": true,
          "inherit_option": false,
          "set_option": false
        },
        {
          "from_role": "bridge_role",
          "to_role": "gcos_s1_owner",
          "grantor": "gcos_test_admin",
          "admin_option": true,
          "inherit_option": false,
          "set_option": false
        }
      ]
    }
  ]
}
```

证据覆盖任务要求：

- 角色路径：`role_path` / `role_path_oids`；
- 深度：`depth` / `max_depth`；
- 每条边：`grantor`、`admin_option`、`inherit_option`、`set_option`；
- 完整性与异常：`cycle`、`depth_truncated`、`traversal_complete`。

---

## 七、PL/pgSQL 变量与异常处理逻辑

| 变量 | 用途 |
|---|---|
| `v_owner_roles` | 五个 Owner 固定集合 |
| `v_runtime_roles` | `gcos_app`、`gcos_test_app` |
| `v_admin_roles` | `gcos_test_admin` |
| `v_check_roles` | 三类身份并集，全部做递归显式路径检查 |
| `v_max_depth` | 递归最大深度，默认 64 |
| `v_start_oid` | 当前被审计身份的 OID |
| `v_owner_count` | Owner 角色解析计数，必须为 5 |
| `v_audit` | 单语句递归审计结果 JSONB |
| `r` | 当前身份循环变量 |

异常处理：

1. 身份缺失 → FAIL；
2. Owner 数不符 → FAIL；
3. 递归中任何 `owner_hit` → FAIL；
4. 循环或深度截断 → `traversal_complete=false` → FAIL；
5. 非预期 SQL 异常 → 包成 `FAIL ... SQLSTATE` → FAIL；
6. 已抛出的 `FAIL:` 异常原样重抛，避免掩盖原因；
7. 所有失败使用 SQLSTATE `55000`，与 G12 风格一致。

---

## 八、15 项静态测试矩阵

| # | 场景 | 预期结果 | 触发检查点 |
|---:|---|---|---|
| 1 | 当前基线：无显式路径，admin 为 SUPERUSER | PASS | `owner_hit=false`、traversal_complete=true、admin SUPERUSER 断言通过 |
| 2 | runtime 直接成为 Owner 成员 | FAIL | `owner_hit=true` |
| 3 | runtime 通过中间角色成为 Owner 成员 | FAIL | `owner_hit=true`；runtime `pg_has_role(MEMBER/USAGE)` 同时拦截 |
| 4 | admin 直接成为 Owner 成员 | FAIL | `owner_hit=true` |
| 5 | admin 通过中间角色成为 Owner 成员 | FAIL | 递归 `owner_hit=true`，不依赖 SUPERUSER 隐式语义 |
| 6 | admin 只有 SUPERUSER 隐式权限、无显式路径 | PASS | 递归只读 `pg_auth_members`，admin 不执行 `pg_has_role` |
| 7 | admin 不再是 SUPERUSER | FAIL | migration admin SUPERUSER 断言 |
| 8 | runtime 被提升为 SUPERUSER | FAIL | runtime `rolsuper=false` 断言 |
| 9 | 路径边 `inherit_option=false,set_option=false` | FAIL | 显式路径存在即命中，不因选项为 false 豁免 |
| 10 | 递归路径超过深度上限 | FAIL | `depth_limit_truncated=true` |
| 11 | 检测到循环 | FAIL | `cycle_detected=true`，traversal_complete=false |
| 12 | 递归检查无法完整遍历 | FAIL | 异常由 `EXCEPTION WHEN OTHERS` 转 FAIL |
| 13 | 中间角色本身属于五个 Owner 之一 | FAIL | 递归到该中间节点即 `owner_hit=true` |
| 14 | runtime 的 MEMBER / USAGE 检查仍然有效 | FAIL（若被授权）/ PASS（基线） | 原有 runtime `pg_has_role` 检查保持 |
| 15 | 原有 Owner 属性异常 | FAIL | Owner 属性与 BYPASSRLS 矩阵保持 |

以上均为静态预期，本任务未执行任何测试。

---

## 九、与原始 G12 的兼容性说明

- 目标文件 SHA 仍为 `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`；
- 正式 G12 SQL 未修改；
- 本草案只替换 G12-3 中“成员关系”部分；
- G12-3 的 Owner 属性与 BYPASSRLS 检查保持原样；
- runtime roles 的 `NOSUPERUSER` / `NOBYPASSRLS` 与 `pg_has_role(MEMBER/USAGE)` 检查保持；
- `gcos_test_admin` 继续执行 SUPERUSER 断言，且不执行 `pg_has_role` 成员权限检查；
- G12-1、G12-2、G12-4、G12-5 不变；
- PostgreSQL 16 支持 `WITH RECURSIVE`、`jsonb_build_object`、`jsonb_agg` 以及 `pg_auth_members.inherit_option/set_option`；
- 查询只读取 catalog，可在只读事务中执行；
- 所有失败仍以 `RAISE EXCEPTION ... SQLSTATE 55000` 表达。

---

## 十、未执行、未修改事项

本任务明确未执行：

- 未修改 G12 正式 SQL；
- 未修改 Migration 或冻结账本；
- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未创建或修改角色；
- 未执行 GRANT / REVOKE；
- 未修改 ACL；
- 未执行 G12、G12-4、G12-5；
- 未执行 T1–T12；
- 未切换 CartModule；
- 未修改应用源码；
- 未执行任何备份或数据库相关操作。

本任务不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**DESIGN COMPLETE**

完成后立即停止，等待创始人审查和批准。
