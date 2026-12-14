# GCOS-MVP05-S2-POSTGRES-0015-INDEPENDENT-READONLY-AUDIT-001 — 26F 独立只读交叉审计报告

- 任务序号：26F
- 任务类型：INDEPENDENT READ-ONLY SOURCE AUDIT / CROSS-CHECK
- 审计对象：`0015_security_definer_owner_hardening.sql`（Up/Down）、`postgres_security_acceptance.sql`（G12）、`postgres_migration_ledger_control.sql`、26E 最终矩阵与报告、Migration 0001–0014、26B/26C/26D/26E 报告与基线清单
- 审计依据：实际文件内容与本地 SHA-256 计算；不依据 26E 摘要结论
- 审计日期：2026-11-28
- 最终状态：**BLOCKED — 0015 不具备进入 PostgreSQL 分阶段执行准备的条件**

> 本审计为只读文件审计。未连接任何 PostgreSQL 实例，未执行任何 SQL、Migration、G12、T1–T12 或回归测试，未修改任何被审计文件。本报告只新增本文件与 `GCOS_BACKUP_SYSTEM/26F_AUDIT_SHA256.csv`。

---

## 1. 执行摘要

### 1.1 总结论

26E 的文件级 PASS 仅能证明“文件已创建且结构计数正确”，**不能证明语义自洽，更不能证明运行态可执行**。

独立审计发现：0015 Up 与 G12 中存在一条方向写反的 ACL 断言。该断言把“`gcos_app` 在函数 ACL 中拥有显式 EXECUTE”当作失败条件，但 0015 自身又对 21 个函数显式授予 `gcos_app EXECUTE`。两者在同一目标态下同时成立，因此：

- 若按 0015 执行，最终 Fail-Closed 断言必然抛出 `MIGRATION_ASSERTION_FAILED`，事务整体回滚；
- 若 0015 回滚后执行 G12，G12 第 2 组断言必然抛出 `FAIL: PUBLIC/gcos_app/gcos_test_app explicit EXECUTE still present`；
- 因此 26E 所声称的“0015/G12 文件级 PASS”在语义层面不成立。

结论：**BLOCKED**。在 P0 修正、账本补齐与重新独立复核之前，不得把 0015 纳入 PostgreSQL 执行顺序，不得执行 G12，不得开放 `gcos_app` 应用连接。

### 1.2 发现清单

| 编号 | 严重度 | 发现 | 影响 |
|---|---|---|---|
| 26F-P0-01 | P0 | 0015 第 460–481 行与 G12 第 138–157 行把 `app_exec=true` 纳入失败条件，与 0015 第 315–335 行 21 次 `GRANT EXECUTE ... TO gcos_app` 直接冲突 | 0015 Up 与 G12 在正确目标态下确定性失败 |
| 26F-P1-02 | P1 | 版本账本 32 行注册表中没有 0015 Up/Down | 若使用账本门禁，0015 被 `MIGRATION_NOT_REGISTERED` 拒绝 |
| 26F-P1-03 | P1 | 26E 报告称 G12 有 28 个 `FAIL:` 断言，实际文件为 27 个 | 静态验收陈述与文件不一致 |
| 26F-P1-04 | P1 | 26E 矩阵 §4“不得授予 gcos_app”与 0015 对 `gcos_platform_require`、`gcos_platform_role_permissions` 的 `gcos_app` 授权冲突 | 设计文档语义歧义，容易被误改成错误的 ACL |
| 26F-P1-05 | P1 | 应用连接前置条件未满足：源码仍有默认开发密码回退；`gcos_app` 密码轮换与 `APP_DB_PASSWORD` 注入未完成 | 即使 0015 修正，G13 应用连接门禁仍应 BLOCKED |
| 26F-P2-06 | P2 | G12 仅做 catalog/ACL 断言，不验证 SECURITY DEFINER 函数在 FORCE RLS 下的运行时行为 | 目录 PASS 不等于公开索引触发器功能正确 |
| 26F-P2-07 | P2 | 账本文件头仍写“26-function owner matrix”；0014a 的 `step_order=13` 与 0013 两项同号；`attempt_begin` 缺少 0010 前置 0009 的对称门禁 | 低风险文档/一致性缺口，不单独阻断，但应在放行前清理 |

---

## 2. 审计输入与真实性基线

### 2.1 只读计算结果

以下 SHA-256 与大小均由本轮从磁盘实际文件重新计算，并与 26E/26C/26D 清单逐项比对：

| 文件 | 大小（bytes） | SHA-256 | 与清单比对 |
|---|---:|---|---|
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | 37,048 | `3355498e90ef04d408a9a1b0c6b109c59e6d730a97dcff3319f86dc246b75d46` | 26E CSV OK |
| `infrastructure/db/0015_security_definer_owner_hardening.down.sql` | 972 | `0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699` | 26E CSV OK |
| `infrastructure/db/postgres_security_acceptance.sql` | 24,669 | `683c6da00383dc4c843f5a8005533c321efb84ec609ba87ef436f53fd4d9fbd6` | 26E CSV OK |
| `docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md` | 9,135 | `f723700df24fe667b7342a769afa937ff96db7f73bcccd682f6b6e4e08ed1fec` | 26E CSV OK |
| `docs/recovery/post-zip-history/26E_SECURITY_PATCH_FINALIZATION_REPORT.md` | 9,784 | `ba481d24a69e877452dc96ef683fa8839e760497e0fa3e8ff83fc5fe8ce30139` | 26E CSV OK |
| `infrastructure/db/postgres_migration_ledger_control.sql` | 25,492 | `0512b2a8b502c7f11ec158715464148b0cc816d87f384f70f67a8c4f0884cf47` | 26C CSV OK |
| `infrastructure/db/0014a_cart_guard_fix.sql` | 7,457 | `d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9` | 26C CSV OK |
| `infrastructure/db/0014a_cart_guard_fix.down.sql` | 4,978 | `101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107` | 26C CSV OK |

冻结基线：`GCOS_BACKUP_SYSTEM/M26_MIGRATION_SHA256.csv` 中 0001–0014 Up/Down 共 30 行，按当前文件重新计算 **30/30 SAME，0 MISMATCH，0 MISSING**。26C、26D、26E 三份 CSV 的 CREATED 行 SHA/大小全部 OK；26C/26D 中标为 `NOT_CREATED` 的 0015/G12 行保持空值，未被后续报告覆盖成虚假记录。

### 2.2 证据等级

- E1（直接）：本轮读取的 SQL 源码逐行内容、本地 SHA-256、清单字段。
- E2（历史原始）：0001–0014 冻结 Migration 文件、23 号环境准备日志、24/25 号数据库执行日志。
- E3（报告声明）：26B–26E 报告中的设计与结论；本轮只作为交叉核验对象，不作为证明本身。
- 无运行态证据：本轮未连接数据库，未执行任何 SQL。

---

## 3. P0 缺陷：ACL 断言方向写反

### 3.1 0015 内部冲突

0015 第 315–335 行按批准矩阵显式授予 21 个函数 `gcos_app EXECUTE`，例如：

```sql
GRANT EXECUTE ON FUNCTION public.gcos_platform_resolve_session(TEXT) TO gcos_app;
...
GRANT EXECUTE ON FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) TO gcos_app;
```

第 460–481 行却按以下谓词抛出失败：

```sql
SELECT 1 FROM acl
 WHERE public_exec OR app_exec OR test_exec
```

其中 `app_exec` 定义为：

```sql
COALESCE(bool_or(a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_app')
                 AND a.privilege_type='EXECUTE'),false) AS app_exec
```

`aclexplode(COALESCE(proacl, acldefault(...)))` 对显式 `GRANT EXECUTE ... TO gcos_app` 必然返回 `grantee = gcos_app 的 OID`、`privilege_type = 'EXECUTE'`。因此在这 21 个函数上 `app_exec = true`，`EXISTS` 成立，0015 抛出：

```text
MIGRATION_ASSERTION_FAILED: PUBLIC/gcos_app/gcos_test_app explicit EXECUTE not fully revoked
```

由于 0015 是 `BEGIN; ... COMMIT;` 单事务，异常会导致整个补丁回滚，包括已创建的角色与已改的 Owner。

### 3.2 G12 同一缺陷

G12 第 138–157 行使用同样谓词：

```sql
SELECT 1 FROM acl WHERE public_exec OR app_exec OR test_exec
```

并抛出：

```text
FAIL: PUBLIC/gcos_app/gcos_test_app explicit EXECUTE still present
```

接下来第 159–166 行又要求：

```sql
has_function_privilege('gcos_app', p.oid, 'EXECUTE') -- count = 21
```

两条断言要求同一批函数的 `gcos_app` 权限“显式不存在”且“有效存在”，无法同时满足。

### 3.3 与 26B 原始设计的对照

26B 第 234–263 行的正确设计是：

- 计算 `app_explicit_execute` 作为观察列；
- 验收期望只要求 `public_execute=false`、`test_effective_execute=false`、`app_effective_execute` 为 21 true / 5（后修订为 6）false；
- **并未要求** `app_explicit_execute=false`。

26E 在把 26B 的观察式查询改写成 0015/G12 的 Fail-Closed 断言时，误把 `app_exec` 加入了失败谓词。这是 26E 新引入的语义回归，不是冻结基线缺陷。

### 3.4 建议修正（仅设计，未实施）

本轮不修改文件。放行前必须在创始人授权下：

1. 将 0015 第 476–477 行与 G12 第 153 行的失败谓词改为 `public_exec OR test_exec`；
2. 保留 0015/G12 的 `gcos_app` 有效 EXECUTE 计数 = 21 断言，作为允许授权的唯一正向判据；
3. 保留“PUBLIC 默认 EXECUTE 必须被显式 REVOKE”的 `acldefault` 语义处理；
4. 可选：为 6 个 `gcos_app=false` 函数增加逐项 `has_function_privilege('gcos_app', oid, 'EXECUTE') = false` 断言，使边界更明确；
5. 重新计算修正后文件 SHA，重新做独立只读复核，再谈执行授权。

---

## 4. 27 个 SECURITY DEFINER 函数逐项核验

本轮从 0006/0007/0009/0010/0011/0013_quote_fee/0013_patch 的 `CREATE FUNCTION ... SECURITY DEFINER` 逐字提取真实签名，与 26E 矩阵、0015 的 `to_regprocedure` 前置清单、Owner 赋值、search_path 赋值、ACL 重置逐项比对。

| # | 函数 | 源迁移 | 0015 Owner | search_path | gcos_app 授权 | 核验 |
|---:|---|---|---|---|---|---|
| 1 | `gcos_sync_public_store_index()` | 0006 | public_index_definer | public | 否 | 一致 |
| 2 | `gcos_sync_public_website_index()` | 0011 | public_index_definer | public | 否 | 一致；第 27 函数已纳入 |
| 3 | `gcos_platform_resolve_session(TEXT)` | 0007 | platform_definer | public | 是 | 一致 |
| 4 | `gcos_platform_require(TEXT,TEXT)` | 0007 | platform_definer | public | 是 | 一致 |
| 5 | `gcos_platform_dashboard(TEXT)` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 6 | `gcos_platform_merchants(TEXT,TEXT)` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 7 | `gcos_platform_merchant_detail(TEXT,CHAR(26))` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 8 | `gcos_platform_stores(TEXT)` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 9 | `gcos_platform_products(TEXT)` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 10 | `gcos_platform_orders(TEXT,TEXT)` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 11 | `gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 12 | `gcos_platform_audit_list(TEXT,INT)` | 0007 | platform_definer | public | 是 | 一致 |
| 13 | `gcos_tenant_is_active(CHAR(26))` | 0007 | platform_definer_rls | public | 是 | 一致 |
| 14 | `gcos_platform_role_for_user(CHAR(26))` | 0007 | platform_definer | public | 是 | 一致 |
| 15 | `gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)` | 0007 | platform_definer | public | 是 | 一致 |
| 16 | `gcos_platform_revoke_session(CHAR(64))` | 0007 | platform_definer | public | 是 | 一致 |
| 17 | `gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)` | 0010 | ops_definer | public | 否 | 一致；采用 0010 的 5 参签名 |
| 18 | `gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)` | 0010 | ops_definer | public | 否 | 一致；采用 0010 的 3 参签名 |
| 19 | `gcos_fee_policy_require(TEXT,TEXT)` | 0013_quote_fee | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |
| 20 | `gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)` | 0013_quote_fee | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |
| 21 | `gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))` | 0013 patch | s1_owner | pg_catalog, public, pg_temp | 否 | 一致 |
| 22 | `gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))` | 0013 patch | s1_owner | pg_catalog, public, pg_temp | 否 | 一致 |
| 23 | `gcos_quote_cancel(CHAR(26),CHAR(26))` | 0013_quote_fee | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |
| 24 | `gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))` | 0013 patch | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |
| 25 | `gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])` | 0013_quote_fee | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |
| 26 | `gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)` | 0013 patch | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |
| 27 | `gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))` | 0013 patch | s1_owner | pg_catalog, public, pg_temp | 是 | 一致 |

统计核验：27 行；`gcos_app=true` 21 行、`false` 6 行（#1、#2、#17、#18、#21、#22）；0015 中 `ALTER FUNCTION ... OWNER TO` 27 次、`SET search_path` 27 次、`REVOKE ALL ... FROM PUBLIC,gcos_app,gcos_test_app` 27 次、函数级 `GRANT EXECUTE ... TO gcos_app` 21 次、列级 SELECT GRANT 2 次。计数与 26E 报告一致。

支撑函数 `gcos_platform_role_permissions(platform_role_name)` 签名与 0007 第 88 行一致（`p_role platform_role_name`），为 INVOKER，不计入 27。0013 的 `.down.sql` 与 0010 的 `.down.sql` 中包含旧签名函数定义，但只在 Down 回放时生效；本轮只读审计不改变“Up 后目标态为 27”的判断。

---

## 5. 五个 Owner 权限与嵌套调用核验

### 5.1 角色属性

0015 第 30–94 行的角色前置和属性断言与 0013 第 60–67 行 `gcos_s1_owner` 的 `NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT` 一致；其余四个 Owner 由 0015 创建并校验 `NOINHERIT`。仅 `gcos_platform_definer_rls` 允许 `BYPASSRLS`，符合 26A1/26A3 收口结论。

### 5.2 表/列权限

- `gcos_public_index_definer` 获得 `public_store_index` 的 SELECT/INSERT/UPDATE/DELETE、`public_website_index` 的 SELECT/INSERT/DELETE，未获得 UPDATE；
- 源业务表只获得列级 SELECT：`website(id,slug,tenant_id,deleted_at)`、`website_publish(website_id,current_release_id,status)`；
- 0011 第 270–297 行函数体实际读取列恰为上述 7 列，没有整表 SELECT 需求；
- 0006 第 51–67 行 `gcos_sync_public_store_index()` 只读 `public_store_index.store_id/slug`，不读 `store` 业务列，权限矩阵足够；
- G12 第 299–413 行的正/反向表权限与列权限断言与 0015 授权一致，未发现多余放行。

### 5.3 嵌套 EXECUTE

- `gcos_platform_require` → `gcos_platform_definer_rls`：0015 第 340–341 行已授权；0007 第 175、209、235、278、297、318、350、391 行的八处内部调用因此可解析；
- `gcos_platform_role_permissions` → `gcos_platform_definer`：0015 第 342–343 行已授权；0007 第 158、436 行内部调用可解析；
- `gcos_fee_policy_require`（0013 第 280–315 行）不调用 `gcos_platform_require`，因此不需要 `gcos_s1_owner` 对 `gcos_platform_require` 的额外 EXECUTE；此前担心的第三层嵌套缺口在本轮逐字核验中**未成立**；
- 0015 第 554–565 行与 G12 第 261–288 行均检查 `gcos_app/gcos_test_app/gcos_test_admin` 对五个 Owner 无直接/间接成员关系，方向正确。

### 5.4 矩阵文档歧义（26F-P1-04）

26E 矩阵第 115 行写“不得授予 PUBLIC、gcos_app 或 gcos_test_app”，但：

- 0015 第 316 行按矩阵 #4 授予 `gcos_app` 对 `gcos_platform_require` 的 EXECUTE；
- 0015 第 347 行保留 `gcos_app` 对支撑函数 `gcos_platform_role_permissions` 的 EXECUTE（0007 第 480 行原有）。

G12 第 227–229 行注释已解释 `gcos_platform_require` 属于 21 个允许函数，但矩阵文字未区分“附加 Owner 嵌套 GRANT”与“矩阵内 gcos_app 授权”。建议修正为：不得把**两项 Owner 专用嵌套 GRANT**授予 PUBLIC / gcos_test_app；`gcos_app` 对 `gcos_platform_require` 的 EXECUTE 由 21 函数矩阵单独批准。

---

## 6. G12 五组断言审计

| 组 | 位置 | 审计结论 |
|---|---|---|
| G12-1 | 第 19–128 行 | 27 签名、27 集合、Owner 非 SUPERUSER、支撑函数 INVOKER 排除，均正确；策略名另见第 5 组 |
| G12-2 | 第 133–231 行 | **P0**：显式 ACL 断言把 `app_exec=true` 当失败；`gcos_app` 有效计数 21 与之冲突；PUBLIC `acldefault` 处理正确；proconfig 与两项嵌套 GRANT 断言正确 |
| G12-3 | 第 236–290 行 | Owner 属性、BYPASSRLS 唯一性、成员关系正反检查正确；使用 `pg_has_role(...,'MEMBER')` 可覆盖间接成员 |
| G12-4 | 第 295–415 行 | 正向 37 项、反向 15 项表权限、schema USAGE/CREATE、整表 SELECT 拒绝、列级精确匹配与基线一致 |
| G12-5 | 第 420–492 行 | 13 张 RLS 表及策略名与 0001–0014 实际定义逐项一致；公开索引表无 RLS；两个触发器 Owner/ACL/search_path 边界正确 |

补充计数：G12 实际 `RAISE EXCEPTION 'FAIL'` 断言 **27** 处，26E 报告第 193 行写 28 处，属静态陈述错误（26F-P1-03），不影响断言方向，但与 26E “静态检查 PASS”结论不符。

运行时覆盖缺口（26F-P2-06）：G12 不执行函数体。两个索引同步函数是 `NOBYPASSRLS` 的 SECURITY DEFINER，在 `website`/`website_publish` 的 FORCE RLS 下，`INSERT ... SELECT` 是否可见源行取决于调用时的 `app.tenant_id` 上下文。目录断言无法证明公开索引内容正确；将来放行时应补充受控运行时用例，但本轮不执行。

---

## 7. 版本账本与防重放审计

`postgres_migration_ledger_control.sql` 实测 32 行注册表（16 个迁移 × UP/DOWN），其中：

- 0001–0013、0014、0014a 的 SHA 与当前文件逐项一致；
- **0015 Up/Down 未注册**，若执行门禁调用 `gcos_migration_assert_allowed` 或 `gcos_migration_attempt_begin`，将抛出 `MIGRATION_NOT_REGISTERED`。这与 26E 第 8 节的自报缺口一致，但必须在放行前修复；
- 0009/0010 防重放门禁存在：`assert_allowed` 与 `attempt_begin` 均含“0009 UP 在 0010 UP 之后禁止重放”，`assert_allowed` 另有“0010 UP 要求 0009 UP 已应用”；
- `attempt_begin` 缺少与 `assert_allowed` 对称的 0010 前置 0009 检查，属低风险不对称（26F-P2-07）；
- `0014a` 的 `step_order=13` 与 0013 两个 Up 同号，实际顺序必须靠执行方案而非 `step_order` 保证；
- 文件头第 22 行仍写“26-function owner matrix”，与 26E 的 27 函数最终矩阵不一致，应更新文档措辞。

账本 8 个辅助函数均为 INVOKER，未新增 SECURITY DEFINER，不会破坏 27 函数计数。0015 Down 的 fail-closed no-op 设计经逐行核对符合要求：无 DDL、无自动恢复 SUPERUSER Owner、无重开 PUBLIC EXECUTE，SQLSTATE 42501，标识符 `SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`。

---

## 8. 应用连接前置条件审计

26B/26A3 的 G13 门禁要求：0015/G12 全量 PASS、密码安全轮换、`APP_DB_PASSWORD` 显式注入、源码默认回退移除、连接日志无明文密码。

当前实测：

| 条件 | 实测 | 结论 |
|---|---|---|
| 0015 Up 可执行并通过自身断言 | P0 断言冲突 | BLOCKED |
| G12 可执行并通过 | 同一 ACL 断言冲突 | BLOCKED |
| `gcos_app` 密码轮换 | 23 号隔离环境未执行轮换；无新证据 | BLOCKED |
| `APP_DB_PASSWORD` 注入覆盖默认回退 | `apps/api/src/db/database.module.ts:13` 仍为 `process.env.APP_DB_PASSWORD ?? 'gcos_app_dev_only'`；`packages/scan-core/src/db.ts:8` 同类回退仍在 | BLOCKED |
| 应用连接 | 只允许在 G12 PASS 后开放；当前不得连接 | BLOCKED |

本轮为只读审计，未修改上述源码，未读取或使用任何密码明文。

---

## 9. 与 26B–26E 结论的交叉对照

| 来源 | 原结论 | 本轮独立结论 |
|---|---|---|
| 26B | 26 函数方案；后由 26B 修订为 27 | 27 函数矩阵正确；第 27 函数已纳入 0015/G12 |
| 26C | 发现第 27 函数冲突，BLOCKED；只创建 0014a 与账本 | 成立；0014a 与账本文件未冻结、SHA 一致 |
| 26D | 发现源表列级 SELECT 缺口，BLOCKED | 成立；0015/G12 已用列级 SELECT 覆盖，但出现新的 P0 ACL 冲突 |
| 26E | `PASS — SECURITY PATCH AUTHORING COMPLETE`（文件级） | **不采纳为语义 PASS**：文件存在与计数正确，但 0015/G12 有确定性自相矛盾断言，账本未注册 0015，静态断言计数也写错 |
| 26A3 | PUBLIC ACL 必须用 `proacl/aclexplode/grantee=0/acldefault` | 方法本身正确；本轮发现的缺陷是误把 `app_exec` 加入失败谓词，不是 PUBLIC 检测方法 |

---

## 10. 放行条件

0015 要进入 PostgreSQL 分阶段执行准备，必须依次完成且逐项留证：

1. **修复 P0-01**：按第 3.4 节调整 0015 与 G12 的 ACL 失败谓词，重新计算 SHA；
2. **修复 P1-02**：在创始人授权下更新账本注册表，加入 0015 Up/Down 的真实 SHA-256，重新计算账本 SHA；
3. **澄清 P1-04**：修订 26E 矩阵 §4 的措辞，明确 21 函数矩阵授权与两项 Owner 嵌套 GRANT 的边界；
4. **修正 P1-03**：更正 26E 报告中 G12 断言数量（27）；
5. **重新独立只读复核**：对上述修改后的文件重跑本报告的 27 函数、ACL、G12、账本、Down、矩阵交叉审计；
6. **应用连接门禁**：密码轮换、`APP_DB_PASSWORD` 注入、默认回退处置完成后，才允许 G13；
7. **执行授权**：以上全部完成后，仍需创始人另行授权才能连接数据库、执行 Migration/G12/T1–T12。

在 1–5 完成前，执行 0015 的预期结果是事务回滚；执行 G12 的预期结果是 `FAIL` 断言。二者都不得被描述为“测试通过”或“环境已就绪”。

---

## 11. 本轮未执行声明

- 未连接任何 PostgreSQL 实例或容器；
- 未执行 SQL、Migration、G12 验收、账本、T1–T12 或回归测试；
- 未创建/修改/删除数据库角色、表、函数、策略、授权或数据；
- 未修改 0015、G12、账本、Migration 0001–0014、26B–26E 报告、源码、备份或冻结文件；
- 未轮换密码、未注入凭证、未清理容器/数据卷/旧备份；
- 仅新增本审计报告与 `GCOS_BACKUP_SYSTEM/26F_AUDIT_SHA256.csv`。

---

## 12. 最终状态

**BLOCKED — 0015 IS NOT READY FOR PostgreSQL STAGED EXECUTION**

阻挡原因：0015/G12 的 P0 ACL 断言方向错误、账本未注册 0015、应用连接前置条件未满足。文件级创建工作已完成，但不得据此声明数据库执行准备就绪。
