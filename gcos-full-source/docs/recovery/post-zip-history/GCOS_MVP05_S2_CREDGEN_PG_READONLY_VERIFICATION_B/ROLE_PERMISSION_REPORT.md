# 角色权限报告

- 任务：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B`
- 查询范围：`pg_roles`、`pg_database`、`information_schema.role_table_grants`、`pg_stat_activity`、`pg_auth_members`（只连接 `pg_roles`）
- 严禁项：`pg_authid`、`rolpassword`、认证 verifier、口令哈希 —— 均未查询

## 1. `gcos_app` 角色属性（Q03）

```text
oid=16390
rolname=gcos_app
rolsuper=false
rolinherit=true
rolcreaterole=false
rolcreatedb=false
rolcanlogin=true
rolreplication=false
rolbypassrls=false
rolconnlimit=-1
rolvaliduntil=NULL
validuntil_is_null=true
```

判定：与冻结设计一致的角色属性为可登录、非超级用户、非 BYPASSRLS、无有效期限制。角色属性 PASS。

## 2. 库与 schema 权限（Q04）

```text
has_database_privilege('gcos_app','gcos_mvp05_s2_test','CONNECT') = true
has_database_privilege('gcos_app','gcos_mvp05_s2_test','TEMPORARY') = true
has_schema_privilege('gcos_app','public','USAGE') = true
```

判定：PASS。

## 3. 连接额度 R-44（Q06）

```text
rolname=gcos_app
rolconnlimit=-1
current_connections=0
has_at_least_one_free=true
```

判定：R-44 PASS。未占用连接额度，不需要提权或改权限。

## 4. 表权限摘要（Q09）

- `gcos_app` 在 public schema 的表级授权记录共 96 条。
- `public_website_index`：仅 SELECT，无 INSERT/UPDATE/DELETE；符合 0012 的冻结要求。
- `public_store_index`：SELECT/INSERT/UPDATE/DELETE；0006 原始授权与 0015 Owner 矩阵均保留该设计，不判为违规。
- 未发现 `gcos_app` 对 `public_website_index` 的直接写权限。

## 5. 角色成员关系（Q08）

当前查询返回 0 行。结合 0015 的冻结断言，结论为：`gcos_app` 不拥有五个 Owner 角色的成员关系；应用/测试/管理员没有 Owner 成员关系。判定 PASS。

## 6. 汇总

```text
ROLE/PERMISSION STATUS: PASS
VERIFIER QUERY: NOT PERFORMED
PRIVILEGE CHANGE: NONE
ROLE CHANGE: NONE
```

本轮没有执行 GRANT、REVOKE、ALTER ROLE 或任何权限修改。
