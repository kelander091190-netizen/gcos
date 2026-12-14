# 模块 A：商品分类策略初始化与管理

## 发现

`product_category_policy` 由迁移 0030 建立（113 表基线中实际存在），但迁移**没有任何种子行**；`OrderService` 的公开目录查询与该表的 INNER JOIN 使新库的公开商品目录为空。这是 Phase25 P25-DEF-02 的真实根因。

## 修复

- 新增 `apps/api/src/platform/category-policy.service.ts`：
  - `ensureDefaults()` 在 `OnModuleInit` 中执行，`INSERT ... ON CONFLICT (category_code) DO NOTHING`，幂等且不覆盖管理员已有修改；
  - 默认策略：`digital=allowed`、`design_service=allowed`、`physical=review_required`、`restricted=restricted`、`prohibited=prohibited`，版本 `P26-DEFAULT-1`；
  - `list()/get()` 只读查询；`update()` 只通过审计 DEFINER 函数写入，缺函数时 403 fail-closed，不直接改表。
- `PlatformModule` / `PlatformController` 新增：
  - `GET /platform/category-policies`（`platform:product:read`）
  - `GET /platform/category-policies/:code`
  - `POST /platform/category-policies/:code`（`platform:merchant:suspend`，写操作）
- 建议迁移 `0047_phase26_category_policy_admin_PROPOSED_NOT_EXECUTED.sql` 定义了 `gcos_category_policy_set`，包含权限校验、状态校验、更新与 `platform_audit_log` 追加写。**未执行、未放入 `infrastructure/db`、未改迁移账本。**

## 验证

`category-policy.service.test.ts` 在隔离 PG16 实测：

```text
ensureDefaults() 二次调用返回 0（幂等）
list() 返回全部 5 个默认分类
update() 在审计函数不存在时 403 PLATFORM_FORBIDDEN
```

公开目录行为由 `OrderService` 原有 INNER JOIN 语义保证：策略缺失/禁用/未准入均 fail-closed；商品不会因初始化自动上架。

API 运行时证据（`API_RUNTIME_EVIDENCE.json`）：平台登录 201；`GET /platform/category-policies` 200 返回 5 条策略，其中 Phase25 既有夹具行 `digital=P25-FIXTURE-1` **未被覆盖**，其余 4 条由正式初始化写入；`GET /.../digital` 200；`POST /.../digital` 在审计函数未安装时 403 `PLATFORM_FORBIDDEN`（fail-closed，无未审计写入）。

## 判定

```text
CATEGORY_POLICY_INITIALIZATION  VERIFIED_COMPLETE（应用启动幂等初始化，真实 PG 验证）
CATEGORY_POLICY_ADMIN_API       PARTIAL（只读 API 完成；写 API 代码完成但审计函数需授权迁移）
```
