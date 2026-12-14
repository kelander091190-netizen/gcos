# GCOS-MVP05-S2-POSTGRES-SECURITY-PATCH-FINALIZATION-001 — 26E 最终报告

- 任务序号：26E
- 任务类型：FILE CREATION / DESIGN REVISION / STATIC VERIFICATION ONLY
- 创始人正式决策：方案 A（第 27 函数 + 源表列级 SELECT）
- 依据：26-A、26A1、26A2、26A3、26B、26C、26D、26E
- 最终状态：**PASS — SECURITY PATCH AUTHORING COMPLETE**

> 本 PASS 仅表示 26E 允许范围内的全部新增文件已完成，且文件级静态检查通过。它**不表示** PostgreSQL Runtime PASS，不表示数据库执行授权，不表示补丁已在数据库中执行，也不表示迁移账本已在数据库中执行。

---

## 1. 已创建文件

| # | 文件 | 状态 |
|---:|---|---|
| 1 | `infrastructure/db/0015_security_definer_owner_hardening.sql` | CREATED / STATIC CHECK PASS |
| 2 | `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | CREATED / STATIC CHECK PASS |
| 3 | `infrastructure/db/postgres_security_acceptance.sql` | CREATED / STATIC CHECK PASS |
| 4 | `docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md` | CREATED / STATIC CHECK PASS |
| 5 | `docs/recovery/post-zip-history/26E_SECURITY_PATCH_FINALIZATION_REPORT.md` | CREATED |
| 6 | `GCOS_BACKUP_SYSTEM/26E_SECURITY_PATCH_SHA256.csv` | CREATED |

未覆盖任何原始 26B、26C、26D 报告或既有修订文件；未修改冻结 Migration 0001–0014。

---

## 2. 创始人最终决策落实

### 2.1 第 27 个 SECURITY DEFINER 函数

- `public.gcos_sync_public_website_index()` 纳入目标矩阵；
- Owner `gcos_public_index_definer`，与 `gcos_sync_public_store_index()` 共用；
- PUBLIC / gcos_app / gcos_test_app EXECUTE 全 false；
- `search_path=public`；
- Owner `NOLOGIN / NOSUPERUSER / NOBYPASSRLS`；
- 目标函数总数 27。

### 2.2 列级 SELECT

`0015 Up` 仅授予：

```sql
GRANT SELECT (id, slug, tenant_id, deleted_at) ON public.website
  TO gcos_public_index_definer;
GRANT SELECT (website_id, current_release_id, status) ON public.website_publish
  TO gcos_public_index_definer;
```

未授予整表 SELECT；未扩大 gcos_app 权限；RLS ENABLE + FORCE 与租户策略保持不变；Owner 无 BYPASSRLS。

### 2.3 索引表权限

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_store_index TO gcos_public_index_definer;
GRANT SELECT, INSERT, DELETE ON public.public_website_index TO gcos_public_index_definer;
```

`public_website_index` 未授予 UPDATE。

---

## 3. 前置逐字核验与权限证明

### 3.1 函数体读取列

`0011_website_builder.sql` 第 270–297 行确认：

- `gcos_sync_public_website_index()` 读取 `website.slug/id/tenant_id/deleted_at`；
- 读取 `website_publish.current_release_id/status/website_id`；
- 写入 `public_website_index(slug,website_id,tenant_id,current_release_id,is_public,updated_at)`；
- 通过 `DELETE ... WHERE website_id` 读取 `public_website_index.website_id`；
- 触发器读取的 `NEW/OLD` 字段不属于表列权限范围。

批准列级 SELECT 清单与函数体实际读取列完全一致，无遗漏、无多余授权。

### 3.2 0006 索引函数

`gcos_sync_public_store_index()` 读取 `public_store_index.store_id/slug` 用于 DELETE WHERE，使用 `INSERT ... ON CONFLICT DO UPDATE`，因此需要 SELECT/INSERT/UPDATE/DELETE。0006 的 backfill 不属于函数体，未计入常态授权。

### 3.3 0012 与 gcos_app 边界

0012 仅保留 `gcos_app SELECT ON public_website_index`，撤销写权限。0015 未扩大 gcos_app 对源表或索引表的任何权限。

### 3.4 RLS

`website` 与 `website_publish` 保持 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，策略 `tenant_id = gcos_tenant_id()` 不变。`gcos_public_index_definer` NOBYPASSRLS，因此 SECURITY DEFINER 仍受 FORCE RLS 约束，无需 BYPASSRLS。

---

## 4. 27 函数与五个 Owner 矩阵

完整矩阵见：

```text
docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md
```

摘要：

- 27 个函数逐一设置 Owner、search_path、ACL；
- `gcos_app EXECUTE=true` 21 个，`false` 6 个（#1、#2、#17、#18、#21、#22）；
- `gcos_test_app EXECUTE` 27 个全 false；
- PUBLIC EXECUTE 27 个全 false；
- 五个 Owner 全部 NOLOGIN / NOSUPERUSER；
- 仅 `gcos_platform_definer_rls` BYPASSRLS；
- 无临时 Owner 成员关系；
- 两项嵌套 GRANT 保留：
  - `gcos_platform_require(TEXT,TEXT)` → `gcos_platform_definer_rls`
  - `gcos_platform_role_permissions(platform_role_name)` → `gcos_platform_definer`

---

## 5. 0015 Up 关键实现

- 前置角色/函数/表/RLS 断言：任一缺失或属性错误即 SQLSTATE 55000；
- 创建四个缺失 Owner；`gcos_s1_owner` 必须由 0013 已存在；
- 逐 Owner REVOKE ALL 后按最终矩阵 GRANT；
- 27 次 `ALTER FUNCTION ... OWNER TO ...`；
- 27 次 `ALTER FUNCTION ... SET search_path`；
- 27 次 `REVOKE ALL ... FROM PUBLIC, gcos_app, gcos_test_app`；
- 21 次 `GRANT EXECUTE ... TO gcos_app`；
- 2 次列级 SELECT 授权；
- 最终 Fail-Closed 断言覆盖：27 函数集合、Owner、SUPERUSER Owner、ACL、有效 EXECUTE 计数、proconfig、成员关系、表权限、列权限、RLS、schema 权限、嵌套 GRANT。

---

## 6. 0015 Down

`0015_security_definer_owner_hardening.down.sql` 为 Fail-Closed no-op：

```sql
RAISE EXCEPTION 'SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN'
  USING ERRCODE = '42501';
```

不含任何 ALTER/GRANT/REVOKE/DROP；不恢复 SUPERUSER Owner，不重开 PUBLIC EXECUTE，不自动撤销安全保护。人工恢复必须另行创始人授权。

---

## 7. G12 验收 SQL

`postgres_security_acceptance.sql` 包含五组 DO 断言：

1. 27 个函数集合、签名、Owner、支撑函数排除；
2. PUBLIC/gcos_app/gcos_test_app 显式与有效 EXECUTE、proconfig、嵌套 GRANT；
3. 五个 Owner 属性与成员关系正反检查；
4. Owner 正向/负向表权限、列级 SELECT 精确匹配、整表 SELECT 拒绝、schema 权限；
5. ENABLE/FORCE RLS、策略、公开索引表无 RLS、两个索引触发器 Owner/ACL/search_path 边界。

任意断言失败均抛出 `FAIL: ...`（SQLSTATE 55000）。末尾 `RAISE NOTICE` 仅在全部断言通过后输出。

---

## 8. 版本账本静态一致性检查

26C 账本文件保留，未修改、未执行。

| 检查 | 结果 |
|---|---|
| 注册表行数 | 32 |
| Migration ID/方向与文件路径匹配 | 32/32 |
| 注册表 SHA 与当前文件一致 | 32/32 |
| 0014a Up/Down 注册 | 已存在且 SHA 一致 |
| 0015 Up/Down 注册 | **尚未注册** |

未解决问题：0015 已在本轮创建，但 26C 账本注册表未包含 0015。按本任务“只进行静态一致性检查”的边界，未擅自修改账本 SQL。未来执行前必须在创始人授权下更新注册表，加入 0015 Up/Down 的 SHA-256。

---

## 9. 冻结文件 SHA 对照

| 基线 | 结果 |
|---|---|
| `M26_MIGRATION_SHA256.csv` 所列 0001–0014 Up/Down，共 30 个 | 30/30 SAME，0 MISMATCH |
| 原始 26B / 26C / 26D 报告与修订文件 | 未修改、未覆盖 |

---

## 10. 静态检查结果

| 检查 | 0015 Up | 0015 Down | G12 |
|---|---:|---:|---:|
| `BEGIN;` / `COMMIT;` | 1 / 1 | 1 / 1 | 1 / 1 |
| `ALTER FUNCTION ... OWNER TO` | 27 | 0 | 0 |
| `ALTER FUNCTION ... SET search_path` | 27 | 0 | 0 |
| `REVOKE ALL ON FUNCTION ... FROM PUBLIC,gcos_app,gcos_test_app` | 27 | 0 | 0 |
| `GRANT EXECUTE ... TO gcos_app` | 21 | 0 | 0 |
| `GRANT ... TO PUBLIC` | 0 | 0 | 0 |
| `GRANT ... TO gcos_test_app` | 0 | 0 | 0 |
| `OWNER TO gcos_test_admin` | 0 | 0 | 0 |
| 列级 SELECT GRANT | 2 | 0 | 0 |
| `FAIL:` 断言 | 0 | 0 | 28 |
| `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN` / 42501 | 否 | 是 | 否 |

结论：文件级静态结构与矩阵一致性检查 PASS。该结论不代表运行态 PASS。

---

## 11. 文件 SHA-256、大小、路径

| 文件 | 大小 | SHA-256 |
|---|---:|---|
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | 37,048 | `3355498e90ef04d408a9a1b0c6b109c59e6d730a97dcff3319f86dc246b75d46` |
| `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 972 | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` |
| `infrastructure/db/postgres_security_acceptance.sql` | 24,669 | `683c6da00383dc4c843f5a8005533c321efb84ec609ba87ef436f53fd4d9fbd6` |
| `docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md` | 9,135 | `f723700df24fe667b7342a769afa937ff96db7f73bcccd682f6b6e4e08ed1fec` |
| `docs/recovery/post-zip-history/26E_SECURITY_PATCH_FINALIZATION_REPORT.md` | 见 CSV | 见 CSV |
| `GCOS_BACKUP_SYSTEM/26E_SECURITY_PATCH_SHA256.csv` | 见目录 | 自引用 SHA 不适用 |

---

## 12. 未解决问题与后续授权边界

1. 0015 Up/Down 尚未在数据库执行；
2. G12 尚未执行；
3. 账本注册表需另行授权加入 0015 Up/Down SHA；
4. `gcos_app` 密码安全轮换与 `APP_DB_PASSWORD` 注入尚未完成；
5. T1–T12、Cart/Quote 回归、Repository 数据库验证未执行；
6. CartModule 仍为 InMemory；
7. 永久备份未执行：旧备份删除授权仍未解决；
8. 支付、Provider、Fee、Ledger、生产/云端数据库未被触碰。

---

## 13. 明确声明

- 未连接任何 PostgreSQL 实例；
- 未执行 SQL、Migration、T1–T12 或回归测试；
- 未创建数据库角色、表、函数、策略、授权或数据；
- 未修改数据库密码、权限或配置；
- 未修改源码、`CartModule`、`database.module.ts`；
- 未修改 PRD、ADR、冻结决策；
- 未清理容器、数据卷、测试数据或旧备份；
- 未执行账本 SQL。

---

## 14. 最终状态

**PASS — SECURITY PATCH AUTHORING COMPLETE**

该 PASS 仅限文件创建与静态验证。数据库执行仍需创始人另行授权；文件级 PASS 不得描述为 PostgreSQL Runtime PASS。
