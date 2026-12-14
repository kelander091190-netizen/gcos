# GCOS-MVP05-S2-POSTGRES-0015-SECURITY-REMEDIATION-001 — 26G 安全修复与静态复核报告

- 任务序号：26G
- 日期：2026-11-28
- 前置任务：26A–26F
- 类型：AUTHORIZED FILE MODIFICATION / STATIC VERIFICATION
- 创始人授权：已正式批准
- 最终状态：**PASS — REMEDIATION FILES COMPLETE / STATIC VERIFICATION PASS**

> 本 PASS 仅表示授权范围内的文件修改与静态验证完成。它**不表示** PostgreSQL Runtime PASS，**不表示**数据库执行授权，**不表示** G12 已在数据库执行。完成后停止，等待 26H 独立只读复核。

---

## 1. 授权边界与执行声明

### 1.1 允许并已执行

| 操作 | 文件 | 状态 |
|---|---|---|
| 修改 | `infrastructure/db/0015_security_definer_owner_hardening.sql` | MODIFIED |
| 修改 | `infrastructure/db/postgres_security_acceptance.sql` | MODIFIED |
| 修改 | `infrastructure/db/postgres_migration_ledger_control.sql` | MODIFIED |
| 修改 | `docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md` | MODIFIED |
| 新增 | `docs/recovery/post-zip-history/26E_REPORT_CORRECTION_001.md` | CREATED |
| 新增 | `docs/recovery/post-zip-history/26G_SECURITY_REMEDIATION_REPORT.md` | CREATED |
| 新增 | `GCOS_BACKUP_SYSTEM/26G_SECURITY_REMEDIATION_SHA256.csv` | CREATED |

### 1.2 明确未执行/未触碰

- 未修改 `0015_security_definer_owner_hardening.down.sql`：只读检查确认其 fail-closed no-op 无确定性问题，无需停止报告；
- 未覆盖或删除 26B–26F 任何原始报告；
- 未连接 PostgreSQL 实例，未执行 SQL/Migration/G12/T1–T12/回归测试；
- 未修改应用源码、`database.module.ts`、`packages/scan-core`、密码或凭证注入；
- 未操作 Provider、支付、Fee、Ledger、生产/云端配置；
- 未清理容器、数据卷、测试数据或旧备份；
- 未删除任何历史文件或备份。

---

## 2. 修复摘要

| 编号 | 问题 | 修复 |
|---|---|---|
| 26F-P0-01 | 0015/G12 把 `app_exec=true` 当作失败，与 21 个显式 `gcos_app` 授权冲突 | 失败谓词改为 `public_exec OR test_exec`；新增 21 允许函数与 6 禁止函数逐项有效 EXECUTE 断言 |
| 26F-P1-02 | 账本未注册 0015 | 注册 0015 Up（修正后 SHA）与 Down（原 SHA），注册表 32→34 行 |
| 26F-P2-07 | 文件头 26 函数过期；0014a/0013 step_order 冲突；attempt_begin 缺 0010←0009 对称门禁 | 更新为 27 函数；`step_order` 每方向唯一并加 `UNIQUE` 约束；补对称门禁 |
| 26F-P1-04 | 26E 矩阵 §4 措辞与 gcos_app 授权冲突 | 区分 21 个矩阵授权、两项 Owner 嵌套授权、支撑函数独立边界 |
| 26F-P1-03 | 26E 报告称 G12 有 28 个 FAIL 断言，实际 27 | 新增勘误文件；记录 26E 时点 27、26G 修复后 29 |

---

## 3. P0 ACL 语义修复

### 3.1 修复前后关键谓词

**0015 Up / G12 修正前：**

```sql
SELECT 1 FROM acl
 WHERE public_exec OR app_exec OR test_exec
```

**修正后：**

```sql
SELECT 1 FROM acl
 WHERE public_exec OR test_exec
```

`app_exec` 仍由 `aclexplode(COALESCE(proacl, acldefault('f'::"char", proowner)))` 计算，但仅作诊断，不再作为失败条件。PUBLIC 默认 EXECUTE 的检测逻辑、显式 REVOKE、gcos_test_app 有效 EXECUTE=0 断言均保留。

### 3.2 新增逐函数 ACL 证明

0015 Up 与 G12 均新增两组循环断言：

- **正向**：21 个批准函数逐一 `has_function_privilege('gcos_app', sig, 'EXECUTE') = true`；
- **反向**：6 个禁止函数逐一 `has_function_privilege('gcos_app', sig, 'EXECUTE') = false`；
- 原“有效 EXECUTE 计数 = 21”断言保留，但不再作为唯一证明。

静态核对结果：

| 检查 | 0015 | G12 | 矩阵 | 结果 |
|---|---:|---:|---:|---|
| 27 函数集合一致 | 27 | 27 | 27 | OK |
| 21 允许集合一致 | 21 | 21 | 21 | OK |
| 6 禁止集合一致 | 6 | 6 | 6 | OK |
| 正向循环 RAISE | 1 | 1 | — | OK |
| 反向循环 RAISE | 1 | 1 | — | OK |
| 错误谓词残留 | 0 | 0 | — | OK |
| `GRANT ... TO PUBLIC` / `TO gcos_test_app` | 0 | 0 | — | OK |
| 27 次 `REVOKE ALL ... FROM PUBLIC, gcos_app, gcos_test_app`（0015） | 27 | — | — | OK |

---

## 4. 27 函数逐项静态核对表

来源：0015 前置 `to_regprocedure` 清单、0015 Owner/search_path 赋值、G12 `v_expected_oids`、G12 Owner/proconfig 矩阵、26E 最终矩阵。三方集合完全一致。

| # | 函数签名 | Owner（矩阵） | Owner（0015/G12） | search_path（矩阵） | search_path（0015/G12） | gcos_app | 结果 |
|---:|---|---|---|---|---|---|---|
| 1 | public.gcos_sync_public_store_index() | gcos_public_index_definer | gcos_public_index_definer/gcos_public_index_definer | public | public/public | false | OK |
| 2 | public.gcos_sync_public_website_index() | gcos_public_index_definer | gcos_public_index_definer/gcos_public_index_definer | public | public/public | false | OK |
| 3 | public.gcos_platform_resolve_session(TEXT) | gcos_platform_definer | gcos_platform_definer/gcos_platform_definer | public | public/public | true | OK |
| 4 | public.gcos_platform_require(TEXT,TEXT) | gcos_platform_definer | gcos_platform_definer/gcos_platform_definer | public | public/public | true | OK |
| 5 | public.gcos_platform_dashboard(TEXT) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 6 | public.gcos_platform_merchants(TEXT,TEXT) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 7 | public.gcos_platform_merchant_detail(TEXT,CHAR(26)) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 8 | public.gcos_platform_stores(TEXT) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 9 | public.gcos_platform_products(TEXT) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 10 | public.gcos_platform_orders(TEXT,TEXT) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 11 | public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 12 | public.gcos_platform_audit_list(TEXT,INT) | gcos_platform_definer | gcos_platform_definer/gcos_platform_definer | public | public/public | true | OK |
| 13 | public.gcos_tenant_is_active(CHAR(26)) | gcos_platform_definer_rls | gcos_platform_definer_rls/gcos_platform_definer_rls | public | public/public | true | OK |
| 14 | public.gcos_platform_role_for_user(CHAR(26)) | gcos_platform_definer | gcos_platform_definer/gcos_platform_definer | public | public/public | true | OK |
| 15 | public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) | gcos_platform_definer | gcos_platform_definer/gcos_platform_definer | public | public/public | true | OK |
| 16 | public.gcos_platform_revoke_session(CHAR(64)) | gcos_platform_definer | gcos_platform_definer/gcos_platform_definer | public | public/public | true | OK |
| 17 | public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT) | gcos_ops_definer | gcos_ops_definer/gcos_ops_definer | public | public/public | false | OK |
| 18 | public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT) | gcos_ops_definer | gcos_ops_definer/gcos_ops_definer | public | public/public | false | OK |
| 19 | public.gcos_fee_policy_require(TEXT,TEXT) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |
| 20 | public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |
| 21 | public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | false | OK |
| 22 | public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | false | OK |
| 23 | public.gcos_quote_cancel(CHAR(26),CHAR(26)) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |
| 24 | public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |
| 25 | public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[]) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |
| 26 | public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |
| 27 | public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) | gcos_s1_owner | gcos_s1_owner/gcos_s1_owner | pg_catalog, public, pg_temp | pg_catalog, public, pg_temp/pg_catalog, public, pg_temp | true | OK |

源迁移交叉验证：以上 27 个目标签名均可在 0006/0007/0010/0011/0013_quote_fee/0013_patch 的 `CREATE FUNCTION ... SECURITY DEFINER` 中找到；0009 的旧 4 参/2 参签名被 0010 的 5 参/3 参目标签名替代，防重放门禁保留。

---

## 5. 21/6 ACL 逐项核对表

| 类别 | # | 函数 | 矩阵值 | 0015 逐项循环 | G12 逐项循环 | 结果 |
|---|---:|---|---|---|---|---|
| 允许 | 3 | gcos_platform_resolve_session(TEXT) | true | 正向 | 正向 | OK |
| 允许 | 4 | gcos_platform_require(TEXT,TEXT) | true | 正向 | 正向 | OK |
| 允许 | 5 | gcos_platform_dashboard(TEXT) | true | 正向 | 正向 | OK |
| 允许 | 6 | gcos_platform_merchants(TEXT,TEXT) | true | 正向 | 正向 | OK |
| 允许 | 7 | gcos_platform_merchant_detail(TEXT,CHAR(26)) | true | 正向 | 正向 | OK |
| 允许 | 8 | gcos_platform_stores(TEXT) | true | 正向 | 正向 | OK |
| 允许 | 9 | gcos_platform_products(TEXT) | true | 正向 | 正向 | OK |
| 允许 | 10 | gcos_platform_orders(TEXT,TEXT) | true | 正向 | 正向 | OK |
| 允许 | 11 | gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) | true | 正向 | 正向 | OK |
| 允许 | 12 | gcos_platform_audit_list(TEXT,INT) | true | 正向 | 正向 | OK |
| 允许 | 13 | gcos_tenant_is_active(CHAR(26)) | true | 正向 | 正向 | OK |
| 允许 | 14 | gcos_platform_role_for_user(CHAR(26)) | true | 正向 | 正向 | OK |
| 允许 | 15 | gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) | true | 正向 | 正向 | OK |
| 允许 | 16 | gcos_platform_revoke_session(CHAR(64)) | true | 正向 | 正向 | OK |
| 允许 | 19 | gcos_fee_policy_require(TEXT,TEXT) | true | 正向 | 正向 | OK |
| 允许 | 20 | gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT) | true | 正向 | 正向 | OK |
| 允许 | 23 | gcos_quote_cancel(CHAR(26),CHAR(26)) | true | 正向 | 正向 | OK |
| 允许 | 24 | gcos_quote_order_finalize(...) | true | 正向 | 正向 | OK |
| 允许 | 25 | gcos_fee_line_build(...) | true | 正向 | 正向 | OK |
| 允许 | 26 | gcos_quote_access_create(...) | true | 正向 | 正向 | OK |
| 允许 | 27 | gcos_quote_access_revoke(...) | true | 正向 | 正向 | OK |
| 禁止 | 1 | gcos_sync_public_store_index() | false | 反向 | 反向 | OK |
| 禁止 | 2 | gcos_sync_public_website_index() | false | 反向 | 反向 | OK |
| 禁止 | 17 | gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT) | false | 反向 | 反向 | OK |
| 禁止 | 18 | gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT) | false | 反向 | 反向 | OK |
| 禁止 | 21 | gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) | false | 反向 | 反向 | OK |
| 禁止 | 22 | gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) | false | 反向 | 反向 | OK |

PUBLIC 与 `gcos_test_app`：0015 对 27 个函数全部 `REVOKE ALL ... FROM PUBLIC, gcos_app, gcos_test_app`，再仅对 21 个函数 GRANT 给 `gcos_app`；G12 保留全局显式 ACL 断言（仅 PUBLIC/test_app 为失败条件）及 `gcos_test_app` 有效 EXECUTE=0 断言。静态结果符合目标态。

---

## 6. Migration 账本逐项 SHA 核对

账本注册表现有 34 行（原 32 行 + 0015 Up/Down）。UP `step_order` 为 1–17 连续唯一；DOWN 为 983–999 连续唯一；`UNIQUE (direction, step_order)` 已加入表定义。所有 34 行 `expected_sha256` 与当前磁盘文件实际 SHA-256 一致。

| migration_id | 方向 | step_order | 账本 SHA | 实际 SHA | 结果 |
|---|---|---:|---|---|---|
| 0001_auth_tenant | DOWN | 999 | 66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2 | 66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2 | OK |
| 0001_auth_tenant | UP | 1 | fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d | fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d | OK |
| 0002_store | DOWN | 998 | d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498 | d5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498 | OK |
| 0002_store | UP | 2 | 2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa | 2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa | OK |
| 0003_file_object | DOWN | 997 | 92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f | 92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f | OK |
| 0003_file_object | UP | 3 | 23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4 | 23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4 | OK |
| 0004_product | DOWN | 996 | 0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f | 0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f | OK |
| 0004_product | UP | 4 | 2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9 | 2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9 | OK |
| 0005_file_scan_security | DOWN | 995 | 9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9 | 9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9 | OK |
| 0005_file_scan_security | UP | 5 | b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87 | b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87 | OK |
| 0006_orders_delivery | DOWN | 994 | f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b | f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b | OK |
| 0006_orders_delivery | UP | 6 | 365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627 | 365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627 | OK |
| 0007_platform_admin | DOWN | 993 | b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a | b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a | OK |
| 0007_platform_admin | UP | 7 | 75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7 | 75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7 | OK |
| 0008_platform_owner_uniqueness | DOWN | 992 | c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35 | c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35 | OK |
| 0008_platform_owner_uniqueness | UP | 8 | d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c | d9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c | OK |
| 0009_platform_owner_lifecycle | DOWN | 991 | d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e | d42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e | OK |
| 0009_platform_owner_lifecycle | UP | 9 | e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0 | e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0 | OK |
| 0010_platform_owner_audit_identity | DOWN | 990 | 3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9 | 3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9 | OK |
| 0010_platform_owner_audit_identity | UP | 10 | b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94 | b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94 | OK |
| 0011_website_builder | DOWN | 989 | 25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c | 25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c | OK |
| 0011_website_builder | UP | 11 | fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d | fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d | OK |
| 0012_website_public_index_acl | DOWN | 988 | a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069 | a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069 | OK |
| 0012_website_public_index_acl | UP | 12 | 4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51 | 4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51 | OK |
| 0013_quote_access_write.patch | DOWN | 986 | a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334 | a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334 | OK |
| 0013_quote_access_write.patch | UP | 14 | 08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4 | 08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4 | OK |
| 0013_quote_fee | DOWN | 987 | 0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0 | 0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0 | OK |
| 0013_quote_fee | UP | 13 | a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb | a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb | OK |
| 0014a_cart_guard_fix | UP | 15 | d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9 | d53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9 | OK |
| 0014a_cart_guard_fix | DOWN | 985 | 101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107 | 101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107 | OK |
| 0014_cart | DOWN | 984 | 16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4 | 16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4 | OK |
| 0014_cart | UP | 16 | 5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97 | 5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97 | OK |
| 0015_security_definer_owner_hardening | DOWN | 983 | 0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699 | 0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699 | OK |
| 0015_security_definer_owner_hardening | UP | 17 | 9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7 | 9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7 | OK |

顺序规则：`UP` 按 `step_order` 升序，`DOWN` 按降序；0013_quote_fee(13) → 0013_patch(14) → 0014a(15) → 0014(16) → 0015(17)。防重放：`assert_allowed` 与 `attempt_begin` 均保留 0009/0010 双向门禁，且本次新增 `attempt_begin` 的 0010←0009 前置检查。

---

## 7. 其他静态验证结果

| 检查项 | 结果 |
|---|---|
| 五个 Owner 属性（NOLOGIN/NOSUPERUSER/NOINHERIT；仅 rls 为 BYPASSRLS） | OK |
| 两项 Owner 专用嵌套 GRANT（require→rls、role_permissions→definer） | OK |
| `public_store_index`：SELECT/INSERT/UPDATE/DELETE | OK |
| `public_website_index`：SELECT/INSERT/DELETE，无 UPDATE | OK |
| `website` 列级 SELECT：`id, slug, tenant_id, deleted_at` | OK |
| `website_publish` 列级 SELECT：`website_id, current_release_id, status` | OK |
| 整表 SELECT 拒绝断言 | OK |
| 13 张表 ENABLE+FORCE RLS 与策略名 | OK |
| 公开索引表无 RLS 断言 | OK |
| 0015 Down：无 DDL、SQLSTATE 42501、`SECURITY_DOWN_AUTOMATIC_ROLLBACK_FORBIDDEN`、SHA 未变 | OK |
| 冻结 `M26_MIGRATION_SHA256.csv` 0001–0014 Up/Down | 30/30 SAME |
| 26B–26F 原始报告 SHA | 全部未变 |
| 26E 矩阵 §4 三类授权边界 | OK |

RLS/策略逐项核对：

| 表 | 策略 | 结果 |
|---|---|---|
| tenant | tenant_isolation | OK |
| store | store_isolation | OK |
| product | product_isolation | OK |
| customer_order | customer_order_isolation | OK |
| order_item | order_item_isolation | OK |
| delivery_entitlement | entitlement_isolation | OK |
| quote | quote_isolation | OK |
| quote_order_binding | quote_order_binding_isolation | OK |
| fee_line | fee_line_isolation | OK |
| cart | cart_isolation | OK |
| cart_item | cart_item_isolation | OK |
| website | website_isolation | OK |
| website_publish | website_publish_isolation | OK |

---

## 8. 修改前后差异（统一 diff）

```diff
==================== infrastructure/db/0015_security_definer_owner_hardening.sql ====================
--- BEFORE/infrastructure/db/0015_security_definer_owner_hardening.sql
+++ AFTER/infrastructure/db/0015_security_definer_owner_hardening.sql
@@ -475,9 +475,13 @@
     )
     SELECT 1 FROM acl
-     WHERE public_exec OR app_exec OR test_exec
+     WHERE public_exec OR test_exec
   ) THEN
-    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: PUBLIC/gcos_app/gcos_test_app explicit EXECUTE not fully revoked'
-      USING ERRCODE = '55000';
-  END IF;
+    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: PUBLIC/gcos_test_app explicit EXECUTE not fully revoked'
+      USING ERRCODE = '55000';
+  END IF;
+
+  -- app_exec above is diagnostic only. The 21 approved functions intentionally
+  -- carry an explicit gcos_app EXECUTE grant; per-function effective privileges
+  -- are asserted below instead of treating that grant as a failure.
 
   SELECT count(*) INTO v_count
@@ -489,4 +493,55 @@
       USING ERRCODE = '55000';
   END IF;
+
+  -- Positive per-function ACL proof: each of the 21 approved functions must
+  -- expose effective EXECUTE to gcos_app. The total count alone is insufficient.
+  FOR r IN
+    SELECT unnest(ARRAY[
+      'public.gcos_platform_resolve_session(TEXT)',
+      'public.gcos_platform_require(TEXT,TEXT)',
+      'public.gcos_platform_dashboard(TEXT)',
+      'public.gcos_platform_merchants(TEXT,TEXT)',
+      'public.gcos_platform_merchant_detail(TEXT,CHAR(26))',
+      'public.gcos_platform_stores(TEXT)',
+      'public.gcos_platform_products(TEXT)',
+      'public.gcos_platform_orders(TEXT,TEXT)',
+      'public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)',
+      'public.gcos_platform_audit_list(TEXT,INT)',
+      'public.gcos_tenant_is_active(CHAR(26))',
+      'public.gcos_platform_role_for_user(CHAR(26))',
+      'public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)',
+      'public.gcos_platform_revoke_session(CHAR(64))',
+      'public.gcos_fee_policy_require(TEXT,TEXT)',
+      'public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)',
+      'public.gcos_quote_cancel(CHAR(26),CHAR(26))',
+      'public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))',
+      'public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])',
+      'public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)',
+      'public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))'
+    ]::TEXT[]) AS sig
+  LOOP
+    IF NOT has_function_privilege('gcos_app', r.sig, 'EXECUTE') THEN
+      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: approved gcos_app EXECUTE missing for %', r.sig
+        USING ERRCODE = '55000';
+    END IF;
+  END LOOP;
+
+  -- Negative per-function ACL proof: each of the 6 explicitly excluded
+  -- functions must NOT expose effective EXECUTE to gcos_app.
+  FOR r IN
+    SELECT unnest(ARRAY[
+      'public.gcos_sync_public_store_index()',
+      'public.gcos_sync_public_website_index()',
+      'public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)',
+      'public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)',
+      'public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))',
+      'public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))'
+    ]::TEXT[]) AS sig
+  LOOP
+    IF has_function_privilege('gcos_app', r.sig, 'EXECUTE') THEN
+      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: gcos_app EXECUTE must be false for %', r.sig
+        USING ERRCODE = '55000';
+    END IF;
+  END LOOP;
 
   SELECT count(*) INTO v_count

==================== infrastructure/db/postgres_security_acceptance.sql ====================
--- BEFORE/infrastructure/db/postgres_security_acceptance.sql
+++ AFTER/infrastructure/db/postgres_security_acceptance.sql
@@ -151,9 +151,13 @@
        GROUP BY f.oid
     )
-    SELECT 1 FROM acl WHERE public_exec OR app_exec OR test_exec
-  ) THEN
-    RAISE EXCEPTION 'FAIL: PUBLIC/gcos_app/gcos_test_app explicit EXECUTE still present'
-      USING ERRCODE = '55000';
-  END IF;
+    SELECT 1 FROM acl WHERE public_exec OR test_exec
+  ) THEN
+    RAISE EXCEPTION 'FAIL: PUBLIC/gcos_test_app explicit EXECUTE still present'
+      USING ERRCODE = '55000';
+  END IF;
+
+  -- app_exec above is diagnostic only. The 21 approved functions intentionally
+  -- carry an explicit gcos_app EXECUTE grant; per-function effective privileges
+  -- are asserted below instead of treating that grant as a failure.
 
   SELECT count(*) INTO v_count
@@ -165,4 +169,55 @@
       USING ERRCODE = '55000';
   END IF;
+
+  -- Positive per-function ACL proof: each of the 21 approved functions must
+  -- expose effective EXECUTE to gcos_app. The total count alone is insufficient.
+  FOR r IN
+    SELECT unnest(ARRAY[
+      'public.gcos_platform_resolve_session(TEXT)',
+      'public.gcos_platform_require(TEXT,TEXT)',
+      'public.gcos_platform_dashboard(TEXT)',
+      'public.gcos_platform_merchants(TEXT,TEXT)',
+      'public.gcos_platform_merchant_detail(TEXT,CHAR(26))',
+      'public.gcos_platform_stores(TEXT)',
+      'public.gcos_platform_products(TEXT)',
+      'public.gcos_platform_orders(TEXT,TEXT)',
+      'public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)',
+      'public.gcos_platform_audit_list(TEXT,INT)',
+      'public.gcos_tenant_is_active(CHAR(26))',
+      'public.gcos_platform_role_for_user(CHAR(26))',
+      'public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)',
+      'public.gcos_platform_revoke_session(CHAR(64))',
+      'public.gcos_fee_policy_require(TEXT,TEXT)',
+      'public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)',
+      'public.gcos_quote_cancel(CHAR(26),CHAR(26))',
+      'public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))',
+      'public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])',
+      'public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)',
+      'public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))'
+    ]::TEXT[]) AS sig
+  LOOP
+    IF NOT has_function_privilege('gcos_app', r.sig, 'EXECUTE') THEN
+      RAISE EXCEPTION 'FAIL: approved gcos_app EXECUTE missing for %', r.sig
+        USING ERRCODE = '55000';
+    END IF;
+  END LOOP;
+
+  -- Negative per-function ACL proof: each of the 6 explicitly excluded
+  -- functions must NOT expose effective EXECUTE to gcos_app.
+  FOR r IN
+    SELECT unnest(ARRAY[
+      'public.gcos_sync_public_store_index()',
+      'public.gcos_sync_public_website_index()',
+      'public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)',
+      'public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)',
+      'public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))',
+      'public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))'
+    ]::TEXT[]) AS sig
+  LOOP
+    IF has_function_privilege('gcos_app', r.sig, 'EXECUTE') THEN
+      RAISE EXCEPTION 'FAIL: gcos_app EXECUTE must be false for %', r.sig
+        USING ERRCODE = '55000';
+    END IF;
+  END LOOP;
 
   SELECT count(*) INTO v_count

==================== infrastructure/db/postgres_migration_ledger_control.sql ====================
--- BEFORE/infrastructure/db/postgres_migration_ledger_control.sql
+++ AFTER/infrastructure/db/postgres_migration_ledger_control.sql
@@ -20,6 +20,10 @@
 --      resolution records evidence.
 --   5. All functions created here are ordinary INVOKER functions, not
---      SECURITY DEFINER, so they do not alter the 26-function owner matrix
---      under review in 26C.
+--      SECURITY DEFINER, so they do not alter the 27-function owner matrix
+--      finalized in 26E/26G.
+--   6. Execution order is defined solely by step_order: UP ascending, DOWN
+--      descending. step_order is unique per direction. UP order is
+--      0001..0012, 0013_quote_fee(13), 0013_patch(14), 0014a(15),
+--      0014(16), 0015(17); DOWN is the exact reverse. Ties are forbidden.
 --
 -- Execution model (for a future authorized run only):
@@ -47,5 +51,6 @@
   step_order      INTEGER     NOT NULL,
   enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
-  CHECK (migration_key = migration_id || ':' || direction)
+  CHECK (migration_key = migration_id || ':' || direction),
+  UNIQUE (direction, step_order)
 );
 
@@ -284,4 +289,15 @@
      ) THEN
     RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
+      USING ERRCODE = '55000';
+  END IF;
+
+  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
+     AND NOT EXISTS (
+       SELECT 1
+         FROM public.gcos_migration_applied a
+        WHERE a.migration_id = '0009_platform_owner_lifecycle'
+          AND a.direction = 'UP'
+     ) THEN
+    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP to be applied first'
       USING ERRCODE = '55000';
   END IF;
@@ -530,12 +546,14 @@
         ('0012_website_public_index_acl:DOWN', '0012_website_public_index_acl', 'DOWN', 'infrastructure/db/0012_website_public_index_acl.down.sql', 'a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069', 988),
         ('0012_website_public_index_acl:UP', '0012_website_public_index_acl', 'UP', 'infrastructure/db/0012_website_public_index_acl.sql', '4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51', 12),
-        ('0013_quote_access_write.patch:DOWN', '0013_quote_access_write.patch', 'DOWN', 'infrastructure/db/0013_quote_access_write.patch.down.sql', 'a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334', 987),
-        ('0013_quote_access_write.patch:UP', '0013_quote_access_write.patch', 'UP', 'infrastructure/db/0013_quote_access_write.patch.sql', '08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4', 13),
+        ('0013_quote_access_write.patch:DOWN', '0013_quote_access_write.patch', 'DOWN', 'infrastructure/db/0013_quote_access_write.patch.down.sql', 'a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334', 986),
+        ('0013_quote_access_write.patch:UP', '0013_quote_access_write.patch', 'UP', 'infrastructure/db/0013_quote_access_write.patch.sql', '08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4', 14),
         ('0013_quote_fee:DOWN', '0013_quote_fee', 'DOWN', 'infrastructure/db/0013_quote_fee.down.sql', '0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0', 987),
         ('0013_quote_fee:UP', '0013_quote_fee', 'UP', 'infrastructure/db/0013_quote_fee.sql', 'a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb', 13),
-        ('0014_cart:DOWN', '0014_cart', 'DOWN', 'infrastructure/db/0014_cart.down.sql', '16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4', 986),
-        ('0014_cart:UP', '0014_cart', 'UP', 'infrastructure/db/0014_cart.sql', '5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97', 14),
-        ('0014a_cart_guard_fix:UP', '0014a_cart_guard_fix', 'UP', 'infrastructure/db/0014a_cart_guard_fix.sql', 'd53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9', 13),
-        ('0014a_cart_guard_fix:DOWN', '0014a_cart_guard_fix', 'DOWN', 'infrastructure/db/0014a_cart_guard_fix.down.sql', '101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107', 986)
+        ('0014a_cart_guard_fix:UP', '0014a_cart_guard_fix', 'UP', 'infrastructure/db/0014a_cart_guard_fix.sql', 'd53008555c4407aace9dc221ed6486bee95be19ee32877aad3d4004b75d8d4a9', 15),
+        ('0014a_cart_guard_fix:DOWN', '0014a_cart_guard_fix', 'DOWN', 'infrastructure/db/0014a_cart_guard_fix.down.sql', '101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107', 985),
+        ('0014_cart:DOWN', '0014_cart', 'DOWN', 'infrastructure/db/0014_cart.down.sql', '16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4', 984),
+        ('0014_cart:UP', '0014_cart', 'UP', 'infrastructure/db/0014_cart.sql', '5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97', 16),
+        ('0015_security_definer_owner_hardening:DOWN', '0015_security_definer_owner_hardening', 'DOWN', 'infrastructure/db/0015_security_definer_owner_hardening.down.sql', '0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699', 983),
+        ('0015_security_definer_owner_hardening:UP', '0015_security_definer_owner_hardening', 'UP', 'infrastructure/db/0015_security_definer_owner_hardening.sql', '9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7', 17)
       ) AS v(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
   ) LOOP

==================== docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md ====================
--- BEFORE/docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md
+++ AFTER/docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md
@@ -113,5 +113,11 @@
 ```
 
-不得授予 PUBLIC、`gcos_app` 或 `gcos_test_app`。
+### 4.1 三类授权边界（26F-P1-04 澄清）
+
+1. **21 个 `gcos_app EXECUTE` 授权**：由第 3 节 27 函数矩阵正式批准，逐函数列于 `gcos_app=true` 行。#4 `gcos_platform_require(TEXT,TEXT)` 的 `gcos_app EXECUTE=true` 属于这一类，**是已批准权限，不是未批准泄露**。
+2. **两项 Owner 专用嵌套 EXECUTE 授权**：即上表 `gcos_platform_definer_rls` 对 `gcos_platform_require`、以及 `gcos_platform_definer` 对 `gcos_platform_role_permissions` 的授权。这两项是函数内部调用所需，不得授予 PUBLIC 或 `gcos_test_app`；它们也不得被描述为给 `gcos_app` 新增权限。
+3. **支撑函数 `gcos_platform_role_permissions(platform_role_name)` 的独立边界**：该函数为 INVOKER，不计入 27；`PUBLIC=false`、`gcos_test_app=false`、`gcos_app=true`（沿用 0007 基线授权），`gcos_platform_definer=true`（新增 Owner 嵌套授权）。除上述四项外不得扩大。
+
+综上：PUBLIC 与 `gcos_test_app` 对 27 个 SECURITY DEFINER 函数及两项 Owner 专用嵌套授权均为 false；`gcos_app` 的 21 个函数授权与两项 Owner 专用授权相互独立，不得混为一谈。
 
 ---
```

---

## 9. 新增/修改文件 SHA-256

| 文件 | 状态 | 大小 | SHA-256 |
|---|---|---:|---|
| `infrastructure/db/0015_security_definer_owner_hardening.sql` | MODIFIED | 39,780 | `9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7` |
| `infrastructure/db/postgres_security_acceptance.sql` | MODIFIED | 27,357 | `335a98838bfae79e00a032027cf77faf7fa5dd1669222c77fa50fffb54a5ca2f` |
| `infrastructure/db/postgres_migration_ledger_control.sql` | MODIFIED | 26,706 | `1e9f4409a743c5f77eb888338056f6e39c69d96c086cb8904d66bc32958aff2d` |
| `docs/recovery/post-zip-history/26E_27_DEFINER_FINAL_MATRIX_001.md` | MODIFIED | 10,255 | `1cce012d8260453803744ce4bddc12af1e1d1138fbc0af05940045951513464b` |
| `docs/recovery/post-zip-history/26E_REPORT_CORRECTION_001.md` | CREATED | 2,887 | `a12ff7a2ec2b700aedc3e4c4f8a7bff983a6069bb0d3787cd24b9fd859d706e5` |
| `docs/recovery/post-zip-history/26G_SECURITY_REMEDIATION_REPORT.md` | CREATED | 见 26G SHA 清单 | 见 26G SHA 清单 |
| `GCOS_BACKUP_SYSTEM/26G_SECURITY_REMEDIATION_SHA256.csv` | CREATED | 自引用 | 自引用 |

修改前 SHA（临时原件，仅用于 diff，不作为项目文件交付）：

| 文件 | BEFORE SHA |
|---|---|
| 0015 Up | `3355498e90ef04d408a9a1b0c6b109c59e6d730a97dcff3319f86dc246b75d46` |
| G12 | `683c6da00383dc4c843f5a8005533c321efb84ec609ba87ef436f53fd4d9fbd6` |
| 账本 | `0512b2a8b502c7f11ec158715464148b0cc816d87f384f70f67a8c4f0884cf47` |
| 26E 矩阵 | `f723700df24fe667b7342a769afa937ff96db7f73bcccd682f6b6e4e08ed1fec` |

---

## 10. 未解决问题（本轮未验证 / 未授权）

以下事项**不得**因本 PASS 而被视为已完成：

1. PostgreSQL Runtime PASS：未连接数据库，未执行 0015/G12/Migration；
2. 0014a、0014、0015 的实际 Up/Down 执行与回滚行为；
3. G12 29 个 FAIL 断言在运行态的真实结果；
4. T1–T12、Cart/Quote 回归、Cart Repository 数据库验证；
5. `gcos_app` 密码轮换、`APP_DB_PASSWORD` 注入、默认回退移除；
6. `database.module.ts` / `packages/scan-core` 源码修改；
7. CartModule 切换 PostgreSQL Repository；
8. 容器、数据卷、测试数据、旧备份清理；
9. 永久备份：因删除最旧受管备份需另行授权且此前已被拒绝，本轮未执行；
10. 26H 独立只读复核尚未执行。

---

## 11. 后续执行门禁

1. 先完成 26H 独立只读复核，确认本轮修复无新问题；
2. 创始人另行授权数据库连接与 Migration 执行；
3. 按账本 `step_order` 升序执行 UP；任一失败立即停止，不重试、不自动 Down；
4. 0015 Up 成功后再执行 G12；G12 全部断言通过后才允许 G13 应用连接；
5. 密码轮换与 `APP_DB_PASSWORD` 注入完成后，方可使用 `gcos_app` 连接；
6. 全部数据库结果必须有真实命令、退出码与日志证据，禁止以本报告 PASS 代替运行态证据。

---

## 12. 最终状态

**PASS — REMEDIATION FILES COMPLETE / STATIC VERIFICATION PASS**

该状态仅限授权文件修改与静态验证。完成后停止，等待 26H 独立只读复核。
