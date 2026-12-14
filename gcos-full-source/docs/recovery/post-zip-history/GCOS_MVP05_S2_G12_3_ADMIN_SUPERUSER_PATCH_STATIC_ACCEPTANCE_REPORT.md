# GCOS G12-3 最小 SUPERUSER 断言正式修订与静态验收报告

- 文件：`GCOS_MVP05_S2_G12_3_ADMIN_SUPERUSER_PATCH_STATIC_ACCEPTANCE_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-G12-3-ADMIN-SUPERUSER-PATCH-STATIC-ACCEPTANCE-001`
- 授权状态：APPROVED
- 授权范围：仅限正式文件级修改及静态验收
- 目标文件：`infrastructure/db/postgres_security_acceptance.sql`
- 修订前 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 修订后 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 最终状态：**FAIL — PATCH BLOCKED OR STATIC ACCEPTANCE FAILED**

---

## 一、执行结论

修订前 SHA 核对通过，但**补丁前置结构条件不满足**，触发任务书“失败停止条件”，因此：

- **未修改** `infrastructure/db/postgres_security_acceptance.sql`；
- **未插入**最小 SUPERUSER 断言；
- 修订前后 SHA-256 完全一致；
- 未连接 PostgreSQL，未执行任何 SQL，未重跑 G12；
- 原始证据已保留，未自行修复或扩大修改范围。

阻断原因见第四节。

---

## 二、修订前 SHA-256 核对

执行只读命令：

```bash
sha256sum "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql"
```

输出：

```text
335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f *E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql
```

文件统计：

```text
555 27357 E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/postgres_security_acceptance.sql
```

即 555 行、27,357 字节。

结论：**修订前 SHA 与授权给定值完全一致，第一项停止条件未触发。**

---

## 三、目标代码结构只读核对

只读读取正式文件第 288–345 行，G12-3 实际结构如下：

### 3.1 DECLARE 段（第 292–294 行）

```sql
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;
BEGIN
```

实际只有 `r` 与 `v_role` 两个变量。

**不存在**以下声明：

```sql
v_admin_roles TEXT[] := ARRAY['gcos_test_admin'];
```

### 3.2 Owner 属性矩阵（第 296–314 行）

存在且为原文五个 Owner 的属性断言，未改动。

### 3.3 成员关系段（第 316–343 行）

实际为：

- 第 316–327 行：单层 `pg_auth_members` 直接成员关系检查；
- 第 329–343 行：三类身份 `pg_has_role(...,'MEMBER')` 循环。

**不存在**任务书/设计报告所称的“递归显式成员关系审计”。

### 3.4 结论

正式文件仍为原始 G12-3 结构，尚未包含此前 READ-ONLY 设计报告中的：

- `v_admin_roles` / `v_runtime_roles` / `v_check_roles` 等变量；
- `WITH RECURSIVE walk` 递归审计；
- JSONB `v_audit` 门禁；
- runtime-only MEMBER/USAGE 替换逻辑。

---

## 四、停止条件判定

| # | 任务书停止条件 | 实际结果 | 是否触发 |
|---:|---|---|---|
| 1 | 修订前 SHA 不匹配 | SHA 完全匹配 | 否 |
| 2 | `v_admin_roles` 实际声明与设计报告不一致 | 正式文件 G12-3 中**不存在**该声明；设计报告要求保留该声明且不重复声明 | **是** |
| 3 | 目标代码结构与设计报告描述不一致 | 正式文件无递归显式成员关系审计；仅原始单层成员检查 + 三类身份 `pg_has_role` | **是** |
| 4 | 最小补丁无法在既定位置安全插入 | 要求位置为“Owner 属性矩阵之后、递归显式成员关系审计之前”；递归审计锚点不存在，且 `v_admin_roles` 未声明，插入后必然编译失败 | **是** |
| 5 | 静态检查发现递归算法或其他 G12 段落需要修改 | 若要在正式文件中形成可编译断言，至少需补入 `v_admin_roles` 声明并调整 G12-3 结构；超出本任务“只加最小断言、不修改递归算法”的授权 | **是** |
| 6 | 发现需要数据库执行才能确认的语义问题 | 尚未进入语义验证；前置结构已阻断 | 否（未进入） |

触发停止条件 #2、#3、#4、#5。按任务书要求立即停止，不自行修复、不新增声明、不扩大修改范围。

---

## 五、修改文件及精确修改位置

| 项目 | 结果 |
|---|---|
| 实际修改文件 | 无 |
| 计划插入位置 | G12-3 Owner 属性矩阵之后、递归显式成员关系审计之前 |
| 计划位置是否存在 | **不存在**（正式文件无递归显式成员关系审计） |
| 实际写入内容 | 无 |
| 最小差异 | 无差异，正式文件字节未变 |

---

## 六、新增 SQL 完整内容

本轮**未新增任何 SQL 到正式文件**。

为留档，设计报告中已审定但未落盘的断言如下（**未执行、未插入**）：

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

未落盘原因：正式文件缺少该断言依赖的 `v_admin_roles` 声明与目标插入锚点，强行插入会造成未声明变量的结构性错误，并超出授权。

---

## 七、静态检查项目及逐项结果

| 检查项 | 结果 | 说明 |
|---|---|---|
| 修订前 SHA 与授权值一致 | PASS | 见第二节 |
| `v_admin_roles` 声明存在且与设计一致 | BLOCKED | 正式文件中不存在 |
| Owner 属性矩阵存在且未变 | PASS | 第 296–314 行，字节未变 |
| 递归显式成员关系审计存在 | BLOCKED | 正式文件中不存在 |
| 断言可安全插入既定位置 | BLOCKED | 锚点缺失且变量未声明 |
| SQL / PL/pgSQL 结构与语法静态审查 | NOT EXECUTED | 停止条件触发，未进入完整静态审查 |
| 变量作用域和类型一致性 | NOT EXECUTED | `v_admin_roles` 不存在，无法审查 |
| NULL / 空数组 Fail-Closed | NOT EXECUTED | 断言未插入 |
| 角色缺失 Fail-Closed | NOT EXECUTED | 断言未插入 |
| 非 SUPERUSER Fail-Closed | NOT EXECUTED | 断言未插入 |
| 重复角色名 / NULL 元素 Fail-Closed | NOT EXECUTED | 断言未插入 |
| G12-1 / G12-2 / G12-4 / G12-5 未变化 | PASS | 正式文件整体 SHA 未变，故所有段落字节未变 |
| 递归 CTE / JSONB 门禁 / 深度 / 循环 / 异常处理未发生非授权变化 | PASS | 正式文件整体 SHA 未变，未发生任何变化 |
| T07 修订前后行为一致 | NOT ACHIEVED | 断言未落盘，T07 仍为 CONSISTENCY GAP（当前草案 PASS） |
| runtime 属性未覆盖声明 | PASS | 未新增 runtime NOSUPERUSER/NOBYPASSRLS 断言 |

---

## 八、T07 修订前后行为

| 阶段 | 行为 | 说明 |
|---|---|---|
| 修订前 | CONSISTENCY GAP（当前草案实际 PASS） | 无 admin SUPERUSER 断言 |
| 本次尝试修订后 | **未改变**，仍为 CONSISTENCY GAP | 补丁未落盘 |
| 设计目标（尚未实现） | FAIL | 需先解决前置结构阻断并获另行授权 |

本轮不得把 T07 写成已 FAIL。

---

## 九、runtime 属性未覆盖声明

明确声明：

- 本轮未新增 `gcos_app` / `gcos_test_app` 的 `rolsuper=false` 断言；
- 本轮未新增 `gcos_app` / `gcos_test_app` 的 `rolbypassrls=false` 断言；
- runtime `NOSUPERUSER` / `NOBYPASSRLS` 仍为 **NOT COVERED**；
- 不得声称 runtime 属性检查已覆盖。

---

## 十、G12-1 / G12-2 / G12-4 / G12-5 未变化的证据

- 修订前 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 修订后 SHA-256：`335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f`
- 文件字节数：27,357
- 文件行数：555

正式文件整体字节未改变，因此 G12-1、G12-2、G12-4、G12-5、最终 NOTICE、`BEGIN;` / `COMMIT;` 均字节未变。

---

## 十一、未连接数据库、未执行 SQL 声明

本轮明确未执行：

- 未连接 PostgreSQL；
- 未执行任何 SQL；
- 未执行 G12 或 G12-1 至 G12-5；
- 未执行 T1–T12；
- 未执行任何 Migration；
- 未修改数据库、角色、ACL、权限或密码；
- 未修改应用源码；
- 未修改 Migration 文件或冻结账本；
- 未新增 runtime NOSUPERUSER / NOBYPASSRLS 断言；
- 未修改递归算法；
- 未执行 CartModule 切换；
- 未扩大授权范围。

本轮文件级修订授权不得解释为数据库执行授权。

---

## 十二、阻断总结与后续建议

阻断原因：

1. 正式 G12-3 中不存在 `v_admin_roles TEXT[] := ARRAY['gcos_test_admin'];` 声明，与设计报告的“保留原有声明”前提不一致；
2. 正式 G12-3 中不存在递归显式成员关系审计，无法按“Owner 属性矩阵之后、递归显式成员关系审计之前”安全插入；
3. 强行插入会引入未声明变量，并需要同时修改 G12-3 结构，超出本任务授权。

后续如需继续，必须由创始人另行授权一个明确的结构补丁任务，至少说明：

- 是否授权把 `FINAL_REFINEMENT_REPORT.md` 的完整 G12-3 递归设计落盘；
- 是否随后再落盘本最小 SUPERUSER 断言；
- 或另行定义适用于当前原始 G12-3 结构的独立 admin SUPERUSER 断言方案。

在获得该授权前，不得自行修改正式 G12 文件。

最终状态：**FAIL — PATCH BLOCKED OR STATIC ACCEPTANCE FAILED**

完成后立即停止，等待创始人审查。
