# 04 — 真实业务动作前置拦截

## 1. 结论

**BUSINESS_ACTION_ENFORCEMENT：PASS**  
**COMMERCIAL_READINESS：PASS_WITH_GAPS**（真实支付仍为内部模拟，见 05 与 13）

R1.1 把配额检查从“业务写入后再观察”改成“业务写入前数据库级预留”，并保证业务写入、确认、用量 append 处于同一事务语义内。

## 2. 执行链

统一执行器：`apps/api/src/unified/metered-business-executor.ts`

```text
Reserve → Execute → Confirm
Reserve → Execute Failed → Release
```

具体流程：

1. `quotas.reserveOn()` 在调用方事务内预留配额。
2. 预留失败直接返回配额不足，不执行业务写入。
3. 成功则执行 `work(client, reservation)`，即真实业务持久化。
4. 业务成功后 `dbQuota.confirmOn()` 确认预留。
5. 同事务 append `usage_event`。
6. 任意步骤失败时 `releaseOn()` 释放预留，不写 usage。
7. DB 失败抛错，不降级为内存允许。

## 3. 服务端权威 basis

`apps/api/src/unified/db-quota-enforcement.service.ts` 从以下来源计算权威 basis：

- `SubscriptionService.get()`
- `quotaPeriod()`
- `computeAuthoritativeQuota()`
- `ENTITLED_STATES`

输出：

- `quotaLimit`
- `planId`
- `subscriptionId`
- `billingPeriod`
- `periodStart`
- `periodEnd`
- `usable`

这些信息不从商户 DTO 读取。套餐不存在、停用、版本不兼容或订阅状态非 entitled 时 fail closed。

## 4. 文件动作

`FileService.createUploadIntent()`：

- 在 `file_object` 插入前预留 `FILE_STORED`。
- 配额不足时不会创建 upload intent。
- 仍保留原 `FileQuotaService` 容量/滥用 gate，两个 gate 叠加，不互相替代。

`FileService.confirmUpload()`：

- 成功持久化后确认预留并写入用量。
- 安全扫描失败或确认失败走 release。

## 5. 媒体动作

`MediaDistributionsService.queue()`：

- DRAFT → QUEUED 前完成配额预留。
- metric 由服务端 `content_type` 推导。
- 预留失败时不会 QUEUED，也不会进入 worker。

`DistributionWorker.finalize()`：

- `SUCCEEDED` 是真实发布成功提交点。
- 同事务调用 `gcos_meter_and_confirm()`。
- 计量失败抛错，事务回滚，避免业务成功但计量丢失。

## 6. 设计取舍

- 没有选择“先做业务，再补记用量”，因为会产生不可补偿的超额窗口。
- 没有选择进程内 Map 作为 fallback，因为它无法跨实例。
- 没有把 CMS 内存演示服务接为计量入口，因为那不是真实业务事实。
- 没有在客户端 DTO 中开放 metric / quantity / tenantId，避免伪造。

## 7. 验证

- 配额不足阻止动作：`phase38-r1-1-real-module.integration.test.ts` case 07。
- 配额足够成功并确认：case 08。
- 多实例并发不超额：case 09。
- 不同租户隔离：case 10。
- 业务失败 release 且不计量：case 05。
- 成功业务事实重放不重复计量：case 06。

证据：`evidence/real_module_integration*.log`、`evidence/db_quota_concurrency*.log`。
