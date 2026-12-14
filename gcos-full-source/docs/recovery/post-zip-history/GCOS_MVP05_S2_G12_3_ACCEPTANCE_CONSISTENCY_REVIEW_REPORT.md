# GCOS G12-3 最终验收条件一致性审查报告

- 文件：`GCOS_MVP05_S2_G12_3_ACCEPTANCE_CONSISTENCY_REVIEW_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-ACCEPTANCE-CONSISTENCY-REVIEW-001`
- 类型：READ-ONLY DESIGN CONSISTENCY REVIEW
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 当前 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 本轮 SHA 只读复核结果：**MATCH**
- 最终状态：**REVIEW COMPLETE — CONSISTENCY GAP IDENTIFIED**

> 本报告仅做安全要求与测试矩阵的一致性审查。不重新设计递归算法；不修改正式 G12 SQL；不连接 PostgreSQL；不执行 SQL；不修改角色、ACL、权限、Migration 或账本。所有 SQL 均为设计草案。

---

## 一、结论摘要

| 问题 | 结论 |
|---|---|
| 最终 SQL 草案是否实际检查 `gcos_test_admin.rolsuper=true` | **没有**。当前草案只在注释中说 admin SUPERUSER 检查“保持不变”，但没有可执行断言 |
| migration admin 是否必须保持 SUPERUSER | **是，属于强制验收条件（设计层）**；但正式 G12 与当前最终草案均未实现 |
| 若不补断言，T07 的实际行为 | `gcos_test_admin` 非 SUPERUSER 且无显式路径时，当前草案会 **PASS**，不是 FAIL |
| T07 修正后的预期 | 补充最小 SUPERUSER 断言后应为 **FAIL**；在补充前必须标记为 **NOT IMPLEMENTED / CONSISTENCY GAP**，不得声称 FAIL |
| runtime `NOSUPERUSER` / `NOBYPASSRLS` 是否被覆盖 | **未覆盖**。原始 G12-3 没有，当前草案也没有；不得声称 runtime 属性检查已实现 |
| 是否改变递归算法 / JSONB Fail-Closed / 深度 / 循环 / 异常处理 | **不改变** |
| 是否修改正式文件 | **不修改** |

---

## 二、证据来源与只读核对

本轮只读检索并对照以下材料：

1. `infrastructure/db/postgres_security_acceptance.sql`
   - 当前 SHA-256 与任务给定值一致；
   - G12-3 位于第 291–345 行；
   - 第 296–314 行为 Owner 属性矩阵；
   - 第 316–327 行为直接 `pg_auth_members` 检查；
   - 第 329–343 行为三类身份 `pg_has_role(MEMBER)` 检查；
   - 无 runtime `NOSUPERUSER/NOBYPASSRLS` 断言；
   - 无 `gcos_test_admin.rolsuper=true` 断言。

2. `GCOS_MVP05_S2_G12_3_SUPERUSER_SEMANTICS_DESIGN_REPORT.md`
   - 第 5 节要求“迁移管理员的 SUPERUSER 身份被显式声明和检查”；
   - 第 8 节 T06：管理员为非 SUPERUSER 时预期 FAIL；
   - 第 10 节：保留未来替换管理员时的 fail-closed 行为。

3. `GCOS_MVP05_S2_G12_3_INDIRECT_MEMBERSHIP_SUPPLEMENT_REPORT.md`
   - 第 4 节：“同时单独断言 `gcos_test_admin.rolsuper=true`”；
   - 第 5 节：“迁移管理员 SUPERUSER 显式断言保持”；
   - 第 5 节测试矩阵 T07：`gcos_test_admin` 非 SUPERUSER 且无显式路径 → FAIL。

4. `GCOS_MVP05_S2_G12_3_RECURSIVE_SQL_FINAL_REFINEMENT_REPORT.md`
   - 最终 SQL 草案未包含 admin SUPERUSER 断言；
   - 保留矩阵第 509 行明确写“独立 admin SUPERUSER 断言：不存在，未新增、未重复”；
   - 第 23 项静态测试矩阵未包含“admin 非 SUPERUSER”场景。

5. 26A/26A2/26B 角色与执行方案
   - `gcos_test_admin` 被定义为 LOGIN / SUPERUSER 迁移管理员；
   - 用于 0001–0014/0015 `ALTER FUNCTION OWNER`；
   - 明确“不设临时 Owner 成员关系窗口”，因为 SUPERUSER 不需要成员关系。

---

## 三、migration admin SUPERUSER 是否属于强制验收条件

### 3.1 结论

**是。migration admin `gcos_test_admin` 必须保持 `rolsuper=true`，属于强制验收条件。**

理由：

1. 执行方案层：26A/26A2/26B 均以 `gcos_test_admin` 作为 SUPERUSER 迁移管理员执行 DDL 与 Owner 改派；其 SUPERUSER 身份是“不需要临时 Owner 成员关系”的前提。
2. 设计层：SUPERUSER 语义分析报告明确要求“迁移管理员的 SUPERUSER 身份被显式声明和检查”。
3. 补充设计层：间接成员关系补充报告明确要求“同时单独断言 `gcos_test_admin.rolsuper=true`”，并把“迁移管理员 SUPERUSER 显式断言保持”列为保持项。
4. 测试层：补充设计矩阵 T07 明确要求 admin 非 SUPERUSER 时 FAIL。

### 3.2 证据等级区分

- **强制设计要求**：是，来自此前已批准的 G12-3 设计链与角色方案。
- **正式 G12 现有断言**：否，正式文件第 291–345 行没有该断言。
- **当前最终 SQL 草案**：否，上一轮草案未加入该断言。
- **本轮是否授权补入**：否，本轮仅允许给出最小草案，不允许修改正式文件。

因此当前状态应记为：

> **REQUIRED BUT NOT IMPLEMENTED IN FORMAL G12 / FINAL DRAFT**

---

## 四、最终 SQL 草案的实际断言核查

逐项核对 `GCOS_MVP05_S2_G12_3_RECURSIVE_SQL_FINAL_REFINEMENT_REPORT.md` 第六节草案：

| 断言 | 是否实际实现 |
|---|---|
| 五个 Owner 属性矩阵 | 是，原文 296–314 行原样保留 |
| Owner 集合解析为 5 个 | 是 |
| 三类身份递归显式路径 | 是 |
| JSONB 四字段 NULL-safe Fail-Closed | 是 |
| 深度 64 / 截断 Fail-Closed | 是 |
| 循环检测 Fail-Closed | 是 |
| admin 不执行 `pg_has_role` | 是 |
| runtime 保留 MEMBER / USAGE | 是 |
| `gcos_test_admin.rolsuper=true` | **否** |
| runtime `rolsuper=false` / `rolbypassrls=false` | **否** |

关键不一致：

- 草案注释写“admin 因 SUPERUSER 语义跳过 `pg_has_role`”，这是成员关系门禁的正确设计；
- 但“跳过 `pg_has_role`”**不等于**“验证了 admin 是 SUPERUSER”；
- 若 admin 被改成非 SUPERUSER 且没有显式 Owner 路径，当前草案的递归检查会 PASS，runtime-only 循环也不包含 admin，因此不会出现任何 FAIL。

这构成 T07 的实际行为与设计预期不一致。

---

## 五、最小 SUPERUSER 断言 SQL 草案

> 不修改正式文件。以下为建议加入当前最终草案的最小增量，位置在 G12-3 原 Owner 属性断言（第 296–314 行）之后、递归显式路径循环之前。它不触碰递归算法、JSONB 门禁、深度、循环或异常处理。

```sql
-- Minimal migration-admin SUPERUSER assertion.
-- Place after the unchanged Owner attribute loop and before the recursive audit.
IF (
  SELECT count(*)
    FROM pg_roles pr
   WHERE pr.rolname = ANY(v_admin_roles)
     AND pr.rolsuper IS TRUE
) <> array_length(v_admin_roles, 1) THEN
  RAISE EXCEPTION
    'FAIL: migration admin must be SUPERUSER (rolsuper=true); checked set: %',
    v_admin_roles::text
    USING ERRCODE = '55000';
END IF;
```

语义：

- `v_admin_roles` 当前为 `ARRAY['gcos_test_admin']`；
- 角色缺失 → `count(*)=0` → FAIL；
- `rolsuper=false` → 不计入 → FAIL；
- `rolsuper IS NULL`（理论上 `pg_roles.rolsuper` 非 NULL）→ 不计入 → FAIL；
- 所有 admin 均为 SUPERUSER → 通过；
- 未来替换 admin 时只需维护 `v_admin_roles`，该断言自动跟随；
- 不使用 `pg_has_role`，不会重新引入 SUPERUSER 隐式成员误判。

本草案只是设计增量，未落盘、未执行、未授权。

---

## 六、T07 一致性修正

### 6.1 T07 编号歧义说明

历史材料中存在两个不同 T07：

| 来源 | T07 场景 | 原预期 |
|---|---|---|
| `GCOS_MVP05_S2_G12_3_INDIRECT_MEMBERSHIP_SUPPLEMENT_REPORT.md` | `gcos_test_admin` 非 SUPERUSER 且无显式路径 | FAIL |
| `GCOS_MVP05_S2_G12_3_SUPERUSER_SEMANTICS_DESIGN_REPORT.md` | `gcos_app` 被提升为 SUPERUSER | FAIL（声称 runtime 属性检查捕获） |

上一轮 `FINAL_REFINEMENT_REPORT.md` 又重新编号为 23 项矩阵，未保留 T07 编号，且两个场景的实际覆盖都不完整。

### 6.2 本轮统一口径

本轮按当前任务关注点，将 **T07 统一定义为**：

> `gcos_test_admin` 非 SUPERUSER 且无显式 Owner 路径。

并将 `gcos_app` 被提升为 SUPERUSER 的情形单列为 **T08-R**，明确标注未覆盖。

### 6.3 T07 修正后的预期

| 状态 | 行为 |
|---|---|
| 当前最终 SQL 草案实际行为 | **PASS**（无显式路径；admin 不执行 `pg_has_role`；无 SUPERUSER 断言） |
| 补充第五节最小断言后预期 | **FAIL** |
| 当前矩阵允许的表述 | **NOT IMPLEMENTED / CONSISTENCY GAP**，不得写 FAIL |
| 本轮推荐的最终预期 | **FAIL**（前提：创始人另行授权加入最小断言） |

因此：

- 不允许在缺少断言的情况下继续写“T07 → FAIL”；
- 也不允许为了让矩阵与当前草案一致而把 T07 改成 PASS，因为这会降低已确定的强制验收条件；
- 正确做法是保留 T07 的 FAIL 预期，同时明确标注该断言当前缺失、需补充后才能成立。

---

## 七、runtime 属性检查的实际覆盖状态

### 7.1 事实

| 检查项 | 原始 G12-3 | 当前最终草案 |
|---|---|---|
| `gcos_app.rolsuper=false` | 无 | 无 |
| `gcos_test_app.rolsuper=false` | 无 | 无 |
| `gcos_app.rolbypassrls=false` | 无 | 无 |
| `gcos_test_app.rolbypassrls=false` | 无 | 无 |
| `gcos_app` Owner MEMBER/USAGE | 有 MEMBER（三类身份循环） | 有 MEMBER + USAGE（runtime-only） |
| `gcos_test_app` Owner MEMBER/USAGE | 有 MEMBER（三类身份循环） | 有 MEMBER + USAGE（runtime-only） |

### 7.2 结论

**runtime roles 的 `NOSUPERUSER` / `NOBYPASSRLS` 目前不在原始 G12-3 中，也不在当前最终草案中。**

因此：

- 不得声称“runtime 属性检查已覆盖”；
- 不得把“`gcos_app` 被提升为 SUPERUSER”写为实现中的 FAIL；
- 该场景在本轮最终矩阵中标记为 **NOT COVERED**；
- 若创始人后续要求补齐，必须另行授权新增 runtime 属性断言；本轮不新增。

---

## 八、保持不变的设计范围

本轮明确不改变以下内容：

- 五个 Owner 集合不变；
- 三类身份全部执行递归显式成员关系检查；
- admin 不执行 `pg_has_role`；
- runtime 保留 MEMBER / USAGE 检查；
- 原有 Owner 属性矩阵保留；
- G12-1、G12-2、G12-4、G12-5 不变；
- 递归算法不变；
- JSONB Fail-Closed 判断不变；
- 深度上限 64 与截断判定不变；
- 循环检测不变；
- `WHEN OTHERS` / `QUERY_CANCELED` / `ASSERT_FAILURE` 异常处理不变；
- 不扩大本轮修改范围。

第五节的最小断言是**附加**的迁移管理员属性检查，不属于递归算法改动。

---

## 九、最终测试矩阵

> 本表统一列出当前草案实际行为与补充最小断言后的预期。所有条目均为静态设计预期，未执行。

| 编号 | 场景 | 当前最终草案实际行为 | 补充最小 SUPERUSER 断言后预期 | 说明 |
|---|---|---|---|---|
| T01 | 当前基线：无显式路径，admin 为 SUPERUSER | PASS | PASS | 无隐式误报 |
| T02 | `gcos_app` 直接成为 Owner 成员 | FAIL | FAIL | 递归 `owner_hit=true` |
| T03 | `gcos_test_app` 经中间角色成为 Owner 成员 | FAIL | FAIL | 递归命中 + runtime `pg_has_role` |
| T04 | `gcos_test_admin` 直接成为 Owner 成员 | FAIL | FAIL | 递归命中 |
| T05 | `gcos_test_admin -> bridge_role -> Owner` | FAIL | FAIL | 递归命中 |
| T06 | admin 为 SUPERUSER、无显式路径 | PASS | PASS | admin 不执行 `pg_has_role` |
| **T07** | **`gcos_test_admin` 非 SUPERUSER 且无显式路径** | **PASS（不一致）** | **FAIL** | 当前缺断言；补充前不得声称 FAIL |
| T08-R | `gcos_app` 被提升为 SUPERUSER | NOT COVERED | NOT COVERED（本轮不授权补 runtime 属性） | 不得声称 FAIL |
| T08-B | `gcos_test_app` 获得 `BYPASSRLS` | NOT COVERED | NOT COVERED（本轮不授权补 runtime 属性） | 不得声称 FAIL |
| T09 | `traversal_complete` 为 SQL NULL | FAIL | FAIL | JSONB `IS DISTINCT FROM` |
| T10 | `traversal_complete` 字段缺失 | FAIL | FAIL | `->` 返回 SQL NULL |
| T11 | `traversal_complete` 为字符串 `"true"` | FAIL | FAIL | 非 JSONB boolean |
| T12 | `owner_hit` 为 NULL / 缺失 / 字符串 `"false"` | FAIL | FAIL | 必须严格 `'false'::jsonb` |
| T13 | `cycle_detected=true` | FAIL | FAIL | 优先级 1 |
| T14 | `depth_limit_truncated=true` | FAIL | FAIL | 优先级 2 |
| T15 | 循环与深度超限同时出现 | FAIL | FAIL | 循环优先报因；结果 FAIL |
| T16 | 深度 64 且无下一层边 | PASS | PASS | 不判截断 |
| T17 | `QUERY_CANCELED` / `57014` | FAIL（外层非零退出） | FAIL（外层非零退出） | 不被 `WHEN OTHERS` 捕获 |
| T18 | `ASSERT_FAILURE` / `P0004` | FAIL（外层非零退出） | FAIL（外层非零退出） | 不被 `WHEN OTHERS` 捕获 |
| T19 | 普通 catalog 异常 | FAIL | FAIL | 包装为 `55000` |
| T20 | runtime `pg_has_role(...,'MEMBER')` 为 true | FAIL | FAIL | runtime-only 检查 |
| T21 | runtime `pg_has_role(...,'USAGE')` 为 true | FAIL | FAIL | runtime-only 检查 |
| T22 | 显式路径边 `inherit_option=false,set_option=false` | FAIL | FAIL | 显式路径存在即 FAIL |
| T23 | Owner 属性矩阵被改动 | FAIL | FAIL | 原文 296–314 行保留 |
| T24 | G12-1 / G12-2 / G12-4 / G12-5 被删除或重复 | FAIL | FAIL | 静态结构核对 |
| T25 | admin 名称替换但 `v_admin_roles` 未更新 | FAIL / 身份缺失 | FAIL / 身份缺失 或 SUPERUSER 断言 FAIL | 单点配置维护要求 |

---

## 十、未修改、未执行事项

本任务明确未执行：

- 未修改 `infrastructure/db/postgres_security_acceptance.sql`；
- 未修改 Migration 或冻结账本；
- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未修改角色、ACL、权限或密码；
- 未执行 G12、G12-4、G12-5；
- 未执行 T1–T12；
- 未切换 CartModule；
- 未修改应用源码；
- 未把历史 G12 的 G12-3 FAIL 结果改写成 PASS；
- 未把未实现的 runtime 属性检查写成已覆盖；
- 未把当前草案中缺失的 admin SUPERUSER 断言写成已实现。

本报告不构成正式文件修改授权，也不构成数据库执行授权。

最终状态：**REVIEW COMPLETE — CONSISTENCY GAP IDENTIFIED**

发现的不一致：

1. migration admin SUPERUSER 是强制验收条件，但正式 G12 与当前最终草案均未实现；
2. T07 在当前草案下实际为 PASS，只有补充最小断言后才可声明 FAIL；
3. runtime `NOSUPERUSER/NOBYPASSRLS` 未覆盖，历史矩阵中相关 FAIL 声称不成立。

完成后立即停止，等待创始人审查。
