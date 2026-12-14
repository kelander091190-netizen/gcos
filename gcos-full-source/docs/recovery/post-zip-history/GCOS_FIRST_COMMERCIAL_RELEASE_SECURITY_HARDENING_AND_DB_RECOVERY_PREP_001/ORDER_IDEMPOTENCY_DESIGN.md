# 订单幂等缺口：设计、约束分析与 Migration 决策建议

任务：`GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001`

> 本文件只提交设计与测试设计。本轮未创建、未修改、未执行任何 Migration；未连接数据库，未执行 SQL。

## 1. 结论摘要

| 项目 | 结论 | 状态 |
|---|---|---|
| 当前公开单商品订单创建是否具备业务幂等 | 否 | VERIFIED |
| 三次写入是否在同一数据库事务 | 是 | VERIFIED |
| 现有唯一约束是否能防止重复提交 | 否；约束均落在新生成 ID / order_no / token 上 | VERIFIED |
| `x-request-id` 是否可作为幂等键 | 否；只用于追踪与错误回显 | VERIFIED |
| 本轮新增限流是否去重 | 否；仅计数，不改变幂等语义 | VERIFIED |
| 商业发布前是否建议补持久化幂等 | 是 | FOUNDER DECISION REQUIRED |
| 本轮是否创建/执行 Migration | 否 | VERIFIED |
| 真实数据库并发与重放测试 | 未执行 | NOT TESTED |

**建议**：不要在未裁决前复用 `x-request-id` 充当幂等键，也不要把 Redis 去重当作订单去重。若要求“同请求必只生成一笔订单”，应采用数据库唯一约束；推荐新增 Migration，但须由创始人单独授权。

## 2. 现有创建路径证据

### 2.1 入口与 DTO

- `apps/api/src/order/public-order.controller.ts:43-55`：
  - `POST /public/orders` 接收 `CreateOrderDto`；
  - 本轮新增 `RateLimitGuard` 与 `public-order-create` 规则（20 次 / 5 分钟）；
  - 直接调用 `this.orders.createOrder(dto)`；未传入 `requestId`，也未传入幂等键。
- `apps/api/src/order/order.dto.ts:14-32`：
  - `CreateOrderDto` 只有 `storeSlug`、`productId`、`buyerEmail`；
  - 没有 `idempotencyKey`、`requestHash` 或等价字段。
- `apps/api/src/common/request-id.middleware.ts:14-22`：
  - `x-request-id` 入站存在且长度 ≤128 时原样采用，否则生成 UUID；
  - 写入 `req.requestId` 与响应头，仅用于关联追踪；
  - `OrderService.createOrder()` 不读取该值。

### 2.2 事务与写入

`apps/api/src/order/order.service.ts:222-347`：

1. 客户端邮箱规范化与校验（223-228）；
2. 从 `public_store_index` 解析 `tenant_id` / `store_id`（230-237）；
3. 检查商户 active（239-246）；
4. 进入 `withTenant(this.pool, { tenantId }, ...)`（250）；
5. 在事务内重新检查 store、product、file 与服务端价格快照（252-301）；
6. 生成全新 `orderId`、`itemId`、`orderNo`、`token`、`tokenHash`（303-307）；
7. 同一事务内执行三次 INSERT：
   - `customer_order`（310-318）；
   - `order_item`（319-326）；
   - `order_access`（329-333）；
8. 返回 `CreatedOrderView`，其中 `access_token` 为一次性明文，不持久化（335-345）。

事务原子性 VERIFIED：三次 INSERT 位于同一 `withTenant` 回调，任一失败应回滚。但**并发或重试的两次请求各自进入独立事务**，没有共享幂等键或行锁，因此会生成两笔订单。

### 2.3 现有唯一约束

`infrastructure/db/0006_orders_delivery.sql`：

| 行号 | 对象 | 约束 | 对幂等的作用 |
|---|---|---|---|
| 86-89 | `customer_order` | `id` PK；`order_no TEXT NOT NULL UNIQUE` | 防重复编号，不防同业务请求重复建单 |
| 104 | `customer_order` | `UNIQUE (id, tenant_id)` | 防 ID 跨租户冲突，不防重复建单 |
| 130-131 | `order_item` | `id` PK；`UNIQUE (id, tenant_id)` | 同上 |
| 143 | `order_item` | `UNIQUE (order_id)` | 保证一单一 item，不防两单 |
| 169 | `delivery_entitlement` | `order_id UNIQUE` | 支付/交付幂等，不是创建幂等 |
| 205-207 | `order_access` | `token_hash` PK；`order_no UNIQUE` | 防凭据/订单号重复，不防重复建单 |

以上均为 VERIFIED（来源为冻结 SQL 源码；未连接数据库核验运行态结构）。

### 2.4 可参照先例：Quote 幂等

`infrastructure/db/0013_quote_fee.sql:133-135`：

```sql
CONSTRAINT quote_id_tenant_uq UNIQUE (id, tenant_id),
CONSTRAINT quote_idem_uq UNIQUE (tenant_id, idempotency_key),
CONSTRAINT quote_consumed_order_uq UNIQUE (consumed_order_id),
```

`apps/api/src/quote/quote.service.ts:125-132, 178-224` 采用：

- 客户端显式 `idempotencyKey`；
- `request_hash` 比较，同键同内容重放、同键不同内容 409；
- `ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`；
- 重放不返回新明文 token。

这是本任务推荐方案的既有架构先例；但订单路径当前未接入 Quote，不能自动套用。

## 3. 重复提交风险窗口

1. 浏览器双击 / 网络重试：同一 `CreateOrderDto` 两次到达 `createOrder()`；
2. 两次请求均在 `withTenant` 前通过公开 store 检查；
3. 每次各自生成新的 `orderNo` 与 `tokenHash`；
4. 两个事务分别提交，产生两笔 `customer_order` 与两条 `order_access`；
5. 限流（20/5min）只能降低频率，不保证去重；
6. `x-request-id` 在两次重试中可能相同，但未被业务层使用；即便使用，也只是进程内字符串，没有唯一约束支撑。

风险等级：高（直接产生重复订单、重复付款请求入口与重复凭据）。

## 4. 方案比较

### 方案 A：进程内 Map 去重

- 优点：无需 Migration；实现快。
- 致命缺陷：多实例不共享；重启丢失；内存无事务保证；无法重放原 token。
- 判定：**不建议**，不得作为商业幂等。

### 方案 B：Redis SETNX 去重

- 优点：跨实例；复用现有 Redis。
- 缺陷：Redis 不是订单事实源；TTL 后重复提交仍可建单；Redis 丢失/故障与 DB 提交之间无原子性；若缓存响应则会新增明文 token 副本类别。
- 判定：可作为限流/前置降噪，**不可作为订单幂等**。

### 方案 C：复用 Quote 幂等键

- 做法：要求下单前先创建 Quote，并把 `quote_id` / `idempotency_key` 带入订单创建；利用 `quote_consumed_order_uq` 与 `quote_order_binding` 保证一次 Quote 只绑定一个订单。
- 优点：无需新增 Migration；沿用 0013 已验证的幂等先例。
- 缺陷：改变当前公开单商品下单契约；需要把 Cart/Quote/Checkout 串入购买主线，超出本轮授权；从 Cart 直接下单的旧接口仍需处理。
- 判定：**架构上可行，但需创始人决定是否作为商业主路径**。

### 方案 D：订单表新增持久化幂等约束（推荐）

- 新增列：`customer_order.idempotency_key`、`customer_order.request_hash`；
- 新增唯一约束：`UNIQUE (tenant_id, idempotency_key)`；
- 创建时 `ON CONFLICT DO NOTHING`，冲突后读取既有订单并比较 `request_hash`；
- 同键同内容：返回既有 `order_no` / 状态 / `replayed=true`，**不返回新 token**；
- 同键不同内容：409 `ORDER_IDEMPOTENCY_CONFLICT`；
- 不存储明文 token，不扩大秘密暴露面。

判定：商业级最稳妥，但**必须新增 Migration**，本轮仅建议。

## 5. Migration 决策建议（本轮不实施）

建议编号：`0016_order_idempotency`（编号需与冻结 Migration 台账最终确认；不得自行占用）。

建议对象：

1. `ALTER TABLE customer_order ADD COLUMN idempotency_key TEXT`；
2. `ALTER TABLE customer_order ADD COLUMN request_hash CHAR(64)`；
3. `ALTER TABLE customer_order ADD CONSTRAINT customer_order_idem_uq UNIQUE (tenant_id, idempotency_key)`；
4. 可选：`CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{16,128}$')`；
5. Down：删除约束与两列；
6. 更新冻结账本、SHA registry、G12/结构验收 SQL、恢复抽样；
7. 新增 `CreateOrderDto.idempotencyKey` 与 `OrderService.createOrder()` 冲突处理。

约束细节须创始人裁决：

- 旧数据 `idempotency_key` 允许 NULL；唯一约束对 NULL 不冲突；
- `request_hash` 应覆盖 `tenant_id`、`storeSlug`、`productId`、`buyerEmail` 与服务端价格快照中的稳定字段；不得包含 token；
- 重放时是否返回访问凭据：建议**不返回**，保持“token 仅显示一次”的安全属性；
- 幂等键 TTL：数据库约束本身不宜过期；若业务需要窗口化，应由专用表/分区策略另行设计。

**本轮状态**：MIGRATION NOT CREATED / NOT EXECUTED；FOUNDER DECISION REQUIRED。

## 6. 不连接数据库的测试设计

以下测试均为设计稿，状态 `NOT TESTED`（本轮未新增测试代码、未执行）。

| # | 测试名 | 输入 | 断言 | 类型 |
|---|---|---|---|---|
| ID-01 | `accepts valid idempotency key format` | 合法 16-128 字符 key | DTO 校验通过 | 离线单元 |
| ID-02 | `rejects short and malformed idempotency keys` | 短 key / 非法字符 | 400 / VALIDATION_ERROR | 离线单元 |
| ID-03 | `request hash is stable for normalized input` | 同 buyerEmail 大小写不同 | hash 相同 | 离线单元 |
| ID-04 | `request hash changes when product changes` | 不同 productId | hash 不同 | 离线单元 |
| ID-05 | `same key and hash replays existing order` | Fake Pool：首次 INSERT 成功，第二次 UNIQUE 冲突 | 返回既有 order_no；`replayed=true`；无新 token | 离线单元 |
| ID-06 | `same key different hash returns 409` | 同 key、不同 productId | ORDER_IDEMPOTENCY_CONFLICT | 离线单元 |
| ID-07 | `concurrent creates yield one inserted order` | 两个 Fake 客户端，唯一约束模拟 | 一次 INSERT 成功，一次重放 | 离线单元 |
| ID-08 | `failed transaction leaves no idempotency record` | 第三次 INSERT 失败 | 三次写入全部回滚；重试可重新创建 | 离线单元 |
| ID-09 | `x-request-id is not used as idempotency key` | 两次相同 x-request-id、无 idempotencyKey | 仍创建两笔订单（证明其仅为追踪） | 离线单元 |
| ID-10 | `replay response never contains access token` | 同键重放 | 响应无 `access_token` 字段 | 离线单元 |

说明：Fake Pool 测试只能验证控制流，不得表述为真实 PostgreSQL 并发或唯一约束验证。真实并发需独立授权后执行。

## 7. 状态分层

- VERIFIED：源码、DTO、事务、唯一约束、限流语义、Quote 先例。
- UNKNOWN：生产数据库中是否存在未登记的订单幂等对象；历史运行数据是否已有重复订单；创始人是否接受重放不返回 token。
- NOT TESTED：全部 ID-01～ID-10；真实 PostgreSQL 并发与唯一冲突；Migration Up/Down。
- NOT RUN：数据库查询、SQL 执行、Migration 创建或执行。

## 8. 需要创始人决策的问题

1. 商业主路径是否改为“Quote → Order”，复用既有 Quote 幂等，而不新增订单 Migration？
2. 若新增订单幂等 Migration，是否批准 `0016_order_idempotency` 设计范围？
3. 同键重放是否接受“不返回 access_token”的安全约束？
4. 幂等键是长期有效还是设置业务窗口？若窗口化，是否另建表？
5. 旧订单数据回填策略：不回填 / 回填确定性 hash / 仅新订单生效？
