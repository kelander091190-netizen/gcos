# GCOS 第一阶段安全硬化独立源码审查报告

任务编号：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-INDEPENDENT-REVIEW-001`

审查对象：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`

## 1. 最终裁决

```text
FINAL VERDICT: FAIL

SOURCE REVIEW CONCLUSION: FAIL
OFFLINE TEST CONCLUSION: PASS
DATABASE VERIFICATION STATUS: NOT RUN / OUT OF SCOPE
REAL PAYMENT STATUS: NOT RUN / OUT OF SCOPE
```

未选择 `PASS WITH NON-BLOCKING FINDINGS`，原因是发现 IR-001：五个受保护接口把 IP、Principal、Business、Endpoint 拼成单一组合 key，限流守卫只对该组合 key 计数一次；攻击者只需变换任一维度即可获得新 bucket。该缺陷在默认 `TRUST_PROXY=false` 配置下即可被利用，属于目标安全控制的可绕过问题，而非仅配置风险。

IR-002 为条件性高危：只有显式启用 `TRUST_PROXY` 时才可利用 `X-Forwarded-For` 最左值伪造绕过 IP 维度；默认配置不触发，但生产反向代理场景常见，必须在修复或确认代理拓扑前保持阻断。

## 2. 授权边界核对

```text
SOURCE MODIFIED: NO
CONFIG MODIFIED: NO
OLD ZIP USED: NO
POSTGRES CONNECTION: NO
REDIS CONNECTION: NO
SQL / MIGRATION / ALTER ROLE: NO
CREDENTIAL READ OR CHANGE: NO
CREDGEN RESUME / T-08 / PUBLICATION: NO
REAL PAYMENT / PROVIDER: NO
BACKUP OR EVIDENCE DELETION: NO
FINDINGS SELF-REPAIRED: NO
```

审查目录：`docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_HARDENING_INDEPENDENT_REVIEW_001/`。

## 3. 关键发现摘要

| Finding ID | 严重程度 | Blocking | 摘要 | 可绕过 | 创始人决策 |
|---|---|---|---|---|---|
| IR-001 | HIGH | YES | 多维限流使用单一组合 key，变换 email/business 即重置计数 | YES | YES |
| IR-002 | HIGH | CONDITIONAL | TRUST_PROXY 启用时直接取 XFF 最左值，忽略 hop 数 | YES（启用时） | NO（需确认拓扑） |
| IR-003 | MEDIUM | NO | 订单创建无条件写 `is_mock_payment=TRUE` | NO | YES |
| IR-004 | MEDIUM | NO | 公开订单 query/download-url 未限流 | NO | NO |
| IR-005 | MEDIUM | NO | clearCookie 未复用 sessionCookieSecurity | NO | NO |
| IR-006 | LOW | NO | 会话过期/吊销不清除浏览器 Cookie | NO | NO |
| IR-007 | MEDIUM | NO | 测试只覆盖工具函数，未验证路由挂载和 Set-Cookie | NO | NO |
| IR-008 | LOW | NO | 集成测试未设置 MOCK_PAYMENT_ENABLED=true | NO | NO |
| IR-009 | INFO | NO | test/testing 被归类 development-like | N/A | YES |
| IR-010 | MEDIUM | NO | 共享 Redis key 可能误伤 NAT 后正常用户 | NO | YES |
| IR-011 | LOW | NO | 无盐 SHA-256 key 摘要可被字典反推 | NO | NO |
| IR-012 | MEDIUM | NO | 代理头测试固化最左值行为 | NO | NO |
| IR-013 | MEDIUM | NO | Redis 异常到 Guard 的端到端 fail-closed 未测 | NO | NO |
| IR-014 | LOW | NO | TRUST_PROXY 边界值测试不足 | NO | NO |
| IR-015 | MEDIUM | NO | 未测维度轮换绕过，且现有测试掩盖 IR-001 | NO | NO |

逐项证据、触发条件、影响范围、修复建议见 `SECURITY_FINDINGS.csv`。

## 4. A. Mock 支付安全结论

### 已验证覆盖

- `apps/api/src/common/deployment-environment.ts:51-74` 把缺失、空、非法 NODE_ENV 分类为 `unknown`，并拒绝 Mock。
- `MOCK_PAYMENT_ENABLED` 经 trim/lowercase 后必须严格等于 `true`；缺失、`false`、`yes`、空字符串均拒绝。
- `order.service.ts:374-379` 在 `resolveAccess()` 之前调用 `mockPaymentAllowed()`；源码中唯一将订单置为 `paid` 的 `UPDATE` 位于门禁之后，未发现直接绕过门禁置 paid 的路径。
- `.env.example:8-10` 默认 `MOCK_PAYMENT_ENABLED=false`，并说明仅 development-like 显式开启。

### 关键缺口

IR-003：`order.service.ts:310-318,342` 对所有环境创建的订单无条件写入 `is_mock_payment=TRUE`，返回值也写死 `true`。这不绕过支付门禁，但使生产订单被标记为模拟支付，并可能在真实支付接入前造成“可下单不可支付”和数据语义失真。是否需要创始人决策：**是**。

## 5. B. Session Cookie 安全结论

### 已验证覆盖

- 全 `apps/api/src` 搜索仅两处设置 Cookie：
  - `auth.controller.ts:20-24`；
  - `platform-auth.controller.ts:21-25`。
- 两处均使用 `...sessionCookieSecurity()`，生产、预生产、unknown 环境 `secure: true`；`httpOnly: true`、`sameSite: 'lax'` 保持不变。
- 未发现 refresh token 端点或其他 Cookie 设置点。
- 商户与平台 Cookie 名称隔离：`gcos_session` / `gcos_platform_session`，对应守卫各自读取。

### 缺口

- IR-005：`clearCookie()` 只传 `{ path: '/' }`，未复用 `sessionCookieSecurity()`，退出属性与设置属性不一致。正常 HTTPS 部署下服务端已 revoke 会话，不构成账户接管，但存在传输配置异常时的浏览器残留风险和未来属性漂移风险。
- IR-006：会话过期/吊销由守卫拒绝请求，但不清浏览器 Cookie；服务端安全有效，生命周期表现不一致。
- IR-007：没有 HTTP 层测试断言真实 `Set-Cookie` 属性。

## 6. C. API 限流结论

### 已验证覆盖

五类目标接口均真实挂载，且 `failClosed: true`：

| 接口 | 证据 |
|---|---|
| auth-register | `auth.controller.ts:27-35` |
| auth-login | `auth.controller.ts:47-55` |
| platform-login | `platform-auth.controller.ts:28-36` |
| public-order-create | `public-order.controller.ts:43-51` |
| public-order-pay | `public-order.controller.ts:57-65` |

其他已验证点：

- `RateLimitModule` 在 `app.module.ts:22` 全局注册。
- `redis-rate-limit.store.ts:14-25` 在单次 `eval` 内执行 `INCR` / `PEXPIRE` / `PTTL`，Lua 原子性有源码和 mock 单测证据。
- `rate-limit.guard.ts:39-48` 在 store 异常且 `failClosed=true` 时抛 `ServiceUnavailableException`，未发现 fail-open 分支。
- 原始 IP、邮箱、订单号、slug 未进入 Redis key，仅经 SHA-256 摘要；测试 `rate-limit.test.ts:84-98` 断言无原始值。
- 超限返回 429 + `AUTH_RATE_LIMITED` + `Retry-After`；`AllExceptionsFilter` 会解析 JSON 字符串并输出统一错误信封。

### 阻断性缺口 IR-001

`rate-limit-rule.ts:75-96` 构造单一组合 key：

```ts
const components: string[] = [rule.name];
for (const dimension of rule.dimensions) {
  // ip:${digest(...)} / principal:${digest(email)} / endpoint:${rule.name} / business:${digest(...)}
}
return `rl:${components.join(':')}`;
```

`rate-limit.guard.ts:37-40` 只对该 key 调用一次 `consume()`。这使多维度成为 AND 组合，而不是分别限流：

- auth-login：固定密码、轮换 email → 每个邮箱都是新 key，密码喷洒不受 5/15min 限制。
- platform-login：同样可轮换 email。
- public-order-create：轮换 `storeSlug` / `productId` → 每个业务值 new bucket。
- public-order-pay：轮换 `orderNo` → 每个订单 new bucket。

这是默认配置下可利用的绕过，故源码审查结论为 `FAIL`。

### 条件性高危 IR-002

`rate-limit-rule.ts:23-44` 中 `trustProxySetting()` 解析 `true` 或数字 hop，但 `resolveClientIp()` 只判断是否启用，然后直接取 `X-Forwarded-For` 最左值，未使用 hop 数，也未使用 Express 在 `trust proxy` 下计算好的 `req.ip`。当生产启用 `TRUST_PROXY=true/n` 且代理不清除客户端 XFF 时，攻击者可伪造最左值绕过多 IP 限流。

默认 `TRUST_PROXY=false`（`main.ts:18`、`.env.example:27`）不可利用，因此标为 CONDITIONAL，但修复前不得把“IP 维度正确实现”写成 PASS。

## 7. D. 配置与兼容性结论

- `config.ts:28-30` 对缺失 NODE_ENV 默认 `unknown`，与统一环境分类一致，未发现默认回退 development 的路径。
- `deployment-environment.ts` 与既有 `config.nodeEnv` 无循环依赖；`RateLimitModule` 为全局模块，guard 由 provider 注入，未见启动顺序冲突。
- `test` / `testing` 被归类 development-like（IR-009），对外 QA 环境若使用这两个值将获得开发安全档；需创始人确认环境分级策略。
- 未发现生产环境通过源码路径误启用真实支付 Provider；Mock 支付调用点唯一，但订单标记语义问题见 IR-003。

## 8. E. 测试充分性结论

离线执行结果：

```text
TARGETED TESTS: PASS
Test Files 2 passed (2)
Tests 23 passed (23)
TYPECHECK: PASS (exit code 0)
```

但这些通过项只覆盖：

- 环境分类工具函数；
- 限流 key 构造、guard 的 mock store 行为、Redis Lua 字符串与畸形响应；
- 类型检查。

未覆盖：

- 真实路由挂载与装饰器回归（IR-007）；
- 真实 `Set-Cookie` 响应头（IR-007）；
- 生产/unknown 环境下 pay 路由 403（IR-007）；
- XFF 伪造和数字 hop（IR-012）；
- Redis 网络异常经真实 store 到 guard 的链路（IR-013）；
- 维度轮换绕过与共享 key 冲突（IR-001、IR-010、IR-015）；
- 真实 PostgreSQL、Redis、支付 Provider（全部 NOT RUN / OUT OF SCOPE）。

因此离线测试结论是 `PASS`，但不能用来推翻源码审查的 `FAIL`。

## 9. 路线图与创始人决策

需创始人决策项：

1. IR-001：是否接受把限流语义从 AND 组合 key 改为每维度独立 bucket（OR 语义），以及新阈值。
2. IR-003：真实支付接入前，生产是否允许创建 `is_mock_payment` 订单，或应直接阻断下单。
3. IR-009：`test` / `testing` 是否继续归类 development-like。
4. IR-010：共享出口 IP 场景的维度与阈值取舍。

无需创始人决策但必须修复或接受风险的技术项：IR-002、IR-004、IR-005、IR-007、IR-008、IR-011、IR-012、IR-013、IR-014、IR-015。

## 10. 证据索引

```text
INDEPENDENT_REVIEW_REPORT.md
SECURITY_FINDINGS.csv
ROUTE_COVERAGE_MATRIX.csv
TEST_COVERAGE_MATRIX.csv
SOURCE_SHA256_MANIFEST.txt
REVIEW_SCOPE_AND_LIMITATIONS.md
SHA256SUMS.txt

evidence/REVIEW_SCOPE.json
evidence/SOURCE_BASELINE_SHA256.txt
evidence/BASELINE_CROSSCHECK.txt
evidence/ROUTE_STATIC_SCAN.txt
evidence/OFFLINE_TARGETED_TESTS.log
evidence/OFFLINE_TYPECHECK.log
evidence/OFFLINE_COMMANDS_STATUS.txt
```

## 11. 停止条件

本轮独立完成审查并生成报告与证据后停止。不自行修复任何发现，不执行数据库验证、Redis 连接、Migration、真实支付或凭证发布，等待创始人下一阶段授权。
