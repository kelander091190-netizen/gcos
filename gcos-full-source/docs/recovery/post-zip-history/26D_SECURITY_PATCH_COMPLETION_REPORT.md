# GCOS-MVP05-S2-POSTGRES-SECURITY-PATCH-COMPLETION-001 — 26D 安全补丁完成报告

- 任务序号：26D
- 任务性质：FILE CREATION / DESIGN REVISION / STATIC VERIFICATION ONLY
- 创始人正式决策：**方案 A**
- 依据：26-A、26A1、26A2、26A3、26B、26C
- 最终状态：**BLOCKED — SOURCE-TABLE ACL GAP DETECTED**

> 本报告的 BLOCKED 只表示逐字核验发现创始人已批准的权限矩阵未覆盖实际函数体所需的表读取操作，按停止条件未创建 0015 与 G12 文件。它不表示 PostgreSQL Runtime PASS，也不表示数据库执行已授权。本轮未连接数据库、未执行 SQL、未执行 Migration。

---

## 1. 创始人决策落实情况

已落实：

1. `public.gcos_sync_public_website_index()` 纳入 SECURITY DEFINER 目标矩阵；
2. 与 `gcos_sync_public_store_index()` 共用 Owner `gcos_public_index_definer`；
3. 两个触发器 ACL 终态：`PUBLIC=false`、`gcos_app=false`、`gcos_test_app=false`；
4. 两者 `search_path = public`；
5. `gcos_public_index_definer` 属性为 `NOLOGIN / NOSUPERUSER / NOBYPASSRLS`；
6. 目标函数总数由 26 修订为 27；
7. 新增独立修订文件，不覆盖原始 26B、26C 报告。

已创建的设计修订文件：

```text
docs/recovery/post-zip-history/26B_27_DEFINER_REVISION_001.md
```

---

## 2. 前置逐字只读核验

### 2.1 `gcos_sync_public_website_index()` 完整函数体

来源：`infrastructure/db/0011_website_builder.sql` 第 267–297 行。

逐项确认：

- `SECURITY DEFINER`，`SET search_path = public`；
- `TG_TABLE_NAME='website_publish'` 时读取 `NEW.website_id / OLD.website_id`；
- 否则读取 `NEW.id / OLD.id`；
- 执行 `DELETE FROM public_website_index WHERE website_id = v_website_id`；
- 执行 `INSERT INTO public_website_index (...) SELECT ... FROM website w JOIN website_publish p ON p.website_id = w.id WHERE w.id = v_website_id AND w.deleted_at IS NULL AND p.status='published' AND p.current_release_id IS NOT NULL`；
- 触发器绑定在 `website_publish` 与 `website` 的 `AFTER INSERT OR UPDATE OR DELETE`。

### 2.2 `public_website_index` 与 0012

- 0011 第 253–265 行创建 `public_website_index`，列包括 `slug, website_id, tenant_id, current_release_id, is_public, updated_at`；无 RLS；
- 0011 曾授予 `gcos_app SELECT, INSERT, UPDATE, DELETE`；
- 0012 第 23–34 行从 `gcos_app` 与 PUBLIC 撤销 `INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER`，仅保留 `gcos_app SELECT`；
- 0012 明确依赖 SECURITY DEFINER 触发器维护索引。

### 2.3 `gcos_sync_public_store_index()`

来源：`infrastructure/db/0006_orders_delivery.sql` 第 51–72 行。

逐项确认：

- `SECURITY DEFINER`，`SET search_path = public`；
- `DELETE FROM public_store_index WHERE store_id = NEW.id OR (TG_OP='UPDATE' AND slug = OLD.slug)`；
- `INSERT INTO public_store_index ... ON CONFLICT (slug) DO UPDATE SET store_id=..., tenant_id=..., is_public=..., updated_at=now()`；
- 触发器绑定在 `store` 的 `AFTER INSERT OR UPDATE`；
- 0006 第 74–80 行的 backfill 不属于函数体，由迁移管理员执行，不应计入 Owner 常态权限。

### 2.4 RLS 与策略

- `website`、`website_publish`：`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，策略为 `tenant_id = gcos_tenant_id()`；
- `public_store_index`、`public_website_index`：公开索引表，无 RLS；
- `gcos_public_index_definer` 为 `NOBYPASSRLS`，其 SECURITY DEFINER 函数仍受 FORCE RLS 约束，读取源表依赖会话中的 tenant GUC，与 0011 原设计一致。

---

## 3. 两个索引触发器的最小权限证明

依据 PostgreSQL 官方权限语义：`DELETE` 除 DELETE 权限外，还需要对 WHERE 中读取的列具备 SELECT 权限；非平凡 `UPDATE` 通常需要 SELECT 权限以读取列值。

| 表 | 函数 | 必需权限 | 证明 | 矩阵状态 |
|---|---|---|---|---|
| `public_store_index` | `gcos_sync_public_store_index()` | SELECT, INSERT, UPDATE, DELETE | DELETE WHERE 读取 `store_id/slug`；ON CONFLICT DO UPDATE 需要 UPDATE | 两个索引表范围内，已纳入修订 |
| `public_website_index` | `gcos_sync_public_website_index()` | SELECT, INSERT, DELETE | DELETE WHERE 读取 `website_id`；INSERT 写入公开列；函数体无 UPDATE | 创始人明确要求补充，已纳入修订 |
| `website` | `gcos_sync_public_website_index()` | SELECT | `INSERT ... SELECT FROM website w` 读取 `slug/id/tenant_id/deleted_at` | **未获已批准矩阵授权** |
| `website_publish` | `gcos_sync_public_website_index()` | SELECT | `JOIN website_publish p` 读取 `current_release_id/status/website_id` | **未获已批准矩阵授权** |

结论：对两个索引表的最小权限可以在本轮确定；但 `website` 与 `website_publish` 的 SELECT 是实际函数体必需、且未被创始人已批准矩阵覆盖的操作。

---

## 4. 停止条件

26D 第三节明确要求：

> 如果实际函数体涉及权限矩阵未覆盖的操作，立即停止并报告，不自行扩大授权。

本轮发现：

- `gcos_sync_public_website_index()` 必须 SELECT `website` 与 `website_publish`；
- 26B/26A1/26A2 的 `gcos_public_index_definer` 权限矩阵未包含这两张表的 SELECT；
- 创始人方案 A 只授权补充 `public.public_website_index` 与“两个索引表”的最小权限，未授权源业务表 SELECT；
- 因此不能自行写入 0015，也不能编写基于未定矩阵的 G12。

按停止条件：

- **未创建** `infrastructure/db/0015_security_definer_owner_hardening.sql`
- **未创建** `infrastructure/db/0015_security_definer_owner_hardening.down.sql`
- **未创建** `infrastructure/db/postgres_security_acceptance.sql`

---

## 5. 27 个函数矩阵与统计

修订文件 `26B_27_DEFINER_REVISION_001.md` 已列出 27 行：

- 第 1 行：`gcos_sync_public_store_index()`
- 第 2 行：`gcos_sync_public_website_index()`
- 第 3–27 行：原 26B 矩阵中的其余 25 个函数，逐一保持 Owner、ACL、search_path 与嵌套关系
- `gcos_app EXECUTE = true`：21 个
- `gcos_app EXECUTE = false`：6 个（#1、#2、#17、#18、#21、#22）
- `gcos_test_app`：27 个全 false
- `PUBLIC`：27 个全 false
- 非 SECURITY DEFINER 支撑函数 `gcos_platform_role_permissions(platform_role_name)` 不计入 27 个

---

## 6. 冻结文件 SHA 对照

| 基线 | 结果 |
|---|---|
| `M26_MIGRATION_SHA256.csv` 所列 0001–0014 Up/Down，共 30 个 | 30/30 SAME，0 MISMATCH |
| 原始 26B、26C 已创建文件 | 未修改、未覆盖 |

新增路径在写入前均为 ABSENT；未覆盖任何既有文件。

---

## 7. 静态检查结果

| 检查 | 结果 |
|---|---|
| 27 函数矩阵行数 | 27/27，编号连续 1–27 |
| 两个索引触发器 Owner/ACL/search_path | 均为 `gcos_public_index_definer` /全 false / public |
| `gcos_app true` 统计 | 21 |
| `gcos_app false` 统计 | 6 |
| 停止条件标记 | `website`、`website_publish` 两处标注“未获矩阵授权，待批准” |
| 原 26B/26C/冻结 Migration | 未修改 |
| 数据库连接 / SQL 执行 | 0 |

静态检查通过仅表示设计修订文件结构一致；不代表 0015 或 G12 已完成。

---

## 8. 新增文件

| 文件 | 状态 |
|---|---|
| `docs/recovery/post-zip-history/26B_27_DEFINER_REVISION_001.md` | CREATED |
| `docs/recovery/post-zip-history/26D_SECURITY_PATCH_COMPLETION_REPORT.md` | CREATED |
| `GCOS_BACKUP_SYSTEM/26D_SECURITY_PATCH_SHA256.csv` | CREATED |
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | NOT_CREATED / BLOCKED |
| `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | NOT_CREATED / BLOCKED |
| `infrastructure/db/postgres_security_acceptance.sql` | NOT_CREATED / BLOCKED |

SHA-256、大小与路径见 `GCOS_BACKUP_SYSTEM/26D_SECURITY_PATCH_SHA256.csv`。

---

## 9. 未解决问题

1. 是否批准 `gcos_public_index_definer` 对 `website` 增加 SELECT。
2. 是否批准 `gcos_public_index_definer` 对 `website_publish` 增加 SELECT。
3. 是否确认两个索引表的推导权限：
   - `public_store_index`: SELECT, INSERT, UPDATE, DELETE
   - `public_website_index`: SELECT, INSERT, DELETE
4. 批准后仍需创建 0015 Up/Down 与 G12，并完成静态复核。
5. 数据库执行、T1–T12、CartModule 切换、源码修改、备份删除均仍未授权。

---

## 10. 明确声明

- 未连接任何 PostgreSQL 实例；
- 未执行 SQL、Migration、T1–T12 或回归测试；
- 未创建数据库角色、表、函数、策略或数据；
- 未修改冻结 Migration 0001–0014；
- 未修改源码、CartModule、`database.module.ts`；
- 未修改 PRD、ADR 或历史报告；
- 未清理容器、数据卷或旧备份；
- 未操作支付、Provider、Fee、Ledger。

---

## 11. 最终状态

**BLOCKED — SOURCE-TABLE ACL GAP DETECTED**

该状态不是 PostgreSQL Runtime PASS，也不是数据库执行授权。解除 BLOCKED 需要创始人明确批准 `website` 与 `website_publish` 的 SELECT 权限，或在另行授权中给出替代安全方案。
