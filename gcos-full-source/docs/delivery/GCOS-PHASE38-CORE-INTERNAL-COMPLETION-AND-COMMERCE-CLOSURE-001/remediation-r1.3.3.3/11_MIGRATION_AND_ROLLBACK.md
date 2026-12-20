# R1.3.3.3 — 迁移与回滚

## 1. 历史迁移冻结

0072–0077 本轮**未修改**，字节与 R1.3.3.2 交付一致。
本轮无新增数据库迁移——fail-closed 修复是纯应用层（ops-context.ts + 测试），
数据库端 0077 已足够 fail closed（无签名→`gcos_trusted_buyer_id()` 返回 NULL）。
应用层修复无法解决的问题不存在，故不新增迁移（符合任务书"新增迁移必须先证明显有必要"）。

## 2. 真实 PG16 状态（本轮目录查询）

`evidence/rls_catalog_r1_3_3_3.log`（真实系统目录）：
- rls_tables = 124，force_rls_tables = 124
- policies = 131
- trusted_tenant_policies = 116，trusted_buyer_policies = 2
- raw_user_policies = 0，raw_platform_policies = 0
- secdef_functions = 132
- app_bypassrls = false

全量策略清单 `evidence/rls_policy_full_inventory_r1_3_3_3.txt`（135 行，含
USING/WITH CHECK 表达式，来自 `pg_get_expr()`）。

## 3. Up/Down/Re-Up 演练

R1.3.3.2 的 `0077` Up/安全 Down/Re-Up 已在上一轮演练 PASS；本轮在 `gcos_r1_3_3_2_pg16_test`
库上重跑买家攻击测试（14/14）与既有安全回归，确认 0077 状态稳定。
R1.3.3.1 的 `pg16_migration_drill.log` 记录 0073→0074→0075→0076 Up/Down/Re-Up status=PASS。

**Down 安全声明**：0076 Down 会重开伪造 GUC 路径、0077 Down 会回到裸 `app.user_id`
买家分支——均**仅限隔离测试环境**，不可用于生产回滚（诚实披露，未伪装成安全回滚）。

## 4. 迁移账本状态

`verify-migration-ledger.mjs` 校验 PASS（历史口径），但权威账本仅覆盖至 0042；
0073/0074/0075/0076/0077 均未登记（沿用既有约定，Phase B 账本更新未授权）。
不将未登记迁移写成生产已登记。

## 5. 生产边界

未执行任何生产数据库迁移；仅使用隔离 PG16 容器。
生产密钥（`GCOS_TENANT_ASSERTION_SECRET` + `GCOS_BUYER_ASSERTION_SECRET`）与轮换未配置 →
`PRODUCTION_READINESS = NOT_READY`。
