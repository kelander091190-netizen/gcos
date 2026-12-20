# R1.3.3.3 — PG16 安全测试结果

## 1. 测试环境

- 容器：`gcos-r1-3-1-pg16`（PostgreSQL 16.6），端口 55436
- 测试库：`gcos_r1_3_3_2_pg16_test`（0077 迁移已应用）
- 执行角色：真实 `migadmin` / `gcos_app` / `gcos_platform_app`
- 所有测试为真实 PG16 连接，无 Mock 替代

## 2. Tenant 身份安全（任务书第十节）

基于 R1.3.3 / R1.3.3.1 已通过的 24+25 项攻击测试，本轮在 0077 库上回归：
- 跨租户 SELECT/INSERT/UPDATE/DELETE → 不可见 / 0 行
- Assertion 过期 / 错误签名 / Membership 不匹配 → `gcos_trusted_tenant_id()` 返回 NULL
- 连接池复用 / 事务回滚 → 无残留上下文
- 证据：`evidence/buyer_assertion_regression_r1_3_3_3.log` 及 R1.3.3.1 的
  `final_pg16_security_tests.log`（33/33）、`attack_r1_3_3_1_full.log`（25/25）

## 3. Buyer 身份安全（14/14 PASS）

`evidence/buyer_assertion_regression_r1_3_3_3.log`：`Tests 14 passed (14)`。
覆盖任务书要求的跨买家争议/证据读取、无 Assertion、过期、错误签名、伪造 buyerRef、
合法买家自身访问、平台受控访问、连接复用、回滚清理等 BUY-001..014。

## 4. 平台身份安全

`evidence/platform_pool_authorization_nestjs.log`（5/5 PASS）真实 NestJS TestingModule
验证平台池授权边界；R1.3.3.2 修复的 BUY-014（普通 gcos_app 伪造平台 GUC 冒充平台）在
14/14 攻击中已覆盖。RLS 目录实测 `raw_platform_policies = 0`。

## 5. RLS 系统目录（真实查询）

`evidence/rls_catalog_r1_3_3_3.log`：

| 指标 | 值 |
|---|---|
| RLS 表 / FORCE RLS 表 | 124 / 124 |
| 策略总数 | 131 |
| trusted tenant 策略 | 116 |
| trusted buyer 策略 | 2 |
| raw `app.user_id` 策略 | 0 |
| raw 平台 GUC 策略 | 0 |
| SECURITY DEFINER 函数 | 132 |
| gcos_app BYPASSRLS | false |

`evidence/rls_policy_full_inventory_r1_3_3_3.txt`：135 行全量策略清单（USING/WITH CHECK）。

## 6. 基础设施事件说明（诚实记录）

首次 API 全量测试运行时，PG16 容器 `gcos-r1-3-1-pg16`（55436）与 `gcos-r1-pg16`（55434）
在测试期间处于 Exited 状态，导致 PG16 集成测试 `ECONNREFUSED`。这是**测试基础设施问题**，
与本轮代码修复无关（定向 PG16 测试在容器运行时 14/14、5/5、33/33 均 PASS）。
已重启全部相关容器并验证连通后重跑 API 全量测试，见 `10_ENGINEERING_REGRESSION.md`。

## 7. Gate

**TENANT_IDENTITY_GATE = PASS**、**BUYER_IDENTITY_GATE = PASS**、
**PLATFORM_IDENTITY_GATE = PASS**、**GLOBAL_RLS_GATE = PASS**
