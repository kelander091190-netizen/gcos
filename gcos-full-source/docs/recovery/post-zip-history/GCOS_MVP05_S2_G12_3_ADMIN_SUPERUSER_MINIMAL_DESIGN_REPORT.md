# GCOS G12-3 最小 SUPERUSER 断言设计收尾报告

- 文件：`GCOS_MVP05_S2_G12_3_ADMIN_SUPERUSER_MINIMAL_DESIGN_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-ADMIN-SUPERUSER-MINIMAL-DESIGN-001`
- 类型：READ-ONLY DESIGN FINALIZATION
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`（只读核对，不修改）
- 当前正式文件 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 最终状态：**DESIGN COMPLETE**

> 本报告基于四份已完成设计报告，仅做 G12-3 最小 SUPERUSER 断言的设计级收尾。未修改正式 G12，未修改任何 Migration/账本/冻结文件，未连接 PostgreSQL，未执行任何 SQL，未修改角色、ACL、权限或密码。以下 SQL 为可供正式补丁使用的最小片段，未落盘、未执行。

---

## 一、输入依据与设计边界

已复核并承接以下报告：

1. `GCOS_MVP05_S2_G12_3_SUPERUSER_SEMANTICS_DESIGN_REPORT.md`
2. `GCOS_MVP05_S2_G12_3_INDIRECT_MEMBERSHIP_SUPPLEMENT_REPORT.md`
3. `GCOS_MVP05_S2_G12_3_RECURSIVE_SQL_FINAL_REFINEMENT_REPORT.md`
4. `GCOS_MVP05_S2_G12_3_ACCEPTANCE_CONSISTENCY_REVIEW_REPORT.md`

本轮范围仅限：

- 复核最小 SUPERUSER 断言的 PostgreSQL 16 / PL/pgSQL 语法与语义；
- 复核 `v_admin_roles` 声明、类型、数组长度及空数组边界；
- 核对角色不存在、非 SUPERUSER 时 FAIL；
- 核对断言位置与异常 SQLSTATE 兼容性；
- 输出最终最小 SQL 片段；
- 更新设计测试矩阵中 T07 的前后行为；
- 声明 runtime 属性仍未覆盖。

明确不重新设计递归算法，不改变 JSONB Fail-Closed、深度限制、循环检测、异常处理、五 Owner 集合、三类身份递归检查、admin 不执行 `pg_has_role`、runtime MEMBER/USAGE 检查、Owner 属性矩阵及 G12-1/2/4/5。

---

## 二、正式文件 SHA 未改变的证据

本轮只读复核命令：

```bash
sha256sum "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql"
```

输出：

```text
335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f *E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql
```

结论：正式文件 SHA-256 与任务给定值一致，**未改变**。本轮未对该文件执行写操作。

---

## 三、`v_admin_roles` 声明、类型与数组边界复核

### 3.1 现有声明

来自 `GCOS_MVP05_S2_G12_3_RECURSIVE_SQL_FINAL_REFINEMENT_REPORT.md` 第六节草案：

```sql
v_admin_roles TEXT[] := ARRAY['gcos_test_admin'];
```

核对结果：

| 项目      | 结果                                        |
| ------- | ----------------------------------------- |
| 变量存在    | 是                                         |
| 类型      | `TEXT[]`                                  |
| 初始化     | `ARRAY['gcos_test_admin']`                |
| 当前元素数   | 1                                         |
| 是否 NULL | 否                                         |
| 是否空数组   | 否                                         |
| 所在作用域   | 与 Owner 属性断言、递归审计相同的 G12-3 DO 块 `DECLARE` |

### 3.2 原最小草案的数组长度问题

`GCOS_MVP05_S2_G12_3_ACCEPTANCE_CONSISTENCY_REVIEW_REPORT.md` 第五节草案使用：

```sql
) <> array_length(v_admin_roles, 1) THEN
```

语法在 PostgreSQL 16 中有效。当前数组为非空一维数组时，`array_length(v_admin_roles, 1)` 返回 `1`。

但存在边界缺陷：

- 若 `v_admin_roles` 后续被改为 `ARRAY[]::TEXT[]`，`array_length(v_admin_roles, 1)` 返回 **NULL**，而不是 0；
- `count(*) <> NULL` 结果为 NULL；
- PL/pgSQL `IF NULL THEN` 按 false 处理；
- 断言会被跳过，形成 **Fail-Open**。

因此原草案在当前配置下语义正确，但不满足 Fail-Closed 设计目标。

### 3.3 最终修正

使用 `cardinality()` 替代 `array_length()`，并显式拦截 NULL / 空数组：

- `cardinality(anyarray)` 在 PostgreSQL 16 可用；
- 非空数组返回元素数；
- 空数组返回 `0`；
- NULL 数组返回 NULL；
- 对 NULL / 空数组必须显式 FAIL。

---

## 四、最小 SQL 最终版本

> 以下为可供正式补丁直接使用的最小片段。若正式补丁沿用现有 `DECLARE` 中的 `v_admin_roles TEXT[] := ARRAY['gcos_test_admin'];`，无需重复声明。

```sql
-- Minimal migration-admin SUPERUSER assertion.
-- Placement: after the unchanged Owner attribute matrix and before the
-- recursive explicit membership path audit.
IF cardinality(v_admin_roles) IS NULL OR cardinality(v_admin_roles) = 0 THEN
  RAISE EXCEPTION
    'FAIL: migration admin role set is NULL or empty'
    USING ERRCODE = '55000';
END IF;

IF (
  SELECT count(*)
    FROM pg_roles pr
   WHERE pr.rolname::text = ANY(v_admin_roles)
     AND pr.rolsuper IS TRUE
) <> cardinality(v_admin_roles) THEN
  RAISE EXCEPTION
    'FAIL: migration admin must be SUPERUSER (rolsuper=true); checked set: %',
    v_admin_roles::text
    USING ERRCODE = '55000';
END IF;
```

与原草案相比的两处必要修订：

| 原草案                               | 最终版本                                      | 原因                                                 |
| --------------------------------- | ----------------------------------------- | -------------------------------------------------- |
| `array_length(v_admin_roles, 1)`  | `cardinality(v_admin_roles)` + NULL/空数组守卫 | 空数组时 `array_length(...,1)` 为 NULL，可能 Fail-Open     |
| `pr.rolname = ANY(v_admin_roles)` | `pr.rolname::text = ANY(v_admin_roles)`   | `pg_roles.rolname` 为 `name` 类型，显式转 `text` 避免隐式转换歧义 |

---

## 五、语法与语义审查结果

| 审查项                                            | 结果       | 说明                                                    |
| ---------------------------------------------- | -------- | ----------------------------------------------------- |
| PL/pgSQL `IF ... THEN RAISE ... USING ERRCODE` | PASS     | 与 G12-3 现有写法一致                                        |
| `v_admin_roles TEXT[]`                         | PASS     | 已在同一 DO 块声明并初始化                                       |
| `cardinality(v_admin_roles)`                   | PASS     | PostgreSQL 16 支持；空数组返回 0                              |
| `cardinality(...) IS NULL OR ... = 0`          | PASS     | 显式 Fail-Closed 守卫                                     |
| `pr.rolname::text = ANY(v_admin_roles)`        | PASS     | `name -> text` 显式转换，语义明确                              |
| `pr.rolsuper IS TRUE`                          | PASS     | `pg_roles.rolsuper` 为 boolean；`IS TRUE` 排除 false/NULL |
| `count(*)` 与 `cardinality()` 比较                | PASS     | bigint 与 int 可比较；当前值 0/1                              |
| 角色不存在                                          | FAIL（预期） | 无匹配行，`count(*)=0`，`0 <> 1` 成立                         |
| 角色存在但 `rolsuper=false`                         | FAIL（预期） | 不计入 SUPERUSER 计数                                      |
| 数组含 NULL 元素                                    | FAIL（预期） | `::text = ANY` 对 NULL 元素不成立，计数不足                      |
| 数组含重复角色名                                       | FAIL（预期） | `pg_roles` 行不重复，计数小于 cardinality                      |
| 数组为空                                           | FAIL（预期） | 守卫直接 FAIL                                             |
| 数组为 NULL                                       | FAIL（预期） | 守卫直接 FAIL                                             |
| 使用 `pg_has_role`                               | 未使用      | 不引入 SUPERUSER 隐式权限误判                                  |
| 改变递归算法                                         | 否        | 断言独立于递归 CTE                                           |

结论：最终版本在 PostgreSQL 16 / PL/pgSQL 语法与语义上可作为正式补丁候选，仍属只读设计，不代表执行授权。

---

## 六、断言位置核对

当前最终递归草案结构：

| 段落 | 内容                        |                              行号（草案报告） |
| -- | ------------------------- | ------------------------------------: |
| A  | Owner 属性矩阵，原样保留           | `FINAL_REFINEMENT_REPORT.md` 第 274 行起 |
| B  | Owner 集合解析为 5 个           |                              第 295 行起 |
| C  | 三类身份递归显式路径审计              |                   第 306 行起，循环第 309 行起 |
| D  | runtime-only MEMBER/USAGE |                                  C 之后 |

最终最小断言位置：

- **在 A（Owner 属性矩阵 `END LOOP;`）之后**；
- **在 B（Owner 集合检查）之前**；
- **必然在 C（递归显式路径审计）之前**。

该位置满足任务要求，且：

- 不修改 Owner 属性矩阵；
- 不与递归 CTE 交叉；
- 不在 per-identity 的 `EXCEPTION WHEN OTHERS` 内层块中；
- 与原文 G12-3 中 Owner 属性失败直接 `RAISE` 的风格一致。

---

## 七、SQLSTATE / 异常处理兼容性

| 项目                                  | 结论                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| 新断言 SQLSTATE                        | `55000`                                                                       |
| 与 G12-3 现有失败 SQLSTATE 一致            | 是                                                                             |
| 错误前缀                                | `FAIL: ...`                                                                   |
| 是否位于递归内层 `EXCEPTION WHEN OTHERS` 块  | 否，位于外层 DO 块                                                                   |
| 是否会被包装改写                            | 否；直接传播                                                                        |
| 若未来移入内层块                            | `WHEN OTHERS` 会捕获，但因 `SQLSTATE='55000'` 且 `SQLERRM LIKE 'FAIL:%'` 会原样重抛，行为仍兼容 |
| `QUERY_CANCELED` / `ASSERT_FAILURE` | 设计不变；仍不被 `WHEN OTHERS` 捕获，由外层执行器非零退出                                          |
| 事务影响                                | 任一 FAIL 均使 G12 单一事务中止，`COMMIT` 不产生有效 PASS                                     |

结论：最小断言与现有 G12-3 异常处理策略兼容，不改写、不削弱、不扩大异常捕获范围。

---

## 八、T07 修正前后行为

### 8.1 T07 定义

本轮沿用上一轮统一定义：

> T07：`gcos_test_admin` 非 SUPERUSER 且无显式 Owner 路径。

### 8.2 行为对照

| 阶段            | 行为       | 依据                                                                      | 矩阵标注                          |
| ------------- | -------- | ----------------------------------------------------------------------- | ----------------------------- |
| 加入断言前（当前最终草案） | **PASS** | 无显式路径 → 递归 `owner_hit=false`；admin 不执行 `pg_has_role`；无 SUPERUSER 断言     | **CONSISTENCY GAP**（不得写 FAIL） |
| 加入本报告最小断言后    | **FAIL** | `rolsuper IS TRUE` 计数为 0，`0 <> cardinality=1` → `RAISE EXCEPTION 55000` | **FAIL**                      |

重要说明：

- 不允许在断言加入前声称 T07 已 FAIL；
- 也不允许把 T07 改成 PASS，因为 migration admin SUPERUSER 是已确认的强制验收条件；
- 正确表述是：T07 预期 FAIL，当前草案缺断言，故标记 CONSISTENCY GAP；正式补丁加入后可转为 FAIL。

---

## 九、runtime 属性未覆盖声明

明确声明：

- 原始 G12-3 **没有** `gcos_app` / `gcos_test_app` 的 `rolsuper=false` 断言；
- 原始 G12-3 **没有** `gcos_app` / `gcos_test_app` 的 `rolbypassrls=false` 断言；
- 当前最终草案**也没有**这些断言；
- 本轮最小设计**不新增** runtime 属性断言；
- 因此 runtime `NOSUPERUSER` / `NOBYPASSRLS` 状态为 **NOT COVERED**；
- 历史矩阵中把“`gcos_app` 被提升为 SUPERUSER”或“runtime 获得 BYPASSRLS”标为 FAIL 并声称由 runtime 属性检查捕获的说法不成立；
- 本轮不授权补齐，必须另行批准。

---

## 十、更新后的设计测试矩阵

> 全部为静态设计预期；未执行任何测试。

| 编号      | 场景                                                           | 加入断言前                      | 加入最终最小断言后    | 说明                       |
| ------- | ------------------------------------------------------------ | -------------------------- | ------------ | ------------------------ |
| T01     | 基线：admin 为 SUPERUSER、无显式路径                                   | PASS                       | PASS         | 无隐式误报                    |
| T02     | runtime 直接成为 Owner 成员                                        | FAIL                       | FAIL         | 递归命中                     |
| T03     | runtime 经中间角色成为 Owner 成员                                     | FAIL                       | FAIL         | 递归 + `pg_has_role`       |
| T04     | admin 直接成为 Owner 成员                                          | FAIL                       | FAIL         | 递归命中                     |
| T05     | admin 经中间角色成为 Owner 成员                                       | FAIL                       | FAIL         | 递归命中                     |
| T06     | admin 为 SUPERUSER、无显式路径                                      | PASS                       | PASS         | 最小断言计数为 1                |
| **T07** | **admin 非 SUPERUSER 且无显式路径**                                 | **PASS / CONSISTENCY GAP** | **FAIL**     | 本轮核心修订                   |
| T08     | `gcos_test_admin` 角色不存在                                      | PASS / CONSISTENCY GAP     | FAIL         | `count(*)=0`             |
| T09     | `v_admin_roles` 为 `ARRAY[]::TEXT[]`                          | 可能 PASS（Fail-Open）         | FAIL         | `cardinality=0` 守卫       |
| T10     | `v_admin_roles` 为 NULL                                       | 可能 PASS（Fail-Open）         | FAIL         | `cardinality IS NULL` 守卫 |
| T11     | `v_admin_roles` 含重复角色名                                       | 可能 PASS                    | FAIL         | 计数小于 cardinality         |
| T12     | runtime `NOSUPERUSER` / `NOBYPASSRLS` 检查                     | NOT COVERED                | NOT COVERED  | 本轮不新增                    |
| T13     | `traversal_complete` NULL / 缺失 / 非 boolean                   | FAIL                       | FAIL         | JSONB `IS DISTINCT FROM` |
| T14     | `owner_hit` / `cycle_detected` / `depth_limit_truncated` 非预期 | FAIL                       | FAIL         | JSONB boolean 精确比较       |
| T15     | 循环检测                                                         | FAIL                       | FAIL         | 深度/循环逻辑不变                |
| T16     | 深度 64 且仍有下一层边                                                | FAIL                       | FAIL         | 深度逻辑不变                   |
| T17     | `QUERY_CANCELED` / `ASSERT_FAILURE`                          | FAIL（外层非零退出）               | FAIL（外层非零退出） | 异常策略不变                   |
| T18     | runtime `MEMBER` / `USAGE` 命中                                | FAIL                       | FAIL         | runtime 检查保留             |
| T19     | Owner 属性矩阵被改动                                                | FAIL                       | FAIL         | 原文 296–314 行保留           |
| T20     | G12-1/2/4/5 被删除或重复                                           | FAIL                       | FAIL         | 静态结构不变                   |

---

## 十一、未修改、未执行事项

本轮明确未执行：

- 未修改 `infrastructure/db/postgres_security_acceptance.sql`；
- 未修改任何 Migration、账本或冻结文件；
- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未修改角色、ACL、权限或密码；
- 未执行 G12、G12-4、G12-5；
- 未执行 T1–T12；
- 未修改应用源码；
- 未重新设计递归算法；
- 未扩大本任务范围；
- 未把当前草案的 CONSISTENCY GAP 改写为已实现。

本报告不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**DESIGN COMPLETE**

完成后立即停止，等待创始人另行批准正式 G12 文件修订。不得自行修改正式 G12 文件。
