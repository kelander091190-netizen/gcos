# P0-A-R2 隔离与依赖边界报告

- 任务编号：`GCOS-POST-E-P0-A-R2-RUNTIME-SECURITY-VERIFICATION-001`

## 1. 结论

```text
ISOLATION_DESIGN: PASS
NO_PRODUCTION_DB_CONNECTION: PASS
NO_PRODUCTION_REDIS_CONNECTION: PASS
NO_REAL_PROVIDER: PASS
NO_REAL_FUNDS: PASS
NO_MIGRATION_OR_SQL: PASS
NO_DIST_OVERWRITE: PASS
FULL_NEST_BOOTSTRAP: BLOCKED
```

隔离边界本身满足任务要求；未连接生产 DB/Redis/Provider，未执行 Migration/SQL，未接触真实资金，未覆盖当前 dist。完整 NestJS 启动被当前源码/编译产物中的 DI 缺陷阻断，且与隔离桩无关。

## 2. 启动依赖分析

### 2.1 数据库

`apps/api/dist/db/database.module.js` 在 DI 工厂中调用 `loadRuntimeDatabaseConfig()` 并创建 `pg.Pool`。所需环境变量包括：

```text
GCOS_DB_PROFILE
APP_DB_USER
APP_DB_PASSWORD
POSTGRES_HOST
POSTGRES_PORT
POSTGRES_DB
```

`pg.Pool` 构造本身不立即连接；但完整应用默认会创建真实 Pool。本任务为避免任何 DB 连接，在隔离预加载中替换 `pg` 为不联网 FakePool。

未连接现有业务数据库，未创建隔离数据库，未执行 Migration 或 SQL。

### 2.2 Redis

`RateLimitModule` 使用 `ioredis`，显式 `lazyConnect: true`，不在导入时打开 socket。

`ScanQueueService` 使用 BullMQ `Queue`，其内部 Redis 连接不是 lazyConnect。源码：

```ts
new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? '6379'),
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
});
```

因此完整默认启动会尝试 Redis 连接。为遵守隔离要求，本任务在预加载中替换 `ioredis` 与 `bullmq`，未启动任何真实队列或 Worker。

### 2.3 MinIO / S3

`MinioModule` 只构造 AWS SDK `S3Client`，启动时未发现网络访问；仍使用 dummy 配置，未连接真实对象存储。

### 2.4 Provider

未设置真实 Provider 配置；未调用任何 Provider API；未验证真实 Provider 权威证据。P0-04 仍关闭状态为 NO。

## 3. 隔离启动配置

实际使用：

```text
working directory: apps/api
entry: node dist/main.js
API_PORT: 43901
GCOS_DB_PROFILE: development
POSTGRES_HOST: 127.0.0.1
POSTGRES_PORT: 65432
POSTGRES_DB: gcos_r2_noop
APP_DB_USER: gcos_app
APP_DB_PASSWORD: <isolated dummy value>
RATE_LIMIT_KEY_SECRET: <isolated dummy value>
REDIS_HOST: 127.0.0.1
REDIS_PORT: 6399
```

隔离预加载脚本：

```text
docs/security/p0-a-resolve-unknown-containment/evidence/P0_A_R2_ISOLATED_BOOTSTRAP_PROBE.js
SHA-256: 000f5aa7c1ba179b5e4d012e0de6f278f910f58e0c2e5a7755718c4309ee17ab
```

只替换：

```text
pg
ioredis
bullmq
```

不替换、不修改：

```text
apps/api/dist
NestJS DI token/provider 注册
RefundService
FailClosedUnknownRecoveryEvidenceAdapter
OrderBindingUnknownRecoveryAdapter
```

## 4. 未授权动作核查

| 禁止项 | 本任务状态 |
|---|---|
| 修改源码或测试 | NO |
| 重新构建或覆盖 dist | NO |
| 新增或执行 Migration | NO |
| 执行 SQL | NO |
| 修改 RLS / 角色 / GRANT / DEFINER | NO |
| 连接真实 Provider | NO |
| 触碰真实资金 | NO |
| 修改生产配置或部署 | NO |
| 删除历史 dist 或备份 | NO |
| 启动 P0-B/C/D | NO |
| 授权 F/G/H | NO |

## 5. 实际阻断

隔离启动后 NestJS 报错：

```text
Nest can't resolve dependencies of the PaymentInternalController (?, PAYMENT_RECOVERY_WORKER)
```

根因证据：

```js
__metadata("design:paramtypes", [Function, Function])
```

第一参数 `PaymentIntakeService` 是 type-only import，运行时 DI token 变为 `Function`。这使完整应用无法进入可验证的运行态。该问题不是隔离桩造成，本任务未修复。

## 6. 运行后清理状态

- 隔离端口 `43901`：未监听。
- `dist/main.js` 进程：0 个。
- 未创建任何数据库、队列、迁移或资金记录。
- 未覆盖或删除任何 dist / 历史产物 / 备份。
