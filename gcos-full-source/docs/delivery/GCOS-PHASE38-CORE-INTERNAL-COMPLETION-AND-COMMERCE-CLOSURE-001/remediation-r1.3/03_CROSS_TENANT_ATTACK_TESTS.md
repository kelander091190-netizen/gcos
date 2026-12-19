# 03 — 跨租户与角色攻击测试

测试文件：`apps/api/src/unified/phase38-r1-3-database-permission-attack.integration.test.ts`

结果：`Tests 13 passed (13)`，见 `evidence/db_permission_attack.log`。

## 1. 真实性

- 使用隔离 PG16 实例的真实登录角色，不使用 HTTP 403 或 mock 角色。
- 使用独立 `Pool` 分别以 `migadmin`、`gcos_app`、`gcos_platform_app` 连接。
- 断言 SQLSTATE、返回 JSON、reservation 状态、`usage_event` 数量、RLS 可见性与对象权限。

## 2. 覆盖项

| # | 场景 | 期望 |
|---|---|---|
| 01 | definer owner / EXECUTE 边界 | owner 与授权收敛，RLS GUC 分支为 0 |
| 02 | `gcos_app` 计量其他租户 | `42501 QUOTA_TENANT_CONTEXT_MISMATCH`，无 usage |
| 03 | `gcos_app` 伪造平台 GUC 执行全局过期 | 数据库层 `permission denied`，状态不变 |
| 04 | tenant A 读取 tenant B reservation | FORCE RLS 下 0 行 |
| 05 | `gcos_app` 直接 UPDATE reservation | `42501`，状态不变 |
| 06 | `gcos_app` 同租户匹配 context 释放 | 成功且幂等 |
| 07 | `gcos_app` mismatched context 释放 | `42501 QUOTA_TENANT_CONTEXT_MISMATCH` |
| 08 | 平台角色过期陈旧 RESERVED | 只清理目标行，保留 CONFIRMED/active media |
| 09 | 平台角色不能过期 CONFIRMED | 状态保持 CONFIRMED |
| 10 | 平台角色不能过期 UNKNOWN_RESULT 关联行 | 状态保持 |
| 11 | 平台角色跨租户 meter | 成功，证明平台角色边界与 app 角色不同 |
| 12 | `gcos_app` 不能 `SET ROLE` 到高权限角色 | 拒绝 |
| 13 | 非预期登录角色调用 definer 函数 | 拒绝 |

## 3. 说明

第 03 项期望从函数内抛出 `QUOTA_EXPIRE_FORBIDDEN` 改为接受更强拒绝 `permission denied for function`：0073 已撤销 `gcos_app` 的 EXECUTE，因此 PostgreSQL 在函数入口即拒绝，不会进入函数体。这是更强的安全边界，不是降级。
