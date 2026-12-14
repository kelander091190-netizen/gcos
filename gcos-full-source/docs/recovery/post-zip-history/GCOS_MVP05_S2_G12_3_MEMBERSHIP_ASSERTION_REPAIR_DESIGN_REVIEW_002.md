# GCOS G12-3 成员关系断言修复设计修订报告 002

- 文件：`GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_DESIGN_REVIEW_002.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-MEMBERSHIP-ASSERTION-REPAIR-DESIGN-REVIEW-002`
- 任务类型：READ-ONLY DESIGN CORRECTION
- 授权状态：仅限只读设计修订，不授权文件修改
- 审查对象：`GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_DESIGN_REPORT.md`（原 R1 设计）
- 正式目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 当前正式文件 SHA-256：`3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582`
- 最终状态：**DESIGN COMPLETE**

> 本报告在原 R1 基础上修订两个缺口：统一 Owner 权威名单、补充 runtime 安全属性断言。未修改正式 SQL，未连接 PostgreSQL，未执行 SQL，未重跑 G12。以下 SQL 为设计草案，不构成文件修改或数据库执行授权。

---

## 一、原 R1 必须保留内容的承接确认

| 原 R1 要求 | 本修订处理 |
|---|---|
| admin 必须存在且为 SUPERUSER | 保留已落盘方案 A 断言，原样保留 |
| admin 显式直接与间接成员路径必须检查 | 保留三类身份递归显式路径审计，admin 在 `v_check_roles` 中 |
| 不使用 `pg_has_role` 判断 admin 的显式成员关系 | 递归审计只读 `pg_auth_members`；admin 不进入 runtime `pg_has_role` 循环 |
| runtime 保留 MEMBER + USAGE 检查 | 保留并改为 runtime-only MEMBER + USAGE |
| 递归循环检测 | 保留 `oid_path` / `cycle` / `cycle_detected` |
| 最大深度 64 | 保留 `v_max_depth = 64` |
| 深度截断 Fail-Closed | 保留 `depth_limit_truncated=true` → FAIL |
| JSONB 严格 NULL-safe | 保留 `->` + `IS DISTINCT FROM` JSONB boolean 精确比较 |
| 不修改 G12-1 / G12-2 / G12-4 / G12-5 | 保持 |

---

## 二、修订缺口 1：Owner 权威名单统一

### 2.1 原设计问题

原 R1 中：

- Owner 属性矩阵使用一组硬编码 VALUES：五个名称与 `expect_bypassrls`；
- 递归审计使用 `v_owner_roles TEXT[]`：另一份五个名称；
- 仅用 `count(DISTINCT rolname)=5` 无法证明两份名单一致，也无法证明每个名称的 `expect_bypassrls` 与名称正确绑定。

风险：未来只改其中一处会造成配置漂移。

### 2.2 修订方案

使用**唯一权威名单** `v_owner_spec JSONB`：

```sql
v_owner_spec JSONB := jsonb_build_array(
  jsonb_build_object('name','gcos_platform_definer_rls','expect_bypassrls',true),
  jsonb_build_object('name','gcos_platform_definer','expect_bypassrls',false),
  jsonb_build_object('name','gcos_ops_definer','expect_bypassrls',false),
  jsonb_build_object('name','gcos_public_index_definer','expect_bypassrls',false),
  jsonb_build_object('name','gcos_s1_owner','expect_bypassrls',false)
);
```

该数组同时携带：

- Owner 名称；
- 该名称对应的预期 `rolbypassrls`。

以下全部从 `v_owner_spec` 派生：

1. Owner 属性矩阵；
2. 递归审计的 `owner_hit` 判定；
3. runtime `pg_has_role` 循环中的高权限 Owner 集合；
4. 权威名单自身的完整性验证。

### 2.3 权威名单完整性验证

不得只用 `count(DISTINCT rolname)=5`。必须同时验证：

| 检查 | 目的 |
|---|---|
| `jsonb_array_length(v_owner_spec)=5` | 条目数量固定为 5 |
| 每条 `name` 存在且非 NULL | 避免空名/缺失字段 |
| 每条 `expect_bypassrls` 存在且 `jsonb_typeof(...)='boolean'` | 避免字符串 `"true"` 或 NULL 被误用 |
| `count(DISTINCT name)=5` | 名称唯一，无重复 |
| 五个名称都能在 `pg_roles` 解析 | Owner 缺失即 FAIL |

任一不满足立即 `RAISE EXCEPTION ... SQLSTATE 55000`。

---

## 三、修订缺口 2：Runtime 安全属性覆盖

### 3.1 原状态

当前正式文件：

- 无 `gcos_app.rolsuper` / `rolbypassrls` 断言；
- 无 `gcos_test_app.rolsuper` / `rolbypassrls` 断言；
- 原 R1 仅复核了 MEMBER/USAGE 与显式路径，属性覆盖为 NOT COVERED。

### 3.2 补充断言

对 `v_runtime_roles = ARRAY['gcos_app','gcos_test_app']`：

```sql
SELECT rolsuper, rolbypassrls
  INTO v_runtime_super, v_runtime_bypass
  FROM pg_roles
 WHERE rolname = r.role_name;

IF NOT FOUND THEN
  RAISE EXCEPTION 'FAIL: runtime role % missing', r.role_name USING ERRCODE='55000';
END IF;

IF v_runtime_super IS DISTINCT FROM false
   OR v_runtime_bypass IS DISTINCT FROM false THEN
  RAISE EXCEPTION
    'FAIL: runtime role % must be NOSUPERUSER and NOBYPASSRLS (rolsuper=false rolbypassrls=false)',
    r.role_name
    USING ERRCODE = '55000';
END IF;
```

语义：

- 角色缺失 → `NOT FOUND` → FAIL；
- `rolsuper=true` → FAIL；
- `rolsuper=NULL` → FAIL；
- `rolbypassrls=true` → FAIL；
- `rolbypassrls=NULL` → FAIL；
- 只有两个属性都严格为 `false` → PASS。

该属性块与成员关系块分离，不把属性检查与显式成员/权限检查混为一谈。

---

## 四、完整 SQL 修改草案

> 以下为 G12-3 DO 块完整设计草案。正式文件未修改、未执行。

```sql
-- ---------------------------------------------------------------------------
-- G12-3: Owner attributes and memberships.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;

  v_owner_spec JSONB := jsonb_build_array(
    jsonb_build_object('name','gcos_platform_definer_rls','expect_bypassrls',true),
    jsonb_build_object('name','gcos_platform_definer','expect_bypassrls',false),
    jsonb_build_object('name','gcos_ops_definer','expect_bypassrls',false),
    jsonb_build_object('name','gcos_public_index_definer','expect_bypassrls',false),
    jsonb_build_object('name','gcos_s1_owner','expect_bypassrls',false)
  );
  v_runtime_roles TEXT[] := ARRAY['gcos_app','gcos_test_app'];
  v_check_roles   TEXT[] := ARRAY['gcos_app','gcos_test_app','gcos_test_admin'];
  v_max_depth     INTEGER := 64;
  v_start_oid     OID;
  v_audit         JSONB;
  v_runtime_super BOOLEAN;
  v_runtime_bypass BOOLEAN;
BEGIN
  -- A. Validate the single authoritative Owner spec.
  IF jsonb_array_length(v_owner_spec) <> 5 THEN
    RAISE EXCEPTION 'FAIL: Owner spec must contain exactly 5 entries'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
     WHERE os.elem->>'name' IS NULL
        OR os.elem->'expect_bypassrls' IS NULL
        OR jsonb_typeof(os.elem->'expect_bypassrls') <> 'boolean'
  ) THEN
    RAISE EXCEPTION 'FAIL: Owner spec has invalid name or expect_bypassrls'
      USING ERRCODE = '55000';
  END IF;

  IF (
    SELECT count(DISTINCT os.elem->>'name')
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
  ) <> 5 THEN
    RAISE EXCEPTION 'FAIL: Owner spec names are not unique'
      USING ERRCODE = '55000';
  END IF;

  IF (
    SELECT count(*)
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
      JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
  ) <> 5 THEN
    RAISE EXCEPTION 'FAIL: one or more Owner roles from the authoritative spec are missing'
      USING ERRCODE = '55000';
  END IF;

  -- B. Owner attribute matrix, driven by the same authoritative spec.
  FOR r IN
    SELECT os.elem->>'name' AS rolname,
           (os.elem->>'expect_bypassrls')::boolean AS expect_bypassrls
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
  LOOP
    SELECT * INTO v_role FROM pg_roles WHERE rolname = r.rolname;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: Owner role % missing', r.rolname USING ERRCODE='55000';
    END IF;
    IF v_role.rolsuper OR v_role.rolcanlogin OR v_role.rolcreatedb
       OR v_role.rolcreaterole OR v_role.rolreplication OR v_role.rolinherit
       OR v_role.rolbypassrls IS DISTINCT FROM r.expect_bypassrls THEN
      RAISE EXCEPTION 'FAIL: Owner role % attributes mismatch', r.rolname USING ERRCODE='55000';
    END IF;
  END LOOP;

  -- C. Applied admin SUPERUSER assertion: unchanged.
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

  -- D. Runtime security attributes, separate from membership checks.
  FOR r IN SELECT unnest(v_runtime_roles) AS role_name LOOP
    SELECT rolsuper, rolbypassrls
      INTO v_runtime_super, v_runtime_bypass
      FROM pg_roles
     WHERE rolname = r.role_name;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: runtime role % missing', r.role_name
        USING ERRCODE = '55000';
    END IF;

    IF v_runtime_super IS DISTINCT FROM false
       OR v_runtime_bypass IS DISTINCT FROM false THEN
      RAISE EXCEPTION
        'FAIL: runtime role % must be NOSUPERUSER and NOBYPASSRLS (rolsuper=false rolbypassrls=false)',
        r.role_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- E. Recursive explicit membership path audit for all three identities.
  --    No pg_has_role is used here; SUPERUSER implicit privilege cannot leak in.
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
                 SELECT 1
                   FROM jsonb_array_elements(v_owner_spec) AS os(elem)
                   JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
                  WHERE rr.oid = s.oid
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
                 SELECT 1
                   FROM jsonb_array_elements(v_owner_spec) AS os(elem)
                   JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
                  WHERE rr.oid = m.roleid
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

      IF v_audit IS NULL THEN
        RAISE EXCEPTION 'FAIL: recursive audit result is NULL for %', r.role_name
          USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'cycle_detected') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'FAIL: membership cycle detected for %: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'depth_limit_truncated') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'FAIL: membership depth limit truncated for %: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'traversal_complete') IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION 'FAIL: membership traversal incomplete for %: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'owner_hit') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'FAIL: % has explicit membership path to a high-privilege Owner: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

    EXCEPTION
      WHEN OTHERS THEN
        IF SQLSTATE = '55000' AND SQLERRM LIKE 'FAIL:%' THEN
          RAISE;
        END IF;
        RAISE EXCEPTION
          'FAIL: recursive membership audit aborted for %: % (SQLSTATE %)',
          r.role_name, SQLERRM, SQLSTATE
          USING ERRCODE = '55000';
    END;
  END LOOP;

  -- F. Runtime-only effective privilege assertion; uses the same Owner spec.
  FOR r IN SELECT unnest(v_runtime_roles) AS role_name LOOP
    IF EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_owner_spec) AS os(elem)
        JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
       WHERE pg_has_role(r.role_name, rr.rolname, 'MEMBER')
    ) OR EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_owner_spec) AS os(elem)
        JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
       WHERE pg_has_role(r.role_name, rr.rolname, 'USAGE')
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

## 五、修改范围（相对当前正式文件）

| 当前行号 | 操作 |
|---|---|
| 292–294 | 仅追加变量声明；保留 `r RECORD` 与 `v_role pg_roles%ROWTYPE` |
| 296–314 | Owner 属性矩阵改为由 `v_owner_spec` 驱动，语义等价但名单统一 |
| 316–326 | 已落盘 admin SUPERUSER 断言原样保留 |
| 326 之后 | 新增 runtime 属性断言块（D） |
| 328–339 | 直接 `pg_auth_members` 检查替换为递归显式路径审计（E） |
| 341–355 | 三类身份 `pg_has_role(MEMBER)` 循环替换为 runtime-only MEMBER/USAGE（F） |
| 356–357 | `END` / `$$;` 不变 |
| G12-1 / G12-2 / G12-4 / G12-5 | 不变 |

本修订不新增 `v_owner_roles TEXT[]`，不再维护第二份 Owner 名称列表。

---

## 六、Fail-Closed 审查

| 条件 | 行为 |
|---|---|
| Owner spec 条目数不是 5 | FAIL |
| Owner spec 名称缺失 / NULL | FAIL |
| `expect_bypassrls` 缺失 / NULL / 非 boolean | FAIL |
| Owner 名称重复 | FAIL |
| 任一 Owner 名称无法解析到 `pg_roles` | FAIL |
| Owner 角色缺失 | FAIL |
| Owner 任一属性不符（含 `rolbypassrls` 与 spec 不一致） | FAIL |
| admin 缺失或非 SUPERUSER | FAIL |
| runtime 角色缺失 | FAIL |
| runtime `rolsuper` TRUE 或 NULL | FAIL |
| runtime `rolbypassrls` TRUE 或 NULL | FAIL |
| admin 直接 / 间接显式 Owner 路径 | FAIL |
| runtime 直接 / 间接显式 Owner 路径 | FAIL |
| runtime `pg_has_role(MEMBER)` 或 `USAGE` true | FAIL |
| 循环路径 | FAIL |
| 深度 64 且仍有下一层边 | FAIL |
| JSONB 字段 NULL / 缺失 / 非 boolean | FAIL |
| 普通 SQL / PLpgSQL 异常 | 包装为 55000 FAIL |
| `QUERY_CANCELED` / `ASSERT_FAILURE` | 不被 `WHEN OTHERS` 捕获，由外层非零退出 FAIL |

---

## 七、异常状态矩阵

> 静态设计预期，未执行。

| 编号 | 场景 | 预期 | 触发点 |
|---|---|---|---|
| A01 | 基线：spec 正确、Owner/admin/runtime 状态正确、无显式路径 | PASS | 全部断言通过 |
| A02 | Owner spec 只有 4 条 | FAIL | `jsonb_array_length <> 5` |
| A03 | Owner spec 有两个相同名称 | FAIL | `count(DISTINCT name) <> 5` |
| A04 | `expect_bypassrls` 写成字符串 `"true"` | FAIL | `jsonb_typeof <> 'boolean'` |
| A05 | `expect_bypassrls` 为 JSON null | FAIL | 结构检查 |
| A06 | Owner 名称在 `pg_roles` 不存在 | FAIL | spec 解析检查 + 属性循环 |
| A07 | `gcos_platform_definer_rls` 失去 BYPASSRLS | FAIL | 属性矩阵按 spec 比对 |
| A08 | 某非预期 Owner 获得 BYPASSRLS | FAIL | 属性矩阵按 spec 比对 |
| A09 | admin 缺失 | FAIL | admin SUPERUSER 断言 |
| A10 | admin 非 SUPERUSER | FAIL | admin SUPERUSER 断言 |
| A11 | admin 直接 GRANT 到 Owner | FAIL | 递归 `owner_hit` |
| A12 | admin 经中间角色 GRANT 到 Owner | FAIL | 递归 `owner_hit` |
| A13 | admin 仅 SUPERUSER 隐式权限、无显式路径 | PASS | 不对 admin 执行 `pg_has_role` |
| A14 | `gcos_app` 缺失 | FAIL | runtime 属性断言 |
| A15 | `gcos_test_app` 缺失 | FAIL | runtime 属性断言 |
| A16 | `gcos_app.rolsuper=true` | FAIL | runtime 属性断言 |
| A17 | `gcos_app.rolsuper IS NULL` | FAIL | `IS DISTINCT FROM false` |
| A18 | `gcos_test_app.rolbypassrls=true` | FAIL | runtime 属性断言 |
| A19 | `gcos_test_app.rolbypassrls IS NULL` | FAIL | `IS DISTINCT FROM false` |
| A20 | runtime 直接 GRANT 到 Owner | FAIL | 递归 + `pg_has_role` |
| A21 | runtime 经中间角色 GRANT 到 Owner | FAIL | 递归 + `pg_has_role(MEMBER)` |
| A22 | runtime `pg_has_role(...,'USAGE')` true | FAIL | runtime USAGE 断言 |
| A23 | 成员关系循环 | FAIL | `cycle_detected` |
| A24 | 深度 64 且仍有子边 | FAIL | `depth_limit_truncated` |
| A25 | JSONB 状态字段缺失 | FAIL | `IS DISTINCT FROM` |
| A26 | 普通 catalog 异常 | FAIL | `WHEN OTHERS` 包装 |
| A27 | `QUERY_CANCELED` / `ASSERT_FAILURE` | FAIL | 外层非零退出 |

---

## 八、方案风险与推荐

### 风险

1. 用 JSONB 权威名单替换原 Owner 属性 VALUES 后，差异面积大于原 R1，但这是消除双名单漂移的必要改动。
2. JSONB 结构验证必须完整；本报告已覆盖长度、字段、类型、唯一性、可解析性。
3. runtime 属性断言为新增严格检查，若当前 runtime 角色实际不满足，会在 G12 重跑时 FAIL；这是期望的 Fail-Closed 行为。
4. 本修订仍未执行，所有语义均为静态设计预期。

### 推荐

**推荐采用本修订（R1-C）**：在原 R1 基础上统一 Owner 权威名单并补充 runtime 属性断言。

理由：

- 单一权威 Owner 名单消除配置漂移；
- runtime 属性从 NOT COVERED 变为严格覆盖；
- 原 R1 全部安全目标保留；
- admin 误报问题仍然解决；
- 不修改 G12-1/G12-2/G12-4/G12-5。

---

## 九、未修改、未执行事项

本轮明确未执行：

- 未修改任何正式 SQL 文件；
- 未连接 PostgreSQL；
- 未执行 SQL；
- 未重跑 G12；
- 未执行 G12-4/G12-5 或 T1–T12；
- 未修改角色、权限、Migration 或应用源码；
- 未覆盖原设计报告；
- 未实施任何补丁。

本报告不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**DESIGN COMPLETE**

提交报告后停止，等待创始人审批。
