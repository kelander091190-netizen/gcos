# RLS 与安全边界报告

- 任务：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B`
- 查询：Q07 `pg_class` + `pg_namespace`，检查 public schema 全部普通/分区表的 `relrowsecurity` 与 `relforcerowsecurity`
- 本轮未修改任何 RLS 策略、表权限、角色权限或数据库对象

## 1. 检查口径

冻结 G12 验收（`postgres_security_acceptance.sql` §RLS）要求 13 张隔离表同时启用 RLS 与 FORCE ROW LEVEL SECURITY：

```text
tenant, store, product, customer_order, order_item,
delivery_entitlement, quote, quote_order_binding, fee_line,
cart, cart_item, website, website_publish
```

并要求公开索引表 `public_store_index`、`public_website_index` 不得启用 RLS。

## 2. 当前结果

共检查 public schema 表 33 张。

13 张必需隔离表当前均为：

```text
rowsecurity=true
forcerowsecurity=true
```

公开索引表当前为：

```text
public_store_index: rowsecurity=false, forcerowsecurity=false
public_website_index: rowsecurity=false, forcerowsecurity=false
```

其余表中，`app_session`、`app_user`、`approved_currency`、`fee_policy_global`、`fee_policy_region`、`order_access`、`platform_audit_log`、`platform_role`、`platform_session`、`quote_access`、`scan_result` 等未启用 RLS/FORCE；这些表不在 G12 的 13 张强制隔离表清单内，本轮不据此判 FAIL。

## 3. 安全边界判定

```text
RLS/FORCE STATUS: PASS
PUBLIC INDEX RLS: ABSENT AS REQUIRED
RLS POLICY MODIFICATION: NONE
TABLE PRIVILEGE MODIFICATION: NONE
```

## 4. 能力边界

本项证明的是系统目录中的 RLS/FORCE 开关状态，不等同于逐策略行为测试；策略内容、租户变量上下文与运行态隔离效果不在本任务授权范围内。
