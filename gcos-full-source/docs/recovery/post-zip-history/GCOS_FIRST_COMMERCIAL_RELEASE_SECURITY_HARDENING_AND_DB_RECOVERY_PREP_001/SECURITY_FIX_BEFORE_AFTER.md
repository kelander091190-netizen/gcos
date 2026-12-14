# 安全问题修复前后说明

任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`

## 0. 总览

| 编号 | 安全问题 | 本轮动作 | 结果 | 验证状态 |
|---|---|---|---|---|
| S-01 | Mock 支付默认开启 | 修复 | Fail Closed | PASS |
| S-02 | Session Cookie 非生产即非 Secure | 修复 | Fail Closed | PASS |
| S-03 | 认证/下单/支付入口无限流 | 修复 | Redis Lua 原子限流，关键入口 failClosed | PASS |
| S-04 | 密码重置接口限流 | 未发现接口 | 不适用，不做假实现 | SKIPPED |
| S-05 | DB 配置独立复核三项非阻塞发现 | 未修改解析契约 | 纳入下一阶段注入门禁 | NOT FIXED / BY DESIGN |
| S-06 | 订单重复提交 | 仅设计 | 未改业务逻辑、未建 Migration | DESIGN ONLY |
| S-07 | `gcos_app` 真实认证 | 仅准备 | 未连接数据库 | NOT RUN |

## 1. S-01 Mock 支付 Fail Closed

### 修复前

`apps/api/src/config.ts`（修改前基线）：

```ts
nodeEnv: requireEnv('NODE_ENV', 'development'),
```

`apps/api/src/order/order.service.ts`（修改前基线）：

```ts
function mockPaymentAllowed(): boolean {
  const env = (process.env.NODE_ENV ?? 'development').toLowerCase();
  if (env === 'production') return false;
  return (process.env.MOCK_PAYMENT_ENABLED ?? 'true').toLowerCase() !== 'false';
}
```

风险：

- `NODE_ENV` 缺失被当作 `development`；
- `MOCK_PAYMENT_ENABLED` 缺失被当作允许；
- `staging` / `preproduction` / 非法值均可能允许 Mock 支付。

### 修复后

新增 `apps/api/src/common/deployment-environment.ts`：

```ts
export function resolveDeploymentEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): DeploymentEnvironment {
  const raw = normalizeEnvironmentValue(env[NODE_ENV_KEY]);
  if (raw === undefined) return 'unknown';
  if (DEVELOPMENT_ENVIRONMENTS.has(raw)) return 'development';
  if (PRODUCTION_ENVIRONMENTS.has(raw)) return 'production';
  if (PREPRODUCTION_ENVIRONMENTS.has(raw)) return 'preproduction';
  return 'unknown';
}

export function mockPaymentAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (resolveDeploymentEnvironment(env) !== 'development') return false;
  const flag = normalizeEnvironmentValue(env[MOCK_PAYMENT_ENABLED_ENV_KEY]);
  return flag === 'true';
}
```

`config.ts`：

```ts
// Security-sensitive callers must use resolveDeploymentEnvironment().
// `unknown` prevents generic startup code from silently behaving as dev.
nodeEnv: requireEnv('NODE_ENV', 'unknown'),
```

`order.service.ts` 删除本地默认函数，改为：

```ts
import { mockPaymentAllowed } from '../common/deployment-environment';
```

### 行为矩阵

| `NODE_ENV` | `MOCK_PAYMENT_ENABLED` | 结果 |
|---|---|---|
| 缺失 / 空 / 非法 | 任意 | 拒绝 |
| `production` / `prod` | 任意 | 拒绝 |
| `staging` / `preprod` | 任意 | 拒绝 |
| `development` / `dev` / `local` / `test` | 缺失 / `false` / 非法 | 拒绝 |
| `development` / `dev` / `local` / `test` | `true` | 允许 |

未修改真实支付 Provider 能力；`MOCK_PAYMENT_ENABLED` 只影响 Mock 支付门禁。

### 验证

- `apps/api/src/common/deployment-environment.test.ts`：12/12 PASS；
- 静态断言：本地默认函数不存在、统一入口被导入、非法环境归类 unknown；
- 结果：PASS。

## 2. S-02 Session Cookie 安全配置

### 修复前

`auth.controller.ts:16-25` 与 `platform-auth.controller.ts:17-26`：

```ts
const isProd = process.env.NODE_ENV === 'production';
res.cookie(SESSION_COOKIE, token, {
  httpOnly: true,
  secure: isProd,
  sameSite: 'lax',
  path: '/',
  maxAge: COOKIE_MAX_AGE,
});
```

风险：`NODE_ENV=staging`、`preproduction`、缺失或拼错时，`secure=false`，Session Cookie 可通过明文 HTTP 传输。

### 修复后

统一入口 `sessionCookieSecurity()`：

```ts
export function sessionCookieSecurity(
  env: NodeJS.ProcessEnv = process.env,
): SessionCookieSecurity {
  return {
    httpOnly: true,
    secure: resolveDeploymentEnvironment(env) !== 'development',
    sameSite: 'lax',
  };
}
```

两处调用改为：

```ts
res.cookie(SESSION_COOKIE, token, {
  ...sessionCookieSecurity(),
  path: '/',
  maxAge: COOKIE_MAX_AGE,
});
```

平台 Cookie 同样改用 `...sessionCookieSecurity()`。

### 行为

- `httpOnly: true` 与 `sameSite: 'lax'` 保持不变；
- 只有明确 development-like 环境才 `secure: false`；
- production / preproduction / unknown 一律 `secure: true`。

### 验证

- 部署环境单测包含 Cookie Secure 断言；
- 静态断言确认两个控制器不再存在 `process.env.NODE_ENV === 'production'`；
- 结果：PASS。

## 3. S-03 API 限流

### 修复前

- 依赖中已有 `ioredis`，但没有 `@nestjs/throttler`、`rate-limiter-flexible`、`express-rate-limit`；
- 无全局限流 guard / middleware；
- 登录、注册、平台登录、公开下单、公开支付均无速率限制。

### 修复后

新增基础设施：

```text
apps/api/src/common/rate-limit/rate-limit-rule.ts
apps/api/src/common/rate-limit/rate-limit-store.ts
apps/api/src/common/rate-limit/rate-limit-tokens.ts
apps/api/src/common/rate-limit/redis-rate-limit.store.ts
apps/api/src/common/rate-limit/rate-limit.guard.ts
apps/api/src/common/rate-limit/rate-limit.module.ts
apps/api/src/common/rate-limit/rate-limit.test.ts
```

Redis Lua 原子脚本：

```lua
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = ARGV[1]
end
return { current, ttl }
```

保护入口：

| 入口 | 规则名 | 限制 | 窗口 | 维度 | failClosed |
|---|---|---:|---|---|---|
| `POST /auth/register` | `auth-register` | 10 | 1h | ip + principal + endpoint | true |
| `POST /auth/login` | `auth-login` | 5 | 15min | ip + principal + endpoint | true |
| `POST /platform/auth/login` | `platform-login` | 5 | 15min | ip + principal + endpoint | true |
| `POST /public/orders` | `public-order-create` | 20 | 5min | ip + business + endpoint | true |
| `POST /public/orders/:orderNo/pay` | `public-order-pay` | 10 | 5min | ip + business + endpoint | true |

安全属性：

- 复用现有 `ioredis`，未新增依赖；
- `lazyConnect: true`、`enableOfflineQueue: false`；
- 原始 IP、邮箱、订单号、slug 不进入 Redis key，仅使用 SHA-256 摘要；
- `TRUST_PROXY` 默认不信任代理头，必须显式配置；
- 存储不可用时受保护入口返回 503 `RATE_LIMIT_UNAVAILABLE`；
- 超限时返回 429 `AUTH_RATE_LIMITED` 与 `Retry-After`；
- `apiError()` 不输出原始请求数据。

### 验证

- 定向安全单测：23/23 PASS（部署环境 12 + 限流 11）；
- 静态断言：5 个入口均存在 `failClosed: true`；
- 结果：PASS。

## 4. S-04 密码重置接口

检索受保护控制器未发现密码重置 / forgot-password 接口。未创建占位接口或假限流。

结果：SKIPPED — NOT APPLICABLE。

## 5. S-05 DB 配置非阻塞发现

独立复核发现三项：

1. 进程 `APP_DB_PASSWORD` 与旧 `APP_PASSWORD` 同时存在时不抛错；
2. env-file 两键同时存在时不抛错，规范键优先；
3. env-file 格式错误行被跳过。

本轮未修改解析契约，因为任务只要求核对证据并准备认证恢复方案。下一阶段方案改为显式注入 `APP_DB_PASSWORD`，禁止依赖旧别名或隐式回退。

结果：NOT FIXED / BY DESIGN；风险已转入 `DB_AUTH_RECOVERY_PREPARATION.md` 的门禁。

## 6. S-06 订单幂等

本轮未修改订单创建业务逻辑，未创建或执行 Migration。完整设计、约束分析和 Migration 决策建议见 `ORDER_IDEMPOTENCY_DESIGN.md`。

结果：DESIGN ONLY；真实并发与重放 NOT TESTED。

## 7. S-07 `gcos_app` 认证

本轮未连接 PostgreSQL、未执行认证、未查询 verifier、未改角色口令。准备方案见 `DB_AUTH_RECOVERY_PREPARATION.md`。

结果：NOT RUN；E13 仍 UNKNOWN。
