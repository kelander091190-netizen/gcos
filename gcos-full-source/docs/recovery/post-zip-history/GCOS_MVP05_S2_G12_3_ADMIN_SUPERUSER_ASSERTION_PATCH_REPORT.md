# GCOS G12-3 最小 SUPERUSER 断言补丁与静态验收报告

- 任务编号：`GCOS-MVP05-S2-G12-3-ADMIN-SUPERUSER-ASSERTION-PATCH-001`
- 任务类型：AUTHORIZED FILE PATCH + STATIC ACCEPTANCE
- 授权状态：APPROVED
- 授权人：GCOS 创始人
- 日期：2026-11-29
- 授权依据：`GCOS_MVP05_S2_G12_3_ORIGINAL_STRUCTURE_ADMIN_SUPERUSER_DESIGN_REPORT.md` 方案 A
- 唯一修改文件：`infrastructure/db/postgres_security_acceptance.sql`
- 修改前 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 修改后 SHA-256：`3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582`
- 最终状态：**PASS — PATCH AND STATIC ACCEPTANCE PASSED**

> 本任务仅完成文件级补丁与静态验收。未连接 PostgreSQL，未执行任何 SQL，未重跑 G12/G12-4/G12-5/T1–T12。本授权不包含数据库执行权限。

---

## 一、修改前检查

| 检查项 | 结果 | 证据 |
|---|---|---|
| 正式文件存在 | PASS | `ls -l` 显示文件存在，27,357 字节 |
| 修改前 SHA-256 记录 | PASS | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` |
| G12-3 DECLARE 为 `r RECORD; v_role pg_roles%ROWTYPE;` | PASS | 原文第 292–294 行 |
| Owner 属性矩阵位于第 296–314 行 | PASS | 原文第 296–314 行，第 314 行为 `END LOOP;` |
| 直接 `pg_auth_members` 检查紧随其后 | PASS | 原文第 316 行 `IF EXISTS (`，第 318 行 `FROM pg_auth_members m` |
| 不存在 `v_admin_roles` / `v_runtime_roles` / 递归 CTE / `v_audit` / `cardinality(` | PASS | 全文 Grep 无匹配 |
| 编码与换行 | PASS | UTF-8 无 BOM，CRLF=0，LF=555，NUL=0 |
| 补丁前临时原件已保存 | PASS | `/tmp/gcos_g12_prepatch_20261129.sql`，SHA 与修改前一致 |

结构门禁全部通过，未触发停止条件。

---

## 二、唯一允许的文件修改

### 2.1 插入位置

- 在 G12-3 Owner 属性矩阵 `END LOOP;` 之后（原第 314 行）；
- 在原有直接 `pg_auth_members` 成员关系检查 `IF EXISTS (` 之前（原第 316 行）；
- 补丁后该断言位于第 **316–326 行**，原直接成员关系检查顺延至第 **328 行**。

### 2.2 插入的完整 SQL

```sql
  -- Minimal migration-admin SUPERUSER assertion for original G12-3 structure.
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

### 2.3 代码差异

唯一差异证据：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_ADMIN_SUPERUSER_ASSERTION_PATCH.diff`

差异 SHA-256：`1cc232db711538c78943669f52c437a5a11919e761b6a7a45c10240b80b6f7c5`

差异摘要（仅一个 hunk，+12 行，无删除）：

```diff
@@ -313,6 +313,18 @@
     END IF;
   END LOOP;
 
+  -- Minimal migration-admin SUPERUSER assertion for original G12-3 structure.
+  IF NOT EXISTS (
+    SELECT 1
+      FROM pg_roles pr
+     WHERE pr.rolname::text = 'gcos_test_admin'
+       AND pr.rolsuper IS TRUE
+  ) THEN
+    RAISE EXCEPTION
+      'FAIL: migration admin gcos_test_admin must exist and be SUPERUSER (rolsuper=true)'
+      USING ERRCODE = '55000';
+  END IF;
+
   IF EXISTS (
     SELECT 1
       FROM pg_auth_members m
```

---

## 三、修改后 SHA-256

| 阶段 | SHA-256 | 字节数 | 行数 |
|---|---|---:|---:|
| 修改前 | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` | 27,357 | 555 |
| 修改后 | `3c40be574510df2f32ec9a28bb3e0cb777f9745ff065eb05641f9aa74a277582` | 27,730 | 567 |

字节增加 373，行数增加 12，与唯一插入块一致。

---

## 四、静态验收逐项结果

| # | 验收要求 | 结果 | 说明 |
|---:|---|---|---|
| 1 | 重新计算 SHA 并记录前后值 | PASS | 见第三节 |
| 2 | 只增加批准的断言代码 | PASS | `diff -u` 仅一个 hunk，+12 行，0 删除，内容与授权代码一致（按文件风格缩进） |
| 3 | 断言位置正确 | PASS | 第 316–326 行；Owner 属性矩阵 `END LOOP;` 之后、直接 `pg_auth_members` 检查之前 |
| 4 | 角色缺失 / `rolsuper=false` / 非 TRUE 均触发异常 | PASS（静态语义） | `IF NOT EXISTS (... WHERE rolname::text = 'gcos_test_admin' AND rolsuper IS TRUE) THEN RAISE EXCEPTION`；无匹配行即 FAIL |
| 5 | SQLSTATE 为 `55000` | PASS | `USING ERRCODE = '55000'` |
| 6 | 原有成员关系检查逐字不变 | PASS | 差异中无第 316–343 行原有内容的删除或修改；补丁后顺延至第 328–355 行，内容逐字一致 |
| 7 | 编码、换行、其余结构无意外变化 | PASS | UTF-8 无 BOM，CRLF=0，LF=567，NUL=0；差异只有批准插入块 |
| 8 | 静态检查不连接数据库 | PASS | 全程未连接 PostgreSQL，未执行 SQL |

---

## 五、G12-1 / G12-2 / G12-4 / G12-5 未变化证据

- 唯一差异 hunk 位于 G12-3 第 313–318 行附近；
- 差异中无 G12-1、G12-2、G12-4、G12-5 的任何增/删/改；
- 最终 NOTICE 与 `COMMIT;` 未变化；
- 全文编码、换行格式未变化。

因此 G12-1、G12-2、G12-4、G12-5 字节未变。

---

## 六、未解决问题（必须明确记录）

本补丁**不修复**原有 `pg_has_role` 对 SUPERUSER 的隐式权限误报。因此：

1. **不得**将 G12-3 标记为已通过；
2. **不得**将 G12 整体标记为 PASS；
3. **不得**将 runtime 身份的 `NOSUPERUSER` / `NOBYPASSRLS` 覆盖情况标记为已解决；
4. 后续成员关系断言修复必须另行设计并取得授权；
5. G12 重跑必须另行取得数据库执行授权。

历史 G12-3 在 G12-3 成员关系断言处的 FAIL 状态未被本补丁改写。

---

## 七、明确禁止事项执行情况

本轮已遵守：

- 未修改原有 `pg_auth_members` 成员关系检查；
- 未修改 `pg_has_role(..., 'MEMBER')` 或 `pg_has_role(..., 'USAGE')` 检查；
- 未引入递归 CTE、`v_admin_roles`、`v_runtime_roles` 或其他新变量；
- 未连接 PostgreSQL，未执行任何 SQL；
- 未重跑 G12；
- 未执行 G12-4、G12-5 或 T1–T12；
- 未修改 Migration、数据库角色、权限、应用源码或配置；
- 未执行 Migration Up/Down；
- 未覆盖或删除既有审计报告、日志及证据。

本授权不得解释为数据库执行授权。

---

## 八、证据路径

- 修改后正式文件：`infrastructure/db/postgres_security_acceptance.sql`
- 差异证据：`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_ADMIN_SUPERUSER_ASSERTION_PATCH.diff`
- 本报告：`docs/recovery/post-zip-history/GCOS_MVP05_S2_G12_3_ADMIN_SUPERUSER_ASSERTION_PATCH_REPORT.md`
- 补丁前临时原件：`/tmp/gcos_g12_prepatch_20261129.sql`（仅用于差异审查）

---

最终状态：**PASS — PATCH AND STATIC ACCEPTANCE PASSED**

任务结束后提交报告及证据路径，等待创始人决定下一步。未连接数据库、未执行 SQL、未重跑 G12。
