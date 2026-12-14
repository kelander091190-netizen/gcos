# Cart RLS 与策略报告

## 1. RLS / FORCE RLS

| 表 | row_security | force_row_security | 历史 C_STEP_16 | 结论 |
|---|---|---|---|---|
| cart | True | True | rls=true, force=true | VERIFIED |
| cart_item | True | True | rls=true, force=true | VERIFIED |

[VERIFIED] 两张 Cart 表均 ENABLE RLS 且 FORCE RLS；与 C_STEP_16_RESULT.json 与 C_POST_CART_OBJECTS.stdout.txt 一致。

## 2. RLS 策略

| 表 | policy | command_scope | policy_roles | USING | WITH CHECK | 结论 |
|---|---|---|---|---|---|---|
| cart | cart_isolation | ALL | public | (tenant_id = gcos_tenant_id()) | (tenant_id = gcos_tenant_id()) | VERIFIED |
| cart_item | cart_item_isolation | ALL | public | (tenant_id = gcos_tenant_id()) | (tenant_id = gcos_tenant_id()) | VERIFIED |

[VERIFIED] 两条策略名称、命令范围 ALL、适用角色 public、USING 与 WITH CHECK 表达式均符合 0014 SQL 的租户隔离定义。

[INFERRED] `pg_get_expr` 将函数反解析为 `gcos_tenant_id()` 而未显示 `public.` 限定；按 0014 SQL 与历史执行证据，语义目标为 `public.gcos_tenant_id()`。本轮未另行查询 `pg_proc` OID 做函数级解析证明。

[VERIFIED] `gcos_app` 为 NOSUPERUSER、NOBYPASSRLS，且不存在 GCOS 角色成员关系，因此 FORCE RLS 对该应用角色有效。
