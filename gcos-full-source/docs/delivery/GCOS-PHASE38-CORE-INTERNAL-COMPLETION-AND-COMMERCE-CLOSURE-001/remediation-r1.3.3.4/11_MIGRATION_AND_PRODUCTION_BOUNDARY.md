# 11 迁移与生产边界

## 历史迁移冻结

本轮未修改 `0072`–`0077` 任何历史迁移文件。Buyer Assertion、Tenant Assertion、配额 definer 最小权限等已交付逻辑均保持原样。

## 新增迁移的必要性

在隔离 PG16 中查询系统目录发现：

```text
ops_ticket|f|f
ops_ticket_reply|f|f
ops_notification|f|f
```

即三张 ops 表未启用/强制 RLS。P1-01 要求普通商户/买家读取迁回普通应用池，且不得只用 SQL `WHERE` 证明隔离，因此新增迁移不可避免。

## 新增文件

- `infrastructure/db/0078_phase38_r1_3_4_ops_ticket_trusted_rls.sql`
- `infrastructure/db/0078_phase38_r1_3_4_ops_ticket_trusted_rls.down.sql`

0078 仅启用 RLS、FORCE RLS 并创建 trusted policy，不创建生产密钥，不修改真实 Provider。

## 隔离演练

原始日志：`evidence/10_migration_0078_up_down_reup.log`

```text
UP_EXIT=0
DOWN_EXIT=0
REUP_EXIT=0
ops_notification|t|t
ops_ticket|t|t
ops_ticket_reply|t|t
3
```

Down 文件明确声明：它仅恢复 0078 前的 catalog 状态，会重新打开普通应用对这些表的访问，不得作为生产回滚使用。

## 生产边界

- 未执行生产数据库迁移。
- 未执行生产部署。
- 未配置生产密钥。
- 未接触真实资金、支付、KYC 或身份 Provider。
- 生产迁移账本仍不能声称已登记 0078。

PRODUCTION_READINESS = NOT_READY
