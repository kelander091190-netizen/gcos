# GCOS G12-3 SUPERUSER 语义分析与最小修订设计报告

- 文件：`GCOS_MVP05_S2_G12_3_SUPERUSER_SEMANTICS_DESIGN_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-SUPERUSER-SEMANTICS-ANALYSIS-001`
- 任务类型：READ-ONLY SOURCE REVIEW + NON-DESTRUCTIVE DESIGN
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 原始文件 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 原始文件大小：27,357 bytes
- 原始文件行数：555（LF 计数）
- 编码：UTF-8，无 BOM，无 CRLF
- 最终状态：**DESIGN COMPLETE**

> 本报告只做源代码只读审查与非破坏性设计。未连接 PostgreSQL，未执行任何 SQL，未修改 G12/Migration/账本/角色/ACL，未执行 G12-4/G12-5 或 T1–T12。

---

## 一、背景与失败事实

已知 G12 执行结果：

- G12-1 PASS；
- G12-2 PASS；
- G12-3 FAIL：`gcos_test_admin has MEMBER/USAGE on a high-privilege Owner`；
- 原始退出码 3；
- `pg_auth_members` 中应用/管理员到五个 Owner 的显式成员关系为 0；
- `gcos_app`、`gcos_test_app` 对 Owner 的 `MEMBER` 为 false；
- 数据库未被修改。

失败发生在 G12-3 的第二个循环，即 `pg_has_role(r.member_name, granted.rolname, 'MEMBER')` 对 `gcos_test_admin` 返回 true。

---

## 二、原始断言逻辑（G12-3，行 316–343）

原始文件第 316–327 行检查显式成员关系：

```sql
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
```

原始文件第 329–343 行检查有效成员关系：

```sql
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
```

该循环把三个身份放在同一集合里：

- `gcos_app`：应用运行时角色，非 SUPERUSER；
- `gcos_test_app`：集成测试应用角色，非 SUPERUSER；
- `gcos_test_admin`：迁移管理员，SUPERUSER、BYPASSRLS。

---

## 三、失败原因与 PostgreSQL 语义

### 3.1 为什么 SUPERUSER 的 `pg_has_role(..., 'MEMBER')` 返回 true？

PostgreSQL 16 文档对 `pg_has_role` 的定义是：

- `MEMBER`：目标用户直接或间接是该角色的成员，不考虑具体权限是否通过 INHERIT 可用；
- `USAGE`：目标角色的权限是否无需 `SET ROLE` 即可直接使用；
- `SET`：是否可通过 `SET ROLE` 切换到该角色。

同时，PostgreSQL 16 `Role Attributes` 文档明确说明：

> A database superuser bypasses all permission checks, except the right to log in.

因此，SUPERUSER 在权限检查函数（包括 `pg_has_role`）中会被视为拥有所有角色的权限/成员语义。这是**权限检查层面的隐式语义**，不是 `pg_auth_members` 中的显式 GRANT 行。

所以：

```text
pg_auth_members 中 gcos_test_admin -> Owner 的显式行 = 0
pg_has_role('gcos_test_admin', 'gcos_s1_owner', 'MEMBER') = true
```

两者并不矛盾：前者是显式授权事实，后者是 SUPERUSER 隐式权限语义。

### 3.2 `pg_auth_members` 与 `pg_has_role` 的职责差异

| 机制 | 反映什么 | 是否包含 SUPERUSER 隐式语义 | 适合用途 |
|---|---|---|---|
| `pg_auth_members` | 显式 GRANT 出来的直接成员关系 | 否 | 审计“是否真的授予过 Owner 成员关系” |
| `pg_has_role(...,'MEMBER')` | 有效/直接或间接成员权限检查结果 | 是，SUPERUSER 返回 true | 审计非 SUPERUSER 运行时角色是否实际获得成员权限 |
| `pg_has_role(...,'USAGE')` | 权限是否无需 SET ROLE 即可使用 | 是，SUPERUSER 返回 true | 审计权限是否可直接使用 |

### 3.3 当前 G12-3 是否混淆了两种语义？

**是。**

当前 G12-3：

1. 第一段用 `pg_auth_members` 正确检查显式成员关系；
2. 第二段又把 `gcos_test_admin` 与运行时角色一起交给 `pg_has_role(...,'MEMBER')`；
3. 对于 SUPERUSER，`pg_has_role` 的 true 是必然结果，不代表任何 GRANT、成员关系变化或安全边界降低；
4. 因此该断言把“SUPERUSER 隐式权限语义”误判为“获得了 Owner 成员权限”。

这是**断言逻辑缺陷**，不是数据库状态缺陷。

---

## 四、七项必答问题

### 1. 为什么 SUPERUSER 的 `pg_has_role(..., 'MEMBER')` 会返回 true？

因为 PostgreSQL SUPERUSER 绕过所有权限检查；`pg_has_role` 是权限检查函数，会按超级用户的有效权限语义返回 true。它不要求 `pg_auth_members` 中存在显式 GRANT 行。

### 2. 当前 G12-3 是否混淆显式成员关系和隐式超级用户权限？

是。第一段 `pg_auth_members` 是显式事实检查；第二段 `pg_has_role` 是有效权限检查。将 SUPERUSER 管理账户放入第二段，会把隐式语义误判成显式成员关系泄露。

### 3. 是否应将 `gcos_test_admin` 作为迁移管理员单独处理？

**应当。**

`gcos_test_admin` 是迁移管理员，不是应用运行时账户。它的 SUPERUSER/BYPASSRLS 是已批准的迁移执行身份属性。应单独分类，只要求：

- 显式 `pg_auth_members` 中没有到五个 Owner 的 GRANT；
- 角色属性明确记录为迁移管理员 SUPERUSER；
- 不把 `pg_has_role(...,'MEMBER')` 的 SUPERUSER 隐式 true 当作失败。

### 4. 如何保证 `gcos_app` 和 `gcos_test_app` 仍然不能获得五个 Owner 的成员权限？

保留并加强运行时边界：

- 对三者继续保留 `pg_auth_members` 显式成员关系 0 行检查；
- 对 `gcos_app`、`gcos_test_app` 继续保留 `pg_has_role(...,'MEMBER')`/`USAGE` 必须为 false 的有效权限检查；
- 断言二者 `rolsuper=false`、`rolbypassrls=false`；
- 由于 `pg_has_role` 对非 SUPERUSER 会检查直接或间接成员关系，因此也能覆盖通过中间角色间接获得 Owner 权限的情况。

### 5. 是否能保留对五个 Owner 属性、成员关系及 BYPASSRLS 边界的全部安全检查？

能。修订仅调整“检查对象分类”和“检查手段”，不删除任何实质断言：

- Owner 属性循环保持原样，包括 `gcos_platform_definer_rls` 唯一 BYPASSRLS、其他 Owner 非 BYPASSRLS、全部 NOLOGIN/NOSUPERUSER/NOINHERIT 等；
- 显式成员关系检查保持，并作为所有身份的统一硬门禁；
- 运行时角色的有效成员检查保持；
- 迁移管理员的 SUPERUSER 身份被显式声明和检查；
- G12-4/G12-5 无需改动。

### 6. 最小修订方案是否会降低任何实际安全要求？

不会。

被移除的不是安全边界，而是一个对 SUPERUSER 必然为 true、无法表达“显式 Owner 成员关系”的无效断言。替代方案用 `pg_auth_members=0` 更准确地审计显式授权事实，同时继续对应用运行时角色执行 `pg_has_role` 有效权限门禁。

SUPERUSER 本身本就绕过所有权限检查；把它的 `pg_has_role` 结果当成 Owner 成员关系，既不能增加实际防护，也会掩盖真正的显式授权风险。

### 7. 如何确保未来替换迁移管理员时，断言仍然有效？

采用“角色分类 + 单一配置点”的设计：

- 在 G12-3 中集中定义：
  - `v_owner_roles`：五个 Owner；
  - `v_runtime_roles`：`gcos_app`、`gcos_test_app`；
  - `v_admin_roles`：当前迁移管理员，如 `gcos_test_admin`。
- 所有身份统一通过 `pg_auth_members` 检查显式成员关系；
- `v_runtime_roles` 必须为非 SUPERUSER，并执行 `pg_has_role` 有效成员检查；
- `v_admin_roles` 必须按设计断言为 SUPERUSER，并执行显式成员关系 0 行检查；
- 若未来管理员改为非 SUPERUSER，则必须把它移入 `v_runtime_roles` 或重新批准新的分类，不能自动放宽；
- 每次替换管理员后必须重新执行 G12-3 与完整 G12，不得只替换名称而不复核角色属性。

---

## 五、最小修订方案

### 5.1 修订原则

1. 不改 G12-1/G12-2/G12-4/G12-5；
2. 不改 Owner 属性矩阵；
3. 不改任何数据库状态；
4. 只把 G12-3 中“身份分类 + 有效成员检查”逻辑拆开；
5. 保持失败时 SQLSTATE `55000` 与 `FAIL:` 前缀。

### 5.2 建议的修订后 G12-3 逻辑（草案，不落盘、不执行）

```sql
DO $$
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;
  v_owner_roles     TEXT[] := ARRAY[
    'gcos_platform_definer_rls','gcos_platform_definer','gcos_ops_definer',
    'gcos_public_index_definer','gcos_s1_owner'
  ];
  v_runtime_roles   TEXT[] := ARRAY['gcos_app','gcos_test_app'];
  v_admin_roles     TEXT[] := ARRAY['gcos_test_admin'];
BEGIN
  -- 1. Owner attributes (unchanged from original)
  --   gcos_platform_definer_rls expect_bypassrls = TRUE
  --   other four Owners expect_bypassrls = FALSE

  -- 2. Universal explicit membership boundary
  IF EXISTS (
    SELECT 1
      FROM pg_auth_members m
      JOIN pg_roles member_role ON member_role.oid = m.member
      JOIN pg_roles granted_role ON granted_role.oid = m.roleid
     WHERE member_role.rolname = ANY(v_runtime_roles || v_admin_roles)
       AND granted_role.rolname = ANY(v_owner_roles)
  ) THEN
    RAISE EXCEPTION 'FAIL: runtime/admin has explicit membership in a high-privilege Owner'
      USING ERRCODE = '55000';
  END IF;

  -- 3. Migration administrator classification
  FOR r IN SELECT unnest(v_admin_roles) AS role_name LOOP
    SELECT * INTO v_role FROM pg_roles WHERE rolname = r.role_name;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: migration administrator role % missing', r.role_name
        USING ERRCODE = '55000';
    END IF;
    IF NOT v_role.rolsuper THEN
      RAISE EXCEPTION 'FAIL: migration administrator % must be SUPERUSER under current design', r.role_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- 4. Runtime role effective membership boundary
  FOR r IN SELECT unnest(v_runtime_roles) AS role_name LOOP
    SELECT * INTO v_role FROM pg_roles WHERE rolname = r.role_name;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: runtime role % missing', r.role_name
        USING ERRCODE = '55000';
    END IF;
    IF v_role.rolsuper OR v_role.rolbypassrls THEN
      RAISE EXCEPTION 'FAIL: runtime role % must not be SUPERUSER or BYPASSRLS', r.role_name
        USING ERRCODE = '55000';
    END IF;
    IF EXISTS (
      SELECT 1
        FROM pg_roles granted
       WHERE granted.rolname = ANY(v_owner_roles)
         AND (pg_has_role(r.role_name, granted.rolname, 'MEMBER')
              OR pg_has_role(r.role_name, granted.rolname, 'USAGE'))
    ) THEN
      RAISE EXCEPTION 'FAIL: % has MEMBER/USAGE on a high-privilege Owner', r.role_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;
```

说明：上述草案仅用于设计说明。当前任务未修改正式 G12 文件，未执行该 SQL。

---

## 六、修订前后逻辑对照

| 维度 | 修订前 | 修订后（建议） | 安全影响 |
|---|---|---|---|
| Owner 属性检查 | 五个 Owner 属性与 BYPASSRLS 逐项检查 | 保持原样 | 无降低 |
| 显式成员关系 | `pg_auth_members` 检查 app/test/admin | 统一检查 runtime/admin，集中身份列表 | 更清晰 |
| 有效成员关系 | app/test/admin 全部用 `pg_has_role(MEMBER)` | 仅 runtime roles 使用 `MEMBER`+`USAGE` | 消除 SUPERUSER 误判 |
| 迁移管理员 | 与应用角色混在一起 | 单独分类，断言 SUPERUSER + 无显式 Owner 成员 | 更严格、更明确 |
| 应用角色 | 已检查 MEMBER | 增加非 SUPERUSER/非 BYPASSRLS，并检查 MEMBER/USAGE | 加强 |
| 未来管理员替换 | 无分类点，需改多处字符串 | 单点配置 `v_admin_roles` | 可维护 |
| 失败语义 | SUPERUSER 隐式 true 导致假失败 | 真显式授权或真运行时权限越界才失败 | 降低误报，不降低安全 |

---

## 七、安全边界影响分析

修订后仍保留以下硬边界：

1. 五个 Owner 必须存在，且属性精确匹配：
   - `gcos_platform_definer_rls`：BYPASSRLS=true；
   - 其余四个 Owner：BYPASSRLS=false；
   - 全部 NOLOGIN、NOSUPERUSER、NOINHERIT、NOCREATEDB、NOCREATEROLE、NOREPLICATION。
2. 任何 runtime/admin 身份不得在 `pg_auth_members` 中显式成为 Owner 成员。
3. `gcos_app`、`gcos_test_app` 必须是非 SUPERUSER、非 BYPASSRLS，且不得通过直接或间接成员关系获得 Owner 权限。
4. 迁移管理员可以是 SUPERUSER，但不得有显式 Owner 成员关系；其 SUPERUSER 状态必须被显式断言。
5. G12-4/G12-5 的表/列/RLS/触发器边界不变。

实际安全要求未降低；修订只是把“SUPERUSER 隐式权限语义”从“角色成员关系事实”中分离出来。

---

## 八、静态测试矩阵（仅设计，未执行）

| 编号 | 场景 | 修订前结果 | 修订后预期 | 说明 |
|---|---|---|---|---|
| T01 | 当前基线：无显式 Owner 成员；admin 为 SUPERUSER；runtime 非 SUPERUSER | FAIL（G12-3） | PASS | 消除 SUPERUSER 隐式误判 |
| T02 | `gcos_app` 被显式 GRANT 为某 Owner 成员 | FAIL | FAIL | `pg_auth_members` 检查捕获 |
| T03 | `gcos_test_app` 通过中间角色间接成为 Owner 成员 | FAIL | FAIL | runtime `pg_has_role(MEMBER)` 捕获 |
| T04 | `gcos_test_admin` 被显式 GRANT 为某 Owner 成员 | FAIL | FAIL | 统一显式成员检查捕获 |
| T05 | 管理员替换为另一 SUPERUSER，已更新 `v_admin_roles`，无显式成员 | FAIL（旧脚本） | PASS | 单点配置生效 |
| T06 | 管理员替换为非 SUPERUSER，仍放在 `v_admin_roles` | 不可判定 | FAIL | 断言 SUPERUSER 期望，fail-closed |
| T07 | `gcos_app` 被提升为 SUPERUSER | 可能漏检 | FAIL | runtime 属性检查捕获 |
| T08 | 某 Owner 被加上 LOGIN 或 INHERIT | FAIL | FAIL | Owner 属性检查保持 |
| T09 | `gcos_platform_definer_rls` 失去 BYPASSRLS | FAIL | FAIL | Owner BYPASSRLS 矩阵保持 |
| T10 | `gcos_public_index_definer` 获得 BYPASSRLS | FAIL | FAIL | Owner BYPASSRLS 矩阵保持 |
| T11 | runtime 角色获得 Owner `USAGE` 但无显式 GRANT 行 | 不一致 | FAIL | runtime `MEMBER`+`USAGE` 双检 |
| T12 | 无显式成员、无隐式成员、Owner 属性全部正确 | PASS | PASS | 正常通过路径 |

以上为静态预期矩阵，本任务未创建测试角色、未执行 GRANT/REVOKE、未执行任何 SQL。

---

## 九、原始文件与未执行事项

### 9.1 原始文件完整性

- 文件：`infrastructure/db/postgres_security_acceptance.sql`
- SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 大小：27,357 bytes
- 行数：555
- BOM：无
- CRLF：无

本任务未修改该文件。

### 9.2 明确未执行

- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未修改 G12 正式 SQL；
- 未修改任何 Migration 或冻结账本；
- 未修改角色、ACL、SUPERUSER 或 BYPASSRLS；
- 未执行 G12-4、G12-5；
- 未执行 T1–T12；
- 未切换 CartModule；
- 未修改应用源码；
- 未执行备份或数据库相关操作。

---

## 十、结论

G12-3 的失败来自断言逻辑把 SUPERUSER 的隐式权限语义误当成显式 Owner 成员关系。`pg_auth_members` 显示没有显式授权，运行时应用角色也没有 Owner 成员权限，因此不是数据库安全状态退化。

最小修订方案通过身份分类、统一显式成员检查、runtime 有效权限检查和迁移管理员 SUPERUSER 显式断言，在不降低任何实际安全要求的前提下消除误报，并保留未来替换管理员时的 fail-closed 行为。

最终状态：**DESIGN COMPLETE**

完成后立即停止，等待创始人批准。
