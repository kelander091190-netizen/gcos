# 04 — 媒体 Worker 真实 NestJS Module 集成

## 1. 测试文件

`apps/api/src/media/phase38-r1-3-1-media-nestjs-module.integration.test.ts`，12 项真实 NestJS 模块集成测试。

与 R1.3 的关键区别：R1.3 虽实例化真实 Worker 类，但仍手动 `new` 对象装配；R1.3.1 使用真实 NestJS `TestingModule` 容器 + 真实 `MediaModule`/`UnifiedModule` 装配，验证容器解析依赖与业务调用。

## 2. 模块装配

```ts
const built = await Test.createTestingModule({
  imports: [R131TestDbModule, MediaModule, UnifiedModule],
})
  .overrideProvider(PLATFORM_DATABASE_POOL)
  .useValue(platformPool)
  .compile();
await built.init();
worker = built.get(MediaDistributionWorker);
bridge = built.get(BusinessMeteringBridge);
adapter = built.get(MockChannelAdapter);
```

- `R131TestDbModule`：全局测试模块，提供 `DATABASE_POOL`（`gcos_app`）与 `RATE_LIMIT_STORE`（`InMemoryRateLimitStore`）。
- `PLATFORM_DATABASE_POOL`：覆盖为 `gcos_platform_app` 平台池。
- `MediaModule`、`UnifiedModule`：真实生产模块，非测试替身。
- `MockChannelAdapter`：真实 provider 适配器（mock/sandbox），通过 `mockAdapter.publishReliable()` 预置 provider 状态。

## 3. 12 项用例与结果

| # | 用例 | 结果 |
|---|---|---|
| 01 | 容器解析真实 MediaModule/UnifiedModule providers | PASS |
| 02 | 发布成功并确认恰好一条 VIDEO_PUBLISH usage | PASS |
| 03 | 重复 finalize 不对已完成行重复 claim/meter | PASS |
| 04 | 可重试失败保持 RETRY_WAIT 且保留 reservation | PASS |
| 05 | 终态失败进入 DEAD_LETTER 并释放 reservation | PASS |
| 06 | provider 未知结果保留 reservation 不计量 | PASS |
| 07 | 重复对账已发布记录仅确认一次 | PASS |
| 08 | 人工 FAILED（用户取消）释放且不计量 | PASS |
| 09 | 两个并发模块 Worker 同 key 仅计量一次 | PASS |
| 10 | 租户隔离分发不认领他人租户 distribution | PASS |
| 11 | reservation 缺失 fail closed，恢复 reservation 后可继续 | PASS |
| 12 | 新建 NestJS 模块恢复过期 in-flight distribution | PASS |

结果：`Test Files 1 passed (1)` / `Tests 12 passed (12)`

## 4. 依赖装配修复

真实模块测试暴露 vitest/esbuild 下按类型注入 metadata 丢失问题：容器创建的 Worker 中 `ChannelAdapterRegistry.mock` 为 undefined，导致 `PROVIDER_UNSUPPORTED`。已增加显式注入：

- `channel-adapter.registry.ts`：`constructor(@Inject(MockChannelAdapter) private readonly mock: MockChannelAdapter) {}`
- `business-metering.bridge.ts`、`distribution.worker.ts`：可选依赖补 `@Inject(...)` token。

均为 DI metadata 修复，无业务逻辑变化。

## 5. 对账终态说明

对账用例数据库持久状态为 `SUCCEEDED`（`media_distribution_status_check` 不含 `RECONCILED`），Worker 返回结果为 `RECONCILED`；重复对账返回 `SKIPPED`。测试据此断言：

```ts
expect(first.status).toBe('RECONCILED');
expect(second.status).toBe('SKIPPED');
expect(await distributionStatus(s.id)).toBe('SUCCEEDED');
```

## 6. 证据

- `evidence/media_nestjs_module_integration.log`：12/12 PASS。
