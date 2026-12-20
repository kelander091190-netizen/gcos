# 05 — QuotaExpiryWorker 十项回归

## 1. 测试文件

`apps/api/src/unified/phase38-r1-3-1-quota-expiry-worker-regression.integration.test.ts`，10 项真实 NestJS + PG16 回归测试。

R1.3 已建立 `QuotaExpiryWorker` 的 5 项接线测试；R1.3.1 补足任务书要求的十项回归，且每项检查数据库最终状态。

## 2. 模块装配

```ts
async function buildModule(platformOverride: Pool = platformPool): Promise<QuotaExpiryWorkerService> {
  moduleRef = await Test.createTestingModule({
    providers: [
      QuotaExpiryWorkerService,
      DatabaseQuotaRepository,
      { provide: DATABASE_POOL, useValue: appPool },
      { provide: PLATFORM_DATABASE_POOL, useValue: platformOverride },
    ],
  }).compile();
  await moduleRef.init();
  return moduleRef.get(QuotaExpiryWorkerService);
}
```

## 3. 10 项用例与结果

| # | 用例 | 结果 |
|---|---|---|
| 01 | 显式 DI token 解析 repository/worker 与生命周期 | PASS |
| 02 | 过期池解析为平台数据库角色 | PASS |
| 03 | 过期 RESERVED reservation 被清理 | PASS |
| 04 | 新 RESERVED reservation 不过期 | PASS |
| 05 | CONFIRMED reservation 从不过期 | PASS |
| 06 | RELEASED/EXPIRED 终态保持不变 | PASS |
| 07 | 活跃媒体 distribution 保护过期 reservation | PASS |
| 08 | 并发 sweep 不对同一行重复过期 | PASS |
| 09 | `gcos_app` 无全局 expire EXECUTE，无法运行 sweep | PASS |
| 10 | sweep 失败被记录错误日志且不崩溃 worker | PASS |

结果：`Test Files 1 passed (1)` / `Tests 10 passed (10)`

## 4. 关键排障

用例 10 初版用 `vi.spyOn(platformPool, 'query').mockRejectedValueOnce(...)` 注入失败，在测试设置阶段即触发异常；且 `runOnce()` 不捕获错误，错误由 `tick()` 捕获并记录。改为显式 broken pool override 并调用私有 `tick()`：

```ts
const brokenPool = {
  query: vi.fn(() => Promise.reject(new Error('simulated sweep failure'))),
  end: vi.fn().mockResolvedValue(undefined),
} as unknown as Pool;
const worker = await buildModule(brokenPool);
await (worker as unknown as { tick(): Promise<void> }).tick();
expect(error).toHaveBeenCalledWith(
  expect.stringContaining('QuotaExpiryWorker sweep FAILED'),
);
```

## 5. 证据

- `evidence/quota_expiry_worker_10point.log`：10/10 PASS。
- `evidence/p1_regression_r1_1_r1_2_r1_3.log`：含 R1.3 `phase38-r1-3-quota-expiry-worker.integration.test.ts` 5/5 PASS。
