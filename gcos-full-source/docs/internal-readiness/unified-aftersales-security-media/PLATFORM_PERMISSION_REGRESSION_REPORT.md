# PLATFORM PERMISSION REGRESSION REPORT（DR-MIG-06）

## 1. 缺陷

`infrastructure/db/0050_phase32_feature_flag.sql:47-70` 以 0007 的四角色基线重定义 `public.gcos_platform_role_permissions(platform_role_name)`，仅追加了 `PLATFORM_SRE` 分支，导致：

- 丢失 `0026_commercial_v1_operations.sql:353-380` 的 6 位：`platform:refund:read`、`platform:refund:decide`、`platform:refund:submit`、`platform:refund:resolve`、`platform:ledger:read`、`platform:risk:read`
- 丢失 `0033_phase9_legal_hold_permission.sql:13-42` 的 2 位：`platform:account:legal-hold`、`platform:account:recovery-approve`（OWNER/ADMIN only）
- `0050_phase32_feature_flag.down.sql:33-53` 同样回退到 0007

隔离库实测 0050 态：OWNER=8、ADMIN=7、SUPPORT=6、VIEWER=4、SRE=2；缺失 8 位。

## 2. 修复：`0057_phase_unified_platform_permission_restore.sql`

- 不改 0007/0026/0033/0050 任何文件（冻结聚合哈希保持 `e288d18a…`）。
- 追加 `CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(platform_role_name)`，使用 `CASE p_role::text`（规避同事务枚举字面量可见性问题，与 0050 一致）。
- 权威终态（= 0033 end-state + 0050 SRE 分支）：

| 角色 | 位数 | 关键位 |
| --- | --- | --- |
| `PLATFORM_OWNER` | 16 | 8 基础 + 6 退款/账本/风控 + legal-hold + recovery-approve + role:manage |
| `PLATFORM_ADMIN` | 15 | 同上但**无** `platform:role:manage` |
| `PLATFORM_SUPPORT` | 10 | 6 基础 + refund:read/decide/submit + risk:read；**无** refund:resolve / ledger:read / account:* |
| `PLATFORM_VIEWER` | 7 | 5 只读基础 + refund:read + risk:read |
| `PLATFORM_SRE` | 2 | `platform:dashboard:read` + `platform:role:manage` |
| 其他/NULL | 0 | 空数组 |

- 前置守卫：函数存在；`platform_role_name` 枚举含 `PLATFORM_SRE`（否则 `55000`）。
- Down：`0057_...down.sql` 精确恢复 0050 函数体（`8,6,2` 实测），枚举标签按 PG 规则不删除。

## 3. 隔离验证证据（`evidence/db/unified_0056_0057_verify.log`）

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| P1 角色位数 OWNER/ADMIN/SUPPORT/VIEWER/SRE | `16,15,10,7,2` | `16,15,10,7,2` PASS |
| P2 逐角色成员断言（9 项：含 OWNER 全 8 位、ADMIN 无 role:manage、SUPPORT 无 resolve/legal-hold/ledger、VIEWER 无 refund:decide、SRE 恰好 2 位、NULL 空数组） | `true×9` | `true×9` PASS |
| D1 Down 后 OWNER/SUPPORT/SRE | `8,6,2` | `8,6,2` PASS |
| R4 ReUp 后 OWNER | `16` | `16` PASS |

> 说明：任务书/上一包摘要中曾写 "VIEWER 8 位"，经逐行核对 `0033_phase9_legal_hold_permission.sql:36-40`，VIEWER 实际为 7 项（5 基础读 + refund:read + risk:read）。本迁移严格复现 0033 终态，未擅自加位。

## 4. 三端/路由一致性

- API 权限常量：`apps/api/src/ops/ops.constants.ts` `DISPUTE_READ='platform:order:read'`、`PLATFORM_DECIDE='platform:refund:resolve'`、`AUDIT_READ='platform:audit:read'`。
- 单测：`apps/api/src/ops/ops-task.permissions.test.ts`（6 项）校验任务中心路由装饰器权限位，并解析 0057 SQL 断言各角色对这两位的包含关系：OWNER/ADMIN 可读可裁决；SUPPORT/VIEWER 可读不可裁决；SRE 均无。
- 平台守卫/会话冻结文件未修改；权限集仍由 `gcos_platform_resolve_session` 从数据库角色实时计算。

## 5. 结论

PASS。回归缺陷已在不触碰冻结文件的前提下修复，Up/Down/ReUp 与角色矩阵均在隔离 PG16 实测通过。
