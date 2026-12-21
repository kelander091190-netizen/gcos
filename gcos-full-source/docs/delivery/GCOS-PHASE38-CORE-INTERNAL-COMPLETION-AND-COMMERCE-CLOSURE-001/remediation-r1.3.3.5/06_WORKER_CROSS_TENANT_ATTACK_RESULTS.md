# 06 Worker 跨租户攻击结果

证据：`evidence/03` WP-07～WP-11、`evidence/04` WI-02～WI-05。隔离 PG16 真实执行。

| 攻击向量 | 用例 | 期望 | 实测 |
|---|---|---|---|
| 普通 app 伪造 `app.tenant_id` 读其他租户 quota_reservation | WP-07 | 无签名 assertion → 0 行 | 0 行，PASS |
| 普通 app 伪造 `app.platform_ops_scope=1` + actor 提权 | WP-08 | definer 仍拒绝 quota_expire | 抛异常，PASS |
| 连接池连接 A 设置事务级 GUC，连接 B 读取 | WP-09 | B 看不到 A 的值，A ROLLBACK 后复位 | 隔离成立，PASS |
| 平台池伪造 tenant GUC 读租户业务表 | WP-10 | 无表级 SELECT → permission denied | 拒绝，PASS |
| stale owner + 旧 generation 完成 outbox 任务 | WI-02 | FENCED，状态/owner 不变 | FENCED，PASS |
| 已完成任务重复 completion | WI-03 | FENCED，状态保持 SENT | FENCED，PASS |

## 结论

- 所有跨租户/伪造身份/重放攻击均被数据库层（RLS + definer CAS + 表级授权）拒绝。
- 事务级 GUC（`set_config(..., true)`）确保连接池复用时上下文不串扰。
- 平台角色与商户角色权限边界分明：平台角色不能读租户业务表，普通角色不能调平台 definer。

## 与已有能力的关系

本轮攻击测试针对 Worker 运行时身份（P1-01），与 R1.3.3.4 的全局 RLS 25 项攻击（identity boundary）互补，不重复。全局 RLS 回归本轮重跑通过（evidence/07）。
