# gcos_app 权限报告

## 1. 数据库与 schema

| 权限 | 当前值 | 结论 |
|---|---|---|
| CONNECT | True | VERIFIED |
| TEMPORARY | True | VERIFIED |
| public USAGE | True | VERIFIED |
| public CREATE | False | VERIFIED |

[VERIFIED] 数据库 `gcos_mvp05_s2_test` 的 owner 是 gcos_test_app，不是 gcos_app；应用角色只具备 CONNECT/TEMPORARY 与 public USAGE，未获 public CREATE。

## 2. Cart 表权限

| 表 | SELECT | INSERT | UPDATE | DELETE | TRUNCATE | REFERENCES | TRIGGER | 历史 DML 授权 | 结论 |
|---|---|---|---|---|---|---|---|---|---|
| cart | True | True | True | True | False | False | False | SELECT/INSERT/UPDATE/DELETE | VERIFIED |
| cart_item | True | True | True | True | False | False | False | SELECT/INSERT/UPDATE/DELETE | VERIFIED |

[VERIFIED] `gcos_app` 对 public.cart 与 public.cart_item 恰好具备 SELECT/INSERT/UPDATE/DELETE，未具备 TRUNCATE/REFERENCES/TRIGGER；与 C_STEP_16_RESULT.json 和 C_POST_CART_OBJECTS.stdout.txt 一致。

## 3. 序列权限

[VERIFIED] public schema 中序列数量 0；因此 gcos_app 的 public 序列权限行数 0。

[INFERRED] 0014 SQL 的 Cart ID 为 CHAR(26) 且默认值仅用于 status/version/created_at/updated_at，没有 nextval 依赖；Cart 持久化不需要序列权限。

## 4. 角色属性与成员关系

| 角色 | superuser | bypassrls | canlogin | rolconnlimit | validuntil_is_null | 结论 |
|---|---|---|---|---|---|---|
| gcos_app | False | False | True | -1 | True | VERIFIED |
| gcos_test_admin | True | True | True | -1 | True | VERIFIED |

[VERIFIED] GCOS 角色成员关系查询返回 0 行；未发现 gcos_app 通过成员关系取得 BYPASSRLS 或 owner 权限。

[VERIFIED] 上述属性与 `C_STEP_17_RESULT.json` 中 gcos_app 的非超级用户、非 BYPASSRLS 属性一致。

[NOT TESTED] 本轮未执行真实 `gcos_app` 独立认证；权限来自 catalog 断言，不构成 E13 关闭证据。
