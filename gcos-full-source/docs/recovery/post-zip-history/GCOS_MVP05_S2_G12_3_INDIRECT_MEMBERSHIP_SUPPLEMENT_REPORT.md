# GCOS G12-3 间接角色成员关系补充设计报告

- 文件：`GCOS_MVP05_S2_G12_3_INDIRECT_MEMBERSHIP_SUPPLEMENT_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-INDIRECT-MEMBERSHIP-SUPPLEMENT-001`
- 任务类型：READ-ONLY DESIGN SUPPLEMENT
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- G12 原始文件 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 原始文件大小：27,357 bytes
- 原始文件行数：555（LF 计数）
- 最终状态：**DESIGN COMPLETE**

> 本报告仅补充设计，不修改 G12 正式 SQL，不连接 PostgreSQL，不执行任何 SQL，不修改角色、ACL、Migration 或冻结账本。

---

## 一、补充背景

上一份设计 `GCOS_MVP05_S2_G12_3_SUPERUSER_SEMANTICS_DESIGN_REPORT.md` 将：

- `gcos_app`、`gcos_test_app` 归为 runtime roles；
- `gcos_test_admin` 归为 migration admin；
- 三者统一通过 `pg_auth_members` 检查显式 Owner 成员关系；
- runtime roles 额外通过 `pg_has_role(...,'MEMBER'/'USAGE')` 检查有效成员权限；
- admin 因 SUPERUSER 语义跳过 `pg_has_role`。

本补充要确认：原先的单层 `pg_auth_members` 查询只能发现直接成员关系，可能遗漏通过中间角色形成的显式授权路径。

结论：**确实存在缺口，尤其对迁移管理员。** 因为 runtime roles 还有 `pg_has_role` 有效成员检查兜底，而 admin 跳过了 `pg_has_role`，若只保留单层 `pg_auth_members`， admin 通过中间角色获得的显式 Owner 成员路径不会被发现。

---

## 二、PostgreSQL 16 `pg_auth_members` 语义

PostgreSQL 16 文档定义：`pg_auth_members` 展示角色之间的成员关系。每一行表示：

```text
member 是 roleid 的成员
```

即有向边：

```text
member  ->  roleid
```

关键列：

| 列 | 含义 |
|---|---|
| `roleid` | 拥有成员的角色 ID（被授予的角色 / group role） |
| `member` | 成为该角色成员的角色 ID |
| `grantor` | 授予该成员关系的角色 |
| `admin_option` | member 是否可把 roleid 的成员关系授予他人 |
| `inherit_option` | member 是否自动继承 roleid 的权限 |
| `set_option` | member 是否可 `SET ROLE` 到 roleid |

文档明确：允许任意非循环关系集合；PostgreSQL 会阻止循环成员关系。

### 2.1 直接成员关系

若存在行：

```text
member = U 且 roleid = Owner
```

则 U 是 Owner 的直接成员。这是深度为 1 的显式路径：

```text
U -> Owner
```

### 2.2 间接成员关系

若存在行链：

```text
member = U,      roleid = R1
member = R1,     roleid = R2
member = R2,     roleid = Owner
```

则 U 是 Owner 的间接成员。这是深度为 3 的显式路径：

```text
U -> R1 -> R2 -> Owner
```

单层 `pg_auth_members` 查询只能看到第一行，无法看到 U 最终到达 Owner。

---

## 三、七项必答问题

### 1. 直接成员关系和间接成员关系如何从 `pg_auth_members` 识别？

- 直接：起点角色的 OID 等于某行 `member`，且该行 `roleid` 是五个 Owner 之一。
- 间接：从起点角色 OID 出发，沿 `member -> roleid` 方向递归遍历 `pg_auth_members`，若任一可达 `roleid` 是五个 Owner 之一，则存在间接显式路径。
- 递归结果中应记录 `depth` 与 `path`：`depth=1` 为直接，大于 1 为间接。

### 2. 递归检查如何避免循环？

PostgreSQL 16 原则上禁止循环成员关系，但设计仍需 fail-closed：

- 使用 `WITH RECURSIVE`；
- 每行维护 `path oid[]`，初始为起点角色 OID；
- 每步把新到达的 `roleid` 追加到 `path`；
- 用 `cycle = (m.roleid = ANY(path))` 标记循环；
- 递归只在 `NOT cycle` 时继续；
- 若发现 `cycle=true`，直接 `RAISE EXCEPTION` 报异常，而不是静默忽略；
- 可额外设置最大深度（例如 64），超过则报异常，防止异常数据导致无限递归。

### 3. `inherit_option`、`set_option` 是否影响需要审计的显式授权路径？

不影响“是否需要审计”。

- `inherit_option=true`：成员自动继承被授予角色权限；
- `set_option=true`：成员可 `SET ROLE` 到被授予角色；
- 两者为 false 时，成员关系依然存在，只是权限使用方式受限。

GCOS 的边界要求是“不得成为五个 Owner 的成员”，而不是“不得立即使用 Owner 权限”。因此：

- 必须审计所有显式路径，无论 `inherit_option` / `set_option` 取值；
- 审计输出应记录这两个选项作为证据；
- 若未来审计目标改为“有效可用权限”，才需要分别用 `USAGE` / `SET` 语义判断。

### 4. 如何确保超级用户隐式权限不会被误报？

递归查询只读取 `pg_auth_members` 中的显式行，不调用 `pg_has_role`。因此：

- SUPERUSER 因权限检查产生的隐式 true 不会进入结果；
- `gcos_test_admin` 仍跳过 `pg_has_role` 检查；
- 但 `gcos_test_admin` 必须参与递归显式路径检查，发现任何显式 Owner 路径立即 FAIL；
- 同时单独断言 `gcos_test_admin.rolsuper=true`，把 SUPERUSER 身份明示为迁移管理员属性，而不是成员关系证据。

### 5. 如何保证 `gcos_app`、`gcos_test_app` 的间接 Owner 权限仍被拦截？

对 runtime roles 同时保留两层检查：

1. 递归 `pg_auth_members` 显式路径检查：拦截任何直接/间接 GRANT 路径；
2. `pg_has_role(...,'MEMBER'/'USAGE')` 有效权限检查：拦截非 SUPERUSER 角色的实际成员/可用权限状态；
3. 属性检查：`gcos_app`、`gcos_test_app` 必须为 `rolsuper=false`、`rolbypassrls=false`。

由于它们不是 SUPERUSER，`pg_has_role` 不会被隐式权限污染；若其通过中间角色间接获得 Owner 成员，`pg_has_role(MEMBER)` 必然为 true，递归显式路径也会命中。

### 6. 如何测试管理员通过中间角色获得 Owner 成员关系的情况？

静态测试场景：

```text
gcos_test_admin -> bridge_role -> gcos_s1_owner
```

即显式存在：

```text
member=gcos_test_admin, roleid=bridge_role
member=bridge_role,     roleid=gcos_s1_owner
```

补充后的预期：

- 递归显式路径检查命中 `gcos_test_admin -> bridge_role -> gcos_s1_owner`；
- G12-3 立即 FAIL，错误应指向显式路径，而不是 SUPERUSER 隐式权限；
- `pg_has_role` 仍不对 admin 执行，因此不会因 SUPERUSER 本身产生误报；
- 即使两条边的 `inherit_option=false`、`set_option=false`，仍应 FAIL，因为显式成员路径存在。

### 7. 最小方案是否保持所有原有安全要求？

是。

补充方案不删除任何原有检查：

- Owner 属性与 BYPASSRLS 矩阵保持；
- runtime roles 的 `pg_has_role(MEMBER/USAGE)` 保持；
- 迁移管理员 SUPERUSER 显式断言保持；
- G12-4/G12-5 不变；
- 只是把单层 `pg_auth_members` 升级为递归显式路径检查。

它关闭了“admin 通过中间角色显式获得 Owner 成员关系”的缺口，不降低任何安全要求。

---

## 四、最小补充方案

### 4.1 建议的递归检查逻辑（草案，不落盘、不执行）

在 G12-3 中集中定义：

```text
v_owner_roles   = 五个 Owner
v_runtime_roles = gcos_app, gcos_test_app
v_admin_roles   = gcos_test_admin
```

对所有 runtime/admin 身份执行递归显式路径检查：

```sql
FOR r IN
  SELECT unnest(v_runtime_roles || v_admin_roles) AS role_name
LOOP
  WITH RECURSIVE explicit_path(member_oid, granted_oid, depth, path, cycle) AS (
    SELECT m.member, m.roleid, 1,
           ARRAY[m.member, m.roleid]::oid[],
           false
      FROM pg_auth_members m
     WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = r.role_name)

    UNION ALL

    SELECT ep.member_oid, m.roleid, ep.depth + 1,
           ep.path || m.roleid,
           m.roleid = ANY(ep.path)
      FROM pg_auth_members m
      JOIN explicit_path ep ON m.member = ep.granted_oid
     WHERE NOT ep.cycle
       AND ep.depth < 64
  )
  SELECT 1
    FROM explicit_path ep
    JOIN pg_roles g ON g.oid = ep.granted_oid
   WHERE g.rolname = ANY(v_owner_roles)
   LIMIT 1
  INTO v_hit;

  IF v_hit IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: % has explicit membership path to a high-privilege Owner', r.role_name
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (SELECT 1 FROM explicit_path WHERE cycle) THEN
    RAISE EXCEPTION 'FAIL: cyclic explicit membership path detected for %', r.role_name
      USING ERRCODE = '55000';
  END IF;
END LOOP;
```

说明：

- `depth=1` 即直接成员关系；
- `depth>1` 即间接成员关系；
- `cycle` 仅作防御，正常情况下 PostgreSQL 不应允许循环；
- `ep.depth < 64` 为额外 fail-closed 上限，可按批准值调整；
- 上述片段仅为设计草案，本任务未执行、未写入 G12。

### 4.2 与上一版最小设计的差异

| 项目 | 上一版最小设计 | 本补充后 |
|---|---|---|
| 显式成员检查 | 单层 `pg_auth_members`，只看直接 GRANT | 递归检查直接与间接显式路径 |
| admin 间接路径 | 可能遗漏 | 明确拦截 |
| runtime 间接路径 | `pg_has_role` 可拦截 | 递归 + `pg_has_role` 双拦截 |
| 循环成员关系 | 未显式处理 | 检测并 FAIL |
| `inherit_option`/`set_option` | 未作为证据记录 | 可随路径记录，不影响判定 |

---

## 五、修订前后测试矩阵

“修订前”指上一版最小设计（单层 `pg_auth_members`）；“补充后”指加入递归显式路径检查。

| 编号 | 场景 | 修订前预期 | 补充后预期 | 说明 |
|---|---|---|---|---|
| T01 | 当前基线：无显式路径，admin 为 SUPERUSER | PASS | PASS | 无隐式误报 |
| T02 | `gcos_app` 直接 GRANT 到某 Owner | FAIL | FAIL | 直接路径命中 |
| T03 | `gcos_test_app` 经 `bridge_role` 间接到 Owner | FAIL | FAIL | runtime `pg_has_role` 与递归均命中 |
| T04 | `gcos_test_admin` 直接 GRANT 到某 Owner | FAIL | FAIL | 直接路径命中 |
| T05 | `gcos_test_admin -> bridge_role -> Owner` | **PASS（缺口）** | **FAIL** | 补充方案关闭缺口 |
| T06 | `gcos_test_admin` 为 SUPERUSER，无任何显式行 | PASS | PASS | SUPERUSER 隐式权限不误报 |
| T07 | `gcos_test_admin` 非 SUPERUSER 且无显式路径 | FAIL | FAIL | admin SUPERUSER 期望 fail-closed |
| T08 | `gcos_app` 被提升为 SUPERUSER | FAIL | FAIL | runtime 属性检查 |
| T09 | 间接路径上 `inherit_option=false,set_option=false` | runtime FAIL / admin 可能 PASS | FAIL | 显式路径存在即失败 |
| T10 | Owner 失去 BYPASSRLS 或获得 LOGIN | FAIL | FAIL | Owner 属性矩阵保持 |
| T11 | `gcos_platform_definer_rls` 失去 BYPASSRLS | FAIL | FAIL | BYPASSRLS 边界保持 |
| T12 | 假设出现循环成员关系 | 未定义或依赖 `pg_has_role` | FAIL | cycle 检测 fail-closed |
| T13 | 中间角色本身是另一个 Owner | FAIL | FAIL | 递归到达 Owner 即命中 |
| T14 | 无显式路径、runtime `pg_has_role=false` | PASS | PASS | 正常通过 |
| T15 | runtime 通过间接路径但 `pg_has_role` 受 NOINHERIT 限制 | `MEMBER` 仍 FAIL | FAIL | `MEMBER` 不依赖 INHERIT |
| T16 | 未来新 admin 已更新到 `v_admin_roles`，无显式路径 | PASS | PASS | 单点配置可维护 |

以上均为静态预期，本任务未创建角色、未执行 GRANT/REVOKE、未执行任何 SQL。

---

## 六、安全影响分析

补充方案只增强显式授权路径审计，不改变实际数据库状态，也不改变冻结安全目标：

- 不扩大任何角色权限；
- 不降低 runtime 的应用权限边界；
- 不把 SUPERUSER 隐式权限当作成员关系；
- 不把 `inherit_option=false` / `set_option=false` 视为安全豁免；
- 不修改 Owner 属性与 BYPASSRLS 边界；
- 不修改 G12-1/G12-2/G12-4/G12-5。

补充后的 G12-3 能同时回答三个问题：

1. 是否曾显式授予 Owner 成员关系（直接/间接）？看递归 `pg_auth_members`；
2. 是否因 SUPERUSER 隐式权限产生假阳性？不看 `pg_has_role` 对 admin 的结果；
3. 应用运行时角色是否实际具备 Owner 成员权限？看 runtime 的 `pg_has_role(MEMBER/USAGE)`。

---

## 七、未执行事项与停止声明

本任务明确未执行：

- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未修改 G12 正式 SQL；
- 未修改 Migration 或冻结账本；
- 未修改角色、ACL、SUPERUSER 或 BYPASSRLS；
- 未执行 G12、G12-4、G12-5；
- 未执行 T1–T12；
- 未切换 CartModule；
- 未修改应用源码；
- 未执行任何数据库或备份操作。

G12 原始文件 SHA 仍为：

`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`

最终状态：**DESIGN COMPLETE**

完成后立即停止，等待创始人批准。
