# 04 — 服务端权威配额与业务拦截

## 结论

**QUOTA_ENFORCEMENT：PASS（进程内并发保证）**

权威配额只从服务端状态产生：套餐目录 → 订阅快照 → usageLimits → 可信用量 → 服务端判断。客户端无法提交权威 `quotaLimit`。

## 权威结果字段

`AuthoritativeQuota` 包含：

- `metric`
- `quotaLimit`
- `used`
- `remaining`
- `usagePercent`
- `quotaStatus`
- `periodStart`
- `periodEnd`
- `planId`
- `subscriptionId`
- `source: 'SERVER_AUTHORITATIVE'`
- `mode: 'INTERNAL_SIMULATION'`

状态支持 `OK`、`WARNING`、`EXCEEDED`、`UNAVAILABLE`。沿用既有 0.8 warning 阈值，没有创造新收费规则。

## 改造点

1. 新增 `authoritative-quota.ts`
   - `quotaPeriod()` 从订阅 `billingPeriodKey` 或订阅有效期派生周期，客户端不能选择周期。
   - `computeAuthoritativeQuota()` 仅从 `PlanSnapshot.usageLimits` 读取限额。
   - `QuotaReservationLedger` 提供 reserve / release 与进程内互斥。
2. 新增 `QuotaEnforcementService`
   - `check()` 返回只读权威判断。
   - `assertAndReserve()` 在业务动作前做 check + reserve。
   - `execute()` 包裹 reserve → 业务动作 → confirm/release。
   - `reserveUpload()` / `confirmUpload()` 服务文件上传成功链路。
3. `UsageController` 的既有 `quota()` 保留为诊断接口；服务端权威读走 `/merchant/usage/quota` 与内部权威接口，不接受客户端 limit。
4. `InternalSaasController` 在真实业务动作发生前调用 `assertAndReserve()`，成功后确认计量，失败则释放。

## 并发处理

`QuotaReservationLedger.runExclusive()` 对 `tenantId + metric + periodStart` 串行化 check + reserve，防止多个并发请求同时通过近上限检查。失败路径在 `finally` 中释放预留。

边界：当前 ledger 是**单 Node 进程内**保证。多实例部署必须改为数据库锁 / 数据库事务级预留；本轮不把它宣称成分布式数据库级保证。

## 验收证据

- `evidence/phase38-r1-e2e.log`
  - 04 伪造 usageLimit 被忽略：PASS
  - 16 超额业务动作被 403 拒绝：PASS
  - 17 六个并发请求只有两个通过且 used=2：PASS
  - 19 客户端 `limit=999999` 被忽略：PASS
- `evidence/pg16_integration.log`：真实 PG16 中权威配额读取到订阅快照限额与可信用量：PASS
