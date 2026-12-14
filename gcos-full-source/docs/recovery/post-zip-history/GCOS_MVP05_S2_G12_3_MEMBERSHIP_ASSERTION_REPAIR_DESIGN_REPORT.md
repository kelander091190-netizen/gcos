# GCOS G12-3 成员关系断言修复设计报告

- 文件：`GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_DESIGN_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-MEMBERSHIP-ASSERTION-REPAIR-DESIGN-001`
- 任务类型：READ-ONLY REVIEW + PATCH DESIGN
- 授权状态：仅限只读审查与设计，不授权文件修改
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 当前正式文件 SHA-256：`3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582`
- 最终状态：**DESIGN COMPLETE**

> 本报告只做只读审查与补丁设计。未修改任何正式文件，未连接 PostgreSQL，未执行 SQL，未重跑 G12，未执行 G12-4/G12-5 或 T1–T12。以下 SQL 均为设计草案，不构成文件修改授权或数据库执行授权。

---

## 一、当前正式文件 SHA-256

只读复核命令：

```bash
sha256sum "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql"
```

输出：

```text
3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582 *E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql
```

结论：与任务给定的当前正式基线一致。该文件已包含方案 A 的 `gcos_test_admin` SUPERUSER 属性断言。

---

## 二、原始断言实际结构及行号

当前 G12-3 位于第 288–357 行。

| 子段 | 当前行号 | 内容 | 本设计处理 |
|---|---:|---|---|
| DO / DECLARE | 291–294 | `r RECORD; v_role pg_roles%ROWTYPE;` | 仅追加变量，不删除原有声明 |
| Owner 属性矩阵 | 296–314 | 五个 Owner 的 `rolsuper/rolcanlogin/.../rolbypassrls` | **原样保留** |
| admin SUPERUSER 断言 | 316–326 | 方案 A：`IF NOT EXISTS (... rolsuper IS TRUE) ... 55000` | **原样保留** |
| 直接 `pg_auth_members` 检查 | 328–339 | 单层显式直接成员关系，三类身份 + 五 Owner | 由递归显式路径审计替换 |
| `pg_has_role(...,'MEMBER')` 循环 | 341–355 | 三类身份全部执行 MEMBER 检查 | 由 runtime-only MEMBER/USAGE 替换 |
| `END` / `$$;` | 356–357 | 块结束 | 不变 |

正式文件全文只读检索确认：

- 无 `pg_has_role(...,'USAGE')`；
- 无 `gcos_app` / `gcos_test_app` 的 `rolsuper` 或 `rolbypassrls` 断言；
- 无递归 CTE、`v_audit`、`cardinality(`、`v_admin_roles`、`v_runtime_roles`。

因此本设计**不能**假设递归变量或 JSONB 门禁已存在。

---

## 三、SUPERUSER 误报原因

### 3.1 直接证据

当前第 341–355 行循环：

```sql
FOR r IN
  SELECT * FROM (VALUES
    ('gcos_app'),('gcos_test_app'),('gcos_test_admin')
  ) AS v(member_name)
LOOP
  IF EXISTS (
    SELECT 1 FROM pg_roles granted
     WHERE granted.rolname IN (...)
       AND pg_has_role(r.member_name, granted.rolname, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'FAIL: % has MEMBER/USAGE on a high-privilege Owner', r.member_name
      USING ERRCODE = '55000';
  END IF;
END LOOP;
```

它把 `gcos_test_admin` 与 runtime 角色一起执行 `pg_has_role(...,'MEMBER')`。

### 3.2 语义原因

PostgreSQL 中：

- `pg_has_role(role, target, 'MEMBER')` 对 SUPERUSER 返回 true，因为 SUPERUSER 隐式拥有所有角色权限；
- 这种 true **不来自** `pg_auth_members` 中的显式 GRANT 行；
- 因此即使 `gcos_test_admin` 对五个 Owner 的显式成员关系为 0 行，原断言仍会误报 FAIL。

历史 G12 在 G12-3 的失败正是这一语义误判，而不是数据库安全状态退化。

### 3.3 为什么只保留直接 `pg_auth_members` 检查也不够

第 328–339 行的直接检查只读 `pg_auth_members`，不会误报 SUPERUSER 隐式权限；但它只能发现**直接**成员关系，无法发现：

```text
gcos_test_admin -> bridge_role -> gcos_s1_owner
```

这类显式间接路径。admin 跳过 `pg_has_role` 后，若不加递归检查，间接路径会被遗漏。

因此必须同时满足：

1. 显式关系只用 `pg_auth_members` 判断，不调用 `pg_has_role` 判断 admin；
2. 显式关系必须支持直接与间接路径；
3. runtime 仍保留有效权限检查。

---

## 四、`pg_auth_members` 成员方向

`pg_auth_members` 每行表示一条显式授权边：

- `member`：成为成员的角色；
- `roleid`：被授予的角色（group role / Owner）；
- `grantor`：授权者；
- `admin_option` / `inherit_option` / `set_option`：授权选项。

因此从某个身份查找其到 Owner 的显式路径时，应：

1. 以该身份 OID 作为起点；
2. 反复查找 `m.member = current_oid` 的边；
3. 沿 `m.roleid` 前进；
4. 若任一到达节点是五个 Owner 之一，则 `owner_hit=true` → FAIL。

即：

```text
member -> roleid -> roleid -> ... -> Owner
```

### 直接与间接

| 类型 | 定义 | 当前正式文件覆盖 |
|---|---|---|
| 直接成员关系 | 身份 OID 直接出现在 `pg_auth_members.member`，且 `roleid` 是 Owner | 第 328–339 行覆盖 |
| 间接成员关系 | 经一个或多个中间角色的显式 GRANT 链到达 Owner | 未覆盖 |
| SUPERUSER 隐式权限 | 无 `pg_auth_members` 行，但 SUPERUSER 天然通过权限检查 | 被 `pg_has_role` 误判 |

---

## 五、修复方案比较与推荐

### 方案 R1（推荐）：统一递归显式路径审计 + runtime-only 权限检查

- 保留：Owner 属性矩阵、admin SUPERUSER 断言；
- 替换：直接成员检查 → 三类身份递归显式路径审计；
- 替换：三类身份 `pg_has_role(MEMBER)` → runtime-only `MEMBER` + `USAGE`；
- 追加：DECLARE 变量（不删除原有 `r`、`v_role`）。

优点：

- 单一权威显式路径门禁，admin 直接与间接路径都覆盖；
- 不用 `pg_has_role` 判断 admin，消除 SUPERUSER 误报；
- runtime 保留 MEMBER 并新增 USAGE，安全约束不降反升；
- JSONB Fail-Closed、深度 64、循环检测完整；
- 与创始人此前已审定的递归设计一致。

缺点：

- 差异行数较多；
- 需同时替换两个成员关系块。

### 方案 R2：保留原直接检查，另加 admin-only 递归间接检查

- 保留第 328–339 行直接检查；
- 新增 admin-only 递归检查，只查间接路径；
- 把第 341–355 行 `pg_has_role` 循环改为 runtime-only。

优点：

- 原直接检查不动，表面差异较小。

缺点：

- 显式成员逻辑分成两处：直接检查 + admin 递归；
- 五 Owner 列表与三类身份列表存在多份硬编码，未来易漂移；
- runtime 间接路径仍只靠 `pg_has_role(MEMBER)` 兜底，没有显式路径审计；
- 不符合“统一显式成员事实”的审计目标。

### 推荐

**推荐方案 R1。**

理由：虽然行数更多，但它是满足全部目标的最小**逻辑**方案：一个递归门禁覆盖三类身份直接与间接显式路径，runtime 权限检查独立保留，admin SUPERUSER 断言保持不动，不引入双配置源。

---

## 六、完整 SQL 修改草案（方案 R1）

> 以下为 G12-3 DO 块的设计替换草案。正式文件未修改、未执行。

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
  v_check_roles   TEXT[] := ARRAY['gcos_app','gcos_test_app','gcos_test_admin'];
  v_max_depth     INTEGER := 64;
  v_start_oid     OID;
  v_owner_count   INTEGER;
  v_audit         JSONB;
BEGIN
  -- A. Original Owner attribute assertion: unchanged.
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

  -- B. Applied admin SUPERUSER assertion: unchanged.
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

  -- C. Owner set must resolve to exactly five roles.
  SELECT count(DISTINCT rolname)
    INTO v_owner_count
    FROM pg_roles
   WHERE rolname = ANY(v_owner_roles);

  IF v_owner_count <> 5 THEN
    RAISE EXCEPTION 'FAIL: expected 5 Owner roles, resolved %', v_owner_count
      USING ERRCODE = '55000';
  END IF;

  -- D. Recursive explicit membership path audit for all three identities.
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

      -- NULL-safe, Fail-Closed gates.
      IF v_audit IS NULL THEN
        RAISE EXCEPTION 'FAIL: recursive audit result is NULL for %', r.role_name
          USING ERRCODE = '55000';
      END IF;

      -- Priority: cycle > depth truncation > incompleteness > owner hit.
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

  -- E. Runtime-only effective privilege assertion.
  --    gcos_test_admin is intentionally excluded; its SUPERUSER identity is
  --    asserted in block B and its explicit paths are covered in block D.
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

### 6.1 精确修改范围（相对当前正式文件）

| 当前行号 | 操作 |
|---|---|
| 292–294 | 仅追加变量声明，不删除 `r` / `v_role` |
| 296–314 | Owner 属性矩阵原样保留 |
| 316–326 | admin SUPERUSER 断言原样保留 |
| 328–339 | 直接 `pg_auth_members` 块替换为递归审计 |
| 341–355 | 三类身份 `pg_has_role(MEMBER)` 块替换为 runtime-only MEMBER/USAGE |
| 356–357 | `END` / `$$;` 不变 |
| G12-1 / G12-2 / G12-4 / G12-5 | 不变 |

### 6.2 SQLSTATE 与异常

- 所有主动失败使用 `55000`，与 G12-3 一致；
- `WHEN OTHERS` 捕获普通异常并包装为 `55000`，`FAIL:` 原样重抛；
- `QUERY_CANCELED` / `ASSERT_FAILURE` 不被 `WHEN OTHERS` 捕获，由外层执行器非零退出处理；
- JSONB 四字段使用 `->` + `IS DISTINCT FROM` 与 JSONB boolean 精确比较，NULL / 缺失 / 非 boolean 均 FAIL。

---

## 七、安全边界与 Fail-Closed 分析

| 项目 | 设计 |
|---|---|
| 显式成员事实来源 | 只读 `pg_auth_members`，不使用 `pg_has_role` 判断 admin |
| SUPERUSER 隐式权限 | 不进入显式路径结果；admin 不做 `pg_has_role` |
| 直接路径 | 递归深度 1 命中 |
| 间接路径 | 递归多层命中 |
| 循环 | `oid_path` + `cycle` 检测，`cycle_detected=true` 即 FAIL |
| 最大深度 | 64；达上限且仍有子边 → `depth_limit_truncated=true` → FAIL |
| 遍历完整性 | `traversal_complete` 必须严格为 JSONB `true` |
| 路径证据 | `role_path`、`role_path_oids`、`grantor`、`admin_option`、`inherit_option`、`set_option` 全保留 |
| 判定优先级 | 循环 > 深度超限 > 遍历不完整 > Owner 命中；任一均 FAIL |
| runtime | MEMBER 与 USAGE 双检，非 SUPERUSER 假设下有效 |
| 管理层断言 | admin 存在且 SUPERUSER 继续由已落盘方案 A 保证 |

---

## 八、runtime 属性覆盖审查

明确结论：

| 检查项 | 当前正式文件 | 本设计 |
|---|---|---|
| `gcos_app.rolsuper=false` | 无 | 不新增 |
| `gcos_test_app.rolsuper=false` | 无 | 不新增 |
| `gcos_app.rolbypassrls=false` | 无 | 不新增 |
| `gcos_test_app.rolbypassrls=false` | 无 | 不新增 |
| runtime MEMBER 权限 | 有（三类身份循环） | 保留且收窄为 runtime-only |
| runtime USAGE 权限 | 无 | 新增 |
| runtime 显式路径递归 | 无 | 新增（三类身份均检查） |

因此：

- runtime `NOSUPERUSER` / `NOBYPASSRLS` 仍为 **NOT COVERED**；
- 本设计不声称覆盖 runtime 属性；
- 若创始人要求补齐，必须另行授权新增属性断言，不得在本修复中静默加入。

---

## 九、异常角色状态预期矩阵

> 全部为静态设计预期，未执行。

| 编号 | 场景 | 预期 | 触发点 |
|---|---|---|---|
| E01 | 基线：admin SUPERUSER、无显式路径；runtime 非 SUPERUSER、无成员 | PASS | 全部断言通过 |
| E02 | `gcos_test_admin` 不存在 | FAIL | admin SUPERUSER 断言 |
| E03 | `gcos_test_admin` 存在但非 SUPERUSER | FAIL | admin SUPERUSER 断言 |
| E04 | admin 直接 GRANT 到 Owner | FAIL | 递归 `owner_hit=true` |
| E05 | admin 经中间角色 GRANT 到 Owner | FAIL | 递归 `owner_hit=true` |
| E06 | admin 仅 SUPERUSER 隐式权限、无显式行 | PASS | 不执行 admin `pg_has_role` |
| E07 | runtime 直接 GRANT 到 Owner | FAIL | 递归 + `pg_has_role` |
| E08 | runtime 经中间角色 GRANT 到 Owner | FAIL | 递归 + `pg_has_role(MEMBER)` |
| E09 | runtime `pg_has_role(MEMBER)` 为 true | FAIL | runtime 块 |
| E10 | runtime `pg_has_role(USAGE)` 为 true | FAIL | runtime 块（新增） |
| E11 | runtime 被提升为 SUPERUSER | NOT COVERED | 本设计不新增 runtime 属性断言 |
| E12 | runtime 获得 BYPASSRLS | NOT COVERED | 本设计不新增 runtime 属性断言 |
| E13 | Owner 缺失或属性不符 | FAIL | Owner 属性矩阵原样保留 |
| E14 | 成员关系循环 | FAIL | `cycle_detected=true` |
| E15 | 深度 64 且仍有下一层边 | FAIL | `depth_limit_truncated=true` |
| E16 | JSONB 字段 NULL / 缺失 / 非 boolean | FAIL | `IS DISTINCT FROM` 精确比较 |
| E17 | 普通 SQL / PLpgSQL 异常 | FAIL | `WHEN OTHERS` 包装为 55000 |
| E18 | `QUERY_CANCELED` / `ASSERT_FAILURE` | FAIL（外层非零退出） | 不被 `WHEN OTHERS` 捕获 |
| E19 | 五 Owner 角色解析数不足 | FAIL | `v_owner_count <> 5` |
| E20 | 显式路径边 `inherit_option=false,set_option=false` | FAIL | 显式路径存在即命中 |

---

## 十、方案风险及最终推荐

### 风险

1. 递归方案改动 G12-3 两个成员关系块，差异面积大于 R2，但仍在单一 G12-3 DO 块内。
2. 新增 JSONB 门禁与深度上限需要静态复核（本设计已完成，未执行）。
3. runtime USAGE 为新增断言，会提高严格度；需创始人确认是否接受。
4. 本设计不修复 runtime 属性未覆盖问题，需另案授权。

### 最终推荐

推荐 **方案 R1**：以当前正式文件为基线，保留 Owner 属性矩阵与已落盘 admin SUPERUSER 断言，用统一递归显式路径审计替换两个旧成员关系块，并把 runtime 权限检查收窄为 MEMBER + USAGE。

该方案：

- 消除 SUPERUSER 隐式权限误报；
- 覆盖 admin 直接与间接显式路径；
- 不削弱 runtime 约束；
- 不遗漏 admin 显式成员关系；
- Fail-Closed 完整；
- 不触及 G12-1/G12-2/G12-4/G12-5。

---

## 十一、未修改、未执行事项

本轮明确未执行：

- 未修改 `infrastructure/db/postgres_security_acceptance.sql`；
- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未重跑 G12；
- 未执行 G12-4/G12-5 或 T1–T12；
- 未修改角色、权限、Migration 或应用源码；
- 未覆盖历史报告和证据；
- 未新增 runtime NOSUPERUSER/NOBYPASSRLS 断言；
- 未落盘任何递归 CTE 或变量。

本报告不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**DESIGN COMPLETE**

仅提交设计报告，等待创始人审批。不得自行实施补丁。
