# 租户隔离报告

## 结论

```text
TENANT ISOLATION RUNTIME TEST: NOT TESTED
STATUS: BLOCKED — gcos_app AUTHENTICATION FAILED
```

本轮没有任何以 `gcos_app` 身份执行的租户隔离测试。

## 未执行项

| 验收项 | 状态 | 原因 |
|---|---|---|
| 跨租户读取拒绝 | `NOT TESTED` | 应用认证失败 |
| 跨租户写入拒绝 | `NOT TESTED` | 应用认证失败 |
| 未授权访问拒绝 | `NOT TESTED` | 应用认证失败 |
| RLS FORCE 运行时生效 | `NOT TESTED` | 应用认证失败 |
| `app.tenant_id` 事务内绑定 | `NOT TESTED` | 应用认证失败 |

## 已有证据边界

上一轮结构只读复核已 `VERIFIED`：两表 ENABLE RLS + FORCE RLS，策略为 ALL/public，`gcos_app` 为 NOSUPERUSER/NOBYPASSRLS。该证据只覆盖静态结构与权限，不构成本轮运行时租户隔离 PASS。

## 禁止推断

不得把以下材料写成运行时隔离通过：

- 管理角色查询结果；
- 静态策略定义；
- 历史 CART-T11 结果；
- Fake Pool 单元测试；
- 静态源码审查。
