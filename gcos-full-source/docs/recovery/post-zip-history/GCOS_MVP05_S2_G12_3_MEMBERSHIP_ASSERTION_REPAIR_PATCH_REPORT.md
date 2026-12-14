# GCOS G12-3 成员关系断言修复正式补丁与静态验收报告

- 报告文件：`GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PATCH_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-MEMBERSHIP-ASSERTION-REPAIR-PATCH-001`
- 任务类型：AUTHORIZED FILE PATCH + STATIC ACCEPTANCE
- 授权状态：APPROVED
- 授权人：GCOS 创始人
- 日期：2026-11-29
- 唯一目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 最终状态：**PASS — PATCH AND STATIC ACCEPTANCE PASSED**

> 本报告只证明文件级补丁与静态验收通过，不证明 G12 PASS，不代表数据库已重跑，不表示角色、权限或 ACL 已在运行态改变。全程未连接 PostgreSQL、未执行 SQL、未重跑 G12、未执行 G12-4/G12-5、未执行 T1–T12、未执行 Migration。

---

## 一、修改前基线核验

| 检查项 | 结果 |
|---|---|
| 正式文件存在 | PASS |
| 修改前 SHA-256 | `3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582` |
| 与授权基线一致 | PASS |
| G12-3 方案 A admin SUPERUSER 断言存在 | PASS |
| G12-1 SHA-256 | `91a8eb6663bee8f4b82d1f4428baf2e9c56fc79ad78d961c65ff62baeb0097e8` |
| G12-2 SHA-256 | `78906d7574602cdb2b3f46127480a6944bab4f238aebf3dab49d0ed4d1931575` |
| G12-4 SHA-256 | `cfaac45ef5a69a19b857a99b74b2f29f7601dc6f4e2b545a91cb3c5c74ee3558` |
| G12-5 SHA-256 | `26891f9b689ef931e76562349481e3883d3afdc964da7e7a4481a0fbc741cc9e` |
| 文件编码 | UTF-8 无 BOM |
| 换行 | LF=567，CRLF=0，NUL=0 |
| 文件大小 | 27,730 字节 |
| 行数 | 567 行 |
| 停止条件 | 未触发 |

修改前逐字副本已保存：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PREPATCH.sql`

副本 SHA-256 与授权基线一致：

`3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582`

---

## 二、实施前静态技术审查

审查对象为 R1-C 完整 SQL 草案（来源：`GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_DESIGN_REVIEW_002.md`），未执行任何 SQL。

| 审查项 | 结论 | 依据 |
|---|---|---|
| PostgreSQL 16 递归 CTE 语法兼容性 | PASS | `WITH RECURSIVE walk(...) AS (...) UNION ALL ...` 列数一致，锚点与递归项列类型一致，`WHERE NOT w.cycle AND w.depth < v_max_depth` 终止递归。 |
| `jsonb_build_array` / `jsonb_build_object` / `jsonb_array_elements` | PASS | 均为 PG16 原生 JSONB 构造与展开函数；字段类型在展开后显式校验。 |
| `jsonb_typeof(...)='boolean'` | PASS | 拒绝字符串 `"true"`、JSON null 与 SQL NULL。 |
| `->` + `IS DISTINCT FROM 'false'::jsonb` / `'true'::jsonb` | PASS | JSONB 字段缺失、JSON null、非 boolean 均不等于期望值，进入 FAIL。 |
| `v_role pg_roles%ROWTYPE` 与 `SELECT INTO` | PASS | 声明和赋值形式兼容 PG16；`NOT FOUND` 覆盖角色缺失。 |
| `pg_auth_members` 列引用 | PASS | `roleid`、`member`、`grantor`、`admin_option`、`inherit_option`、`set_option` 符合 PG16 目录结构。 |
| 递归方向 `member → roleid` | PASS | 递归连接为 `JOIN pg_auth_members m ON m.member = w.current_oid`，下一节点为 `m.roleid`。 |
| 深度 64 与第 65 层可达性 | PASS | 从深度 63 扩展到 64 时，若新节点仍有出边则置 `depth_truncated=true`；深度 64 行不再扩展，因此第 65 层可达路径不会遗漏。深度 0 特例由锚点检查。 |
| 循环检测 | PASS | `m.roleid = ANY(w.oid_path)` 检测回到路径中已有节点；`WHERE NOT w.cycle` 阻止继续扩展循环行，正常无重复路径不误判。 |
| Owner 权威名单完整性 | PASS | 检查数组长度=5、名称存在且非 NULL/非空、字段存在且为 boolean、名称唯一、五个名称均解析到 `pg_roles`。 |
| PL/pgSQL 异常处理 | PASS | `WHEN OTHERS` 内保留 `SQLSTATE='55000'` 且 `SQLERRM LIKE 'FAIL:%'` 的原生 RAISE；其余异常包装为 55000 FAIL。`QUERY_CANCELED` / `ASSERT_FAILURE` 不属于 `WHEN OTHERS` 捕获范围，由外层非零退出识别。 |
| runtime 属性与成员断言独立性 | PASS | 属性检查为 D 段，显式成员递归为 E 段，runtime 有效权限为 F 段；三者互不混用。 |
| SUPERUSER 隐式权限误报 | PASS | 递归审计只读 `pg_auth_members`，不使用 `pg_has_role`；admin 不进入 runtime `pg_has_role` 循环。 |

### 2.1 任务书显式要求的实现说明

R1-C 草案的结构检查包含 `os.elem->>'name' IS NULL`，但未显式写出空字符串检查；本任务书第 3.1 节明确要求“名称非 NULL、非空”。实施时在同一个结构检查条件中增加：

```sql
OR os.elem->>'name' = ''
```

该项仅把任务书显式要求落到代码，未改变 R1-C 的权威名单结构、五个 Owner、属性绑定、递归逻辑、判定优先级、深度上限、异常语义或修改范围。除此之外，正式文件逐字采用 R1-C 草案。

---

## 三、实施内容

仅替换 G12-3 DO 块。实施后 G12-3 包含：

1. `v_owner_spec JSONB` 唯一权威名单，五个 Owner 名称与 `expect_bypassrls` 绑定；
2. Owner spec 完整性验证：长度、字段、类型、空名称、唯一性、角色解析；
3. 由 spec 驱动的 Owner 属性矩阵；
4. 原方案 A admin SUPERUSER 断言原样保留；
5. runtime 属性断言：`gcos_app` / `gcos_test_app` 的 `rolsuper` 与 `rolbypassrls` 必须严格为 `false`；
6. 三类身份 `gcos_app`、`gcos_test_app`、`gcos_test_admin` 的递归显式成员关系审计；
7. runtime-only `pg_has_role(...,'MEMBER')` 与 `pg_has_role(...,'USAGE')` 检查；
8. 循环、深度截断、遍历不完整、Owner 命中、JSONB 异常均 Fail-Closed。

---

## 四、修改后文件信息

| 项目 | 值 |
|---|---|
| 修改后 SHA-256 | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` |
| 修改后字节数 | 34,963 字节 |
| 修改后行数 | 770 行 |
| 编码 | UTF-8 无 BOM |
| 换行 | LF=770，CRLF=0，NUL=0 |
| 字节增量 | +7,233 字节 |
| 行增量 | +203 行 |

修改前后 SHA-256 清单：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PATCH_SHA256.csv`

---

## 五、完整 Unified Diff

完整 diff 已保存：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PATCH.diff`

- Diff SHA-256：`b31f9e2a4e893bdf220bd6fdadc41104bcb10d0c2a8da7049899cfebbbf3064e`
- Hunk 数：3
- Hunk 范围：`@@ -292,17 +292,64 @@`、`@@ -313,7 +360,7 @@`、`@@ -325,31 +372,187 @@`
- 全部 hunk 均位于 G12-3 区块内。
- 新增行：234；删除行：31。
- 未出现 G12-1 / G12-2 / G12-4 / G12-5 / 最终 NOTICE / BEGIN / COMMIT 的 diff hunk。

---

## 六、静态验收结果

最终静态验收：**24/24 PASS**。

> 首轮模式匹配中曾出现两项假阴性：一项命中 E 段说明注释中的 `pg_has_role` 字样，另一项因 `gcos_platform_definer` 是 `gcos_platform_definer_rls` 的子串。复核时改为“剥离 SQL 注释后检查”和“精确引号名称计数”，两项均 PASS；未因此修改代码。

| 编号 | 验收项 | 结果 |
|---|---|---|
| S01 | `v_owner_spec JSONB` 权威名单仅声明一次 | PASS |
| S02 | 数组长度必须为 5 | PASS |
| S03 | Owner 名称非 NULL | PASS |
| S04 | Owner 名称非空字符串 | PASS |
| S05 | `expect_bypassrls` 存在且 JSON 类型为 boolean | PASS |
| S06 | Owner 名称唯一 | PASS |
| S07 | 五个 Owner 均能解析到 `pg_roles` | PASS |
| S08 | admin SUPERUSER 断言存在且错误信息/SQLSTATE 未变 | PASS |
| S09 | runtime `rolsuper IS DISTINCT FROM false` | PASS |
| S10 | runtime `rolbypassrls IS DISTINCT FROM false` | PASS |
| S11 | runtime 名单不含 admin | PASS |
| S12 | 三类身份递归检查名单存在 | PASS |
| S13 | 最大深度 64 | PASS |
| S14 | `pg_auth_members` 为递归事实来源 | PASS |
| S15 | 递归方向 `member → roleid` | PASS |
| S16 | OID 路径与循环检测 | PASS |
| S17 | 深度截断标记与 FAIL | PASS |
| S18 | 四项 JSONB 状态均 NULL-safe 严格判断 | PASS |
| S19 | `WHEN OTHERS` Fail-Closed 包装 | PASS |
| S20 | runtime MEMBER + USAGE 检查存在 | PASS |
| S21 | admin 不进入 `pg_has_role` 循环 | PASS |
| S22 | 递归审计代码段不包含 `pg_has_role` | PASS |
| S23 | Owner 权威名单无第二份硬编码列表 | PASS |
| S24 | G12-3 内所有 SQLSTATE 均为 55000 | PASS |

### 6.1 修改范围与分节哈希对照

| 分节 | 修改前 SHA-256 | 修改后 SHA-256 | 结论 |
|---|---|---|---|
| 文件前缀 | `b3f299da32664052bbae44c23cce41c8f0b9a38850d2019bd6ba06e904c7ee8b` | 同左 | UNCHANGED |
| G12-1 | `91a8eb6663bee8f4b82d1f4428baf2e9c56fc79ad78d961c65ff62baeb0097e8` | 同左 | UNCHANGED |
| G12-2 | `78906d7574602cdb2b3f46127480a6944bab4f238aebf3dab49d0ed4d1931575` | 同左 | UNCHANGED |
| G12-3 | `0787caeb26005d7bf202096e4d0be0ba924440e1a4565c6ad88ed845a12a991a` | `8144ecfecf13a9c47a0275fe3e520f4fa3afa024b5246e9d4d3a554bc3da2069` | CHANGED — 唯一修改区 |
| G12-4 | `cfaac45ef5a69a19b857a99b74b2f29f7601dc6f4e2b545a91cb3c5c74ee3558` | 同左 | UNCHANGED |
| G12-5 | `26891f9b689ef931e76562349481e3883d3afdc964da7e7a4481a0fbc741cc9e` | 同左 | UNCHANGED |
| 最终 NOTICE 段 | `946012fb5ffc0bb91e6680f536db4eeea7f9aea8d22abf39bc4c0d02eb93f1e6` | 同左 | UNCHANGED |

结构完整性：`DO $$` 6 处、`$$;` 6 处、事务 `BEGIN;` 1 处、`COMMIT;` 1 处，与原文件一致。

---

## 七、未解决问题与边界声明

1. 本次仅为文件补丁与静态验收；**未连接 PostgreSQL，未执行 SQL**。
2. **未重跑 G12**，也未执行 G12-4 / G12-5 / T1–T12；不得据此宣称 G12 PASS。
3. 运行态实际结果仍需另行数据库执行授权；若 runtime 角色实际不是 `NOSUPERUSER` / `NOBYPASSRLS`，或存在显式 Owner 成员路径，G12 重跑将按设计 FAIL。
4. 未修改数据库角色、ACL、权限、配置、Migration、CartModule 或任何应用源码。
5. 未覆盖、删除或重命名任何历史报告、日志、证据文件。
6. 本报告的 PASS 仅适用于任务书第六节所列静态验收，不适用于运行态验收。

---

## 八、交付物清单

| 类型 | 路径 |
|---|---|
| 正式修改文件 | `infrastructure/db/postgres_security_acceptance.sql` |
| 补丁报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PATCH_REPORT.md` |
| 完整 unified diff | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PATCH.diff` |
| 修改前后 SHA 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PATCH_SHA256.csv` |
| 修改前逐字副本 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_MEMBERSHIP_ASSERTION_REPAIR_PREPATCH.sql` |

---

最终状态：**PASS — PATCH AND STATIC ACCEPTANCE PASSED**

提交报告和证据路径后立即停止，等待创始人下一步授权。本授权不包含 PostgreSQL 连接、SQL 执行或 G12 重跑。
