# 05 — QuotaExpiryWorker 真实 NestJS 接线

测试文件：`apps/api/src/unified/phase38-r1-3-quota-expiry-worker.integration.test.ts`

结果：`Tests 5 passed (5)`，见 `evidence/quota_expiry_worker.log`。

## 1. 实际接线修复

`QuotaExpiryWorkerService` 原构造函数：

```ts
@Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
@Optional() private readonly repo?: DatabaseQuotaRepository,
```

在 vitest/esbuild 不生成 `design:paramtypes` 的运行方式下，repo 可能为 `undefined`，Worker 静默失效。R1.3 改为显式 token：

```ts
@Inject(DatabaseQuotaRepository) private readonly repo: DatabaseQuotaRepository,
@Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
```

typecheck 随后发现 required 参数不能跟在 optional 参数后，因此调整为 repo-first，并同步更新测试中的直接实例化调用。

## 2. 平台池

`DatabaseQuotaRepository` 新增 `PLATFORM_DATABASE_POOL`：

```ts
constructor(
  @Optional() @Inject(DATABASE_POOL) private readonly pool?: Pool,
  @Optional() @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool?: Pool,
) {}
```

`expireStale()` 优先使用 `platformPool`，避免以 `gcos_app` 调用平台级过期函数。

`QuotaExpiryWorkerService` 使用：

```ts
if (!this.pool || !this.repo.hasExpiryPool()) return;
```

## 3. 覆盖项

| # | 场景 | 断言 |
|---|---|---|
| 01 | NestJS DI token | 显式 provider 解析，repo/pool 非 undefined |
| 02 | 生命周期 | onModuleInit 启动 timer，onModuleDestroy 清理 |
| 03 | 真实 timer sweep | 真实 PG16 中陈旧 RESERVED 被过期 |
| 04 | 并发 sweep | 多 Worker 不重复过期同一行 |
| 05 | 失败日志 | 结构化错误日志，不崩溃 |

未使用 InMemory 仓库替代 PASS 路径；唯一的失败用例使用 synthetic failing repo 验证错误日志。

## 4. 结论

Worker 在真实 NestJS 模块、真实 PG16、真实平台角色下正确运行；显式 DI 消除了 fail-open 风险。
