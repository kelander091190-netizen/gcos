# S1 实施任务书草案：Buyer / Guest Principal & Session

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-FOUNDER-DECISIONS-RECORD-001/S1-DRAFT` |
| 文档版本 | `DRAFT-1.0` |
| 生成日期 | `2026-12-01` |
| 文件性质 | `IMPLEMENTATION TASK DRAFT / NOT AUTHORIZED` |
| 架构依据 | D-1、D-2、D-5、D-8、D-9、D-13 已批准 |
| 实施授权 | `NOT GRANTED — SEPARATE WRITTEN AUTHORIZATION REQUIRED` |
| 当前状态 | `NOT STARTED / DESIGN ONLY` |

---

## 0. 授权边界

本文件是 S1 实施任务书草案，不是实施授权。获得创始人单独书面授权前，禁止：

- 修改应用源码；
- 创建或执行 Migration；
- 执行 SQL；
- 连接 PostgreSQL / Redis；
- 修改数据库权限、RLS 或 SECURITY DEFINER；
- 读取、轮换或发布真实凭证；
- 触发真实支付或资金操作；
- 修改冻结 PRD、冻结 Migration、历史决策文件；
- 删除备份。

本文件中的所有测试、验收和回滚设计均为**未来实施阶段门禁**，当前均未执行。

---

## 1. S1 目标

建立独立于 Merchant Session 与 Platform Session 的 Buyer / Guest 身份域：

```text
Guest Principal → gcos_buyer_session Cookie → BuyerSessionGuard → req.buyer
```

S1 必须达到：

1. 访客无需注册即可获得服务端 Buyer Principal；
2. `buyer_ref` 由服务端派生，不再等于自报 email；
3. Buyer Session 凭证生成、哈希、验证、撤销、过期、轮换与风控 fail closed；
4. Buyer 与 Merchant / Platform 身份不混用；
5. email 只用于联系与认领，未验证不得用于身份合并；
6. 一个账户可关联多个经过独立验证的 Guest Principal；
7. 临时凭证可撤销/封存，交易与审计记录不得硬删除；
8. 为 S2 Cart/Quote 接入提供稳定 `req.buyer` 边界。

---

## 2. 已批准参数

| 参数 | 批准值 | 来源 |
|---|---|---|
| claim token 有效期 | `30min` | D-2 |
| 临时 Buyer 会话绝对有效期 | `30天` | D-2 |
| 验证码有效期 | `10min` | D-2 |
| 单码尝试上限 | `5` 次 | D-2 |
| 同订单认领/IP 等限流 | 同订单 `5/h`；单 IP `20/h` | D-2 |
| 续期 | 滑动续期或固定 TTL 由实现细则确定，但不得延长绝对过期 | D-2 |
| 一个账户关联 Guest Principal | 允许多个，但每个必须经过独立验证 | D-8 |
| 旧 Merchant 路由 | 保留过渡，不改 guard | D-5 |
| 实施范围 | 只批准架构；S1 需单独授权 | D-9 |
| 交易硬删除 | 禁止；只撤销/封存临时凭证 | D-13 |
| D-4 pending 超时窗口 | 不在 S1 冻结；S4 单独明确 | D-4 |

---

## 3. 不在 S1 范围

S1 不完成以下事项：

- Cart / Quote buyer 路由业务接入（S2）；
- `quote_line` 与 `requestHash v2`（S3）；
- `checkout_attempt`、Checkout POST、Order 创建（S4）；
- `order_item` / `order_access` / entitlement 履约桥接（S5）；
- 数字服务履约（S6）；
- Refund / Ledger / Dispute / Settlement（S7）；
- 真实 PG / Redis / Provider 运行态验收（S8）；
- 修改 0013 / 0014 / 0006 原文件；
- 修改 16A Q-A、PRD v2.2、`01_FOUNDER_DECISIONS.md`。

---

## 4. 身份与 Principal 边界

### 4.1 三类 Principal

| Principal | 现有/新增 | 凭证 | 服务端解析 | 注入对象 | Tenant 来源 |
|---|---|---|---|---|---|
| Merchant | 现有 | `gcos_session` | `app_session(token_hash)` + membership + tenant 重查 | `req.auth` | 服务端 session |
| Platform | 现有 | `gcos_platform_session` | `gcos_platform_resolve_session(token_hash)` | 独立 platform context | DB 函数 |
| Buyer / Guest | 新增 | `gcos_buyer_session` | `buyer_session(token_hash)` 精确查 | `req.buyer` | 服务端 store / Quote / Cart 快照 |

### 4.2 不变量

- Buyer 不属于 `membership`，不获得商户角色；
- `req.buyer` 与 `req.auth` 不得互相冒充；
- Buyer 路由不得直接调用依赖 `req.auth.tenantId` 的 Merchant 服务；
- 客户端提交的 `tenant_id` 被忽略或拒绝；
- Buyer Session 只识别身份，不构成 Quote 消费凭证；
- 最终消费仍由 `gcos_quote_order_finalize` Fail-Closed 承担；
- Cart 阶段不得验证或使用 Quote Access token。

---

## 5. 数据模型设计（实施授权后才允许创建）

### 5.1 `buyer_session`（新增）

| 列 | 类型建议 | 约束/用途 |
|---|---|---|
| `id` | `CHAR(26)` | ULID，资源 ID，非凭证 |
| `token_hash` | `CHAR(64)` | `sha256(token)` 的 64 位小写十六进制，UNIQUE |
| `buyer_ref` | `TEXT` | 服务端派生匿名标识，建议 `guest_<ULID>`，UNIQUE |
| `app_user_id` | `CHAR(26) NULL` | 认领成功后绑定 |
| `email` | `TEXT NULL` | 自报联系方式；未验证不得用于认领 |
| `email_verified_at` | `TIMESTAMPTZ NULL` | 邮箱验证成功时间 |
| `risk_state` | `TEXT` | `active` / `review` / `blocked`，默认 `active` |
| `expires_at` | `TIMESTAMPTZ` | 绝对过期，初始为创建时 +30 天 |
| `last_seen_at` | `TIMESTAMPTZ` | 活动记录；续期不得延长 `expires_at` |
| `revoked_at` | `TIMESTAMPTZ NULL` | 撤销终态，不复活 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | UTC |

索引与约束：

- `UNIQUE (token_hash)`；
- `UNIQUE (buyer_ref)`；
- `INDEX (app_user_id)`，支持一个账户关联多个 Guest Principal；
- `CHECK (risk_state IN ('active','review','blocked'))`；
- 无 RLS，定位为精确键信任域，与 `app_session` / `order_access` 同类；
- 禁止列表、导出、模糊搜索 API；
- 不提供通用 `UPDATE token_hash`；轮换采用新会话 + 旧会话撤销。

### 5.2 `buyer_identity_link`（新增）

| 列 | 类型建议 | 约束/用途 |
|---|---|---|
| `id` | `CHAR(26)` | ULID |
| `app_user_id` | `CHAR(26)` | 已认证账户 |
| `buyer_ref` | `TEXT` | 历史或当前 Guest Principal 锚点 |
| `verified_at` | `TIMESTAMPTZ` | 验证通过时间 |
| `verification_method` | `TEXT` | 验证码 / claim token 等 |
| `created_at` | `TIMESTAMPTZ` | UTC |

约束：

- `UNIQUE (buyer_ref)`：一个 `buyer_ref` 只能绑定一个账户；
- `INDEX (app_user_id)`：一个账户可对应多个 `buyer_ref`；
- 不设置 `UNIQUE (app_user_id)`；
- 启用 `ENABLE + FORCE ROW LEVEL SECURITY` 或由受限 definer 严格约束；
- 只允许认领事务写入；历史 `buyer_ref` 不重写。

### 5.3 `claim_token`（新增）

| 列 | 类型建议 | 约束/用途 |
|---|---|---|
| `id` | `CHAR(26)` | ULID |
| `token_hash` | `CHAR(64)` | 一次性 token 摘要，UNIQUE |
| `buyer_ref` | `TEXT` | 目标 Guest Principal |
| `order_no` | `TEXT` | 关联订单；订单号不是凭证 |
| `attempt_count` | `INTEGER` | 尝试次数，默认 0 |
| `expires_at` | `TIMESTAMPTZ` | 创建时 +30min |
| `used_at` | `TIMESTAMPTZ NULL` | 使用终态 |
| `revoked_at` | `TIMESTAMPTZ NULL` | 撤销终态 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | UTC |

约束：

- `UNIQUE (token_hash)`；
- 无 RLS，精确键信任域；
- 单次使用；过期、用尽、撤销后不可复活；
- 不记录 token 明文；
- 不硬删除历史记录，只封存。

### 5.4 审计

认领、绑定、撤销、轮换、风控命中必须写审计。实施前确认现有审计事件表/函数；若需新增审计对象，必须在单独授权的 Migration 中完成。审计禁止写入：

- token 明文；
- token_hash 作为日志主键；
- Cookie 原文；
- 完整 email 之外的敏感诊断；
- 连接对象表示或异常堆栈。

---

## 6. 凭证与 Cookie 设计

### 6.1 生成

```text
token = CSPRNG(>= 32 bytes) → base64url(no padding)
token_hash = lowercase_hex(sha256(token))
cookie = gcos_buyer_session=<token>
```

### 6.2 Cookie 属性

```text
Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=<D-2 批准值>
```

要求：

- 复用现有 `sessionCookieSecurity()` 等价策略；
- `unknown` / `production` / `preproduction` 必须 `secure: true`；
- token 不进入 URL、fragment、localStorage、sessionStorage、日志、APM、错误上报；
- 错误响应不返回 token、token_hash、Cookie 原文；
- 所有 Set-Cookie 路径集中实现，避免多处配置漂移。

### 6.3 生命周期状态机

```text
[new] → active
active → expired
active → revoked（logout / claim / risk / rotation，终态）
active → bound_to_user（邮箱验证 + claim 成功）
```

处理规则：

| 事件 | 处理 |
|---|---|
| 无有效 Cookie | 创建 Guest Principal 与 Buyer Session，写 Cookie |
| 活跃请求 | 可更新 `last_seen_at`；不得延长 `expires_at` |
| 过期 | `expires_at <= now()` 拒绝，清 Cookie |
| 主动退出 | 置 `revoked_at`，清 Cookie |
| 认领成功 | 绑定 `app_user_id`，撤销原 Guest Session，签发已登录 Buyer Session |
| 风控命中 | `risk_state=review/blocked`，拒绝交易入口，写审计 |
| 轮换 | 新 token + 新 session；旧 session 撤销，不复活 |

---

## 7. Guard 与路由骨架

### 7.1 `BuyerSessionGuard`

```text
gcos_buyer_session cookie
  → 格式校验（长度 / 字符集）
  → hashToken
  → buyer_session(token_hash) 精确查
  → revoked_at IS NULL
  → expires_at > now()
  → risk_state = 'active'
  → req.buyer = { buyerSessionId, buyerRef, appUserId, emailVerified }
  → 失败：清 Cookie + 401/403 + 不写业务数据
```

要求：

- 不注入 `req.auth`；
- 失败不回退 Merchant Session，不匿名放行；
- 越权统一 404 或统一 403，防 `buyer_ref` / `order_no` 枚举；
- 状态变更路由启用 CSRF：SameSite=Lax + Origin/Referer 校验 + 独立 CSRF token；
- Cookie 为 HttpOnly，不作为前端可读 CSRF token。

### 7.2 S1 路由骨架

| 路由 | 用途 | Guard |
|---|---|---|
| `POST /buyer/session` | 创建/恢复 Guest Buyer Session | 无，签发 Cookie |
| `GET /buyer/session` | 读取当前 `req.buyer` 摘要 | BuyerSessionGuard |
| `POST /buyer/session/logout` | 撤销当前会话并清 Cookie | BuyerSessionGuard + CSRF |
| `POST /buyer/claim/request` | 请求认领验证码 / claim token | BuyerSessionGuard + 限流 + CSRF |
| `POST /buyer/claim/confirm` | 邮箱验证与原子认领 | BuyerSessionGuard + 限流 + CSRF |
| `GET /buyer/identity-links` | 只读展示当前账户关联的多个 Guest Principal | BuyerSessionGuard；认领后可用 |

S1 不新增 `/buyer/carts`、`/buyer/quotes`、`/buyer/checkout`，这些属于 S2/S3/S4。

### 7.3 与登录/注册/认领的关系

- 登录/注册仍属 Merchant / app_user 域，不自动迁移 Guest 历史；
- 未验证 email 不得触发认领绑定；
- 认领成功后可绑定多个 Guest Principal，但每个必须经过独立验证；
- 认领不重写历史订单/Cart 的 `buyer_ref`；
- 已登录买家通过 `buyer_identity_link` 只读扩展可见范围，仍受 Tenant/RLS 约束。

---

## 8. 限流、CSRF 与错误处理

### 8.1 限流

- 复用现有独立 bucket + HMAC key + 右起代理解析实现；
- claim 相关维度至少包括 `buyer_ref`、订单号摘要、IP；
- 敏感值只以 HMAC 摘要进入 key；
- 阈值采用 D-2 批准值：单码 5 次、同订单 5/h、单 IP 20/h；
- 任一维度超限即 429；
- 限流不可用 fail closed。

### 8.2 CSRF

- 所有状态变更路由要求独立 CSRF token；
- 校验 Origin / Referer；
- SameSite=Lax 作为纵深防御，不替代 CSRF token；
- CSRF 失败写审计，不写业务数据。

### 8.3 错误码

新增 API-local 错误码，实施阶段确定最终命名，至少覆盖：

- `BUYER_SESSION_INVALID`；
- `BUYER_SESSION_EXPIRED`；
- `BUYER_SESSION_REVOKED`；
- `BUYER_RISK_BLOCKED`；
- `CLAIM_TOKEN_INVALID`；
- `CLAIM_TOKEN_EXPIRED`；
- `CLAIM_RATE_LIMITED`；
- `CLAIM_CONFLICT`；
- `CSRF_INVALID`。

错误响应不得包含 token、token_hash、Cookie 原文、SQL 或连接对象信息。

---

## 9. 并发、重放、轮换与恢复设计

### 9.1 并发认领

```text
BEGIN
  SELECT order FOR UPDATE;
  SELECT claim_token FOR UPDATE;
  校验未使用 / 未过期 / 尝试次数 / 风控 / 邮箱验证
  UPDATE 绑定 app_user_id / claimed_at
  INSERT buyer_identity_link
  INSERT audit_event
  UPDATE claim_token 置 used_at
COMMIT
```

- 两个账户同时认领同一订单，只有一个成功；
- 失败方返回冲突并进入人工争议流程，不覆盖归属；
- 失败不删除订单、交付或审计记录。

### 9.2 会话轮换

- 新 token + 新 `buyer_session`；
- 旧会话置 `revoked_at`；
- 不复用 token_hash；
- 轮换写审计；
- 并发轮换只允许一个成功，失败方重新读取当前会话状态。

### 9.3 重放

- claim token 重放：已使用/撤销/过期均拒绝；
- Cookie 重放：撤销或过期后拒绝；
- 认领请求重放：限流与 attempt_count 生效；
- 不通过硬删除会话实现“重放失效”。

### 9.4 恢复

- 会话写入成功但响应丢失：客户端重试时按已有 Cookie 恢复 `req.buyer`；
- 认领事务 Commit 后响应丢失：重试返回已绑定状态，不重复绑定；
- 风控人工解除：通过显式审计事件解除 `review`，不得自动复活 `revoked`；
- 数据库不可用：fail closed，不创建匿名临时身份绕过。

---

## 10. 性能与可观测性

- `buyer_session` 只按 `token_hash` 精确查；禁止全表扫描式业务 API；
- token_hash 使用定长索引；
- `last_seen_at` 更新可采用节流策略，但不得延长 `expires_at`；
- 所有 Guard 失败计数与限流拒绝计数只记录摘要指标；
- 日志中 `buyer_ref` 可作为业务关联 ID，token 不可；
- 指标不得包含 email 明文、token、token_hash、Cookie 原文；
- 慢查询监控必须排除敏感参数值。

---

## 11. 计划新增/修改源码文件

### 11.1 新增

| 路径 | 用途 |
|---|---|
| `apps/api/src/buyer/buyer.module.ts` | Buyer 模块挂载 |
| `apps/api/src/buyer/buyer.controller.ts` | S1 Buyer Session / claim 路由骨架 |
| `apps/api/src/buyer/buyer-session.guard.ts` | BuyerSessionGuard，fail closed |
| `apps/api/src/buyer/buyer-session.service.ts` | 创建、验证、续期、过期、撤销、轮换 |
| `apps/api/src/buyer/claim.service.ts` | claim token、验证码、风控、原子认领、审计 |
| `apps/api/src/buyer/buyer-cookie.service.ts` | 统一 Cookie 构造、解析、清除 |
| `apps/api/src/buyer/buyer-context.ts` | `req.buyer` 类型与装饰器 |
| `apps/api/src/buyer/dto/*.ts` | Session / claim DTO 与校验 |
| `apps/api/src/buyer/buyer.errors.ts` | Buyer API-local 错误码映射 |
| `apps/api/src/buyer/buyer.rate-limit.ts` | Buyer 限流规则配置 |
| `apps/api/test/buyer-session.spec.ts` | Session 单元与状态机测试 |
| `apps/api/test/buyer-session.guard.spec.ts` | Guard fail-closed 测试 |
| `apps/api/test/buyer-cookie.spec.ts` | Cookie 属性与清除测试 |
| `apps/api/test/buyer-claim.spec.ts` | claim 流程、并发、重放测试 |
| `apps/api/test/buyer-csrf.spec.ts` | CSRF 测试 |
| `apps/api/test/buyer-rls.spec.ts` | 数据库集成测试代码（运行需单独授权） |

### 11.2 修改

| 路径 | 修改内容 |
|---|---|
| `apps/api/src/app.module.ts` | 挂载 `BuyerModule` |
| `apps/api/src/common/api-error.ts` | 按 API-local 模式扩展 Buyer 错误码 |
| `apps/api/src/common/rate-limit/rate-limit-rule.ts` | **仅新增规则引用，不修改已修复核心逻辑**；若可完全在 `buyer.rate-limit.ts` 配置则不改本文件 |
| `package.json` / 测试脚本 | 如需新增定向测试入口，仅限测试脚本 |

明确不修改：

- `apps/api/src/auth/session.guard.ts`；
- `apps/api/src/platform/platform.guard.ts`；
- `apps/api/src/common/deployment-environment.ts` 已批准的安全策略主体；
- 任何冻结 PRD、Migration、历史决策文件。

---

## 12. 计划 Migration 文件

编号由实施阶段按账本分配，当前只列逻辑文件名：

| 逻辑文件 | 内容 |
|---|---|
| `infrastructure/db/00xx_buyer_session.sql` | `buyer_session` 表、索引、约束、精确键权限 |
| `infrastructure/db/00xx_buyer_identity_link.sql` | `buyer_identity_link` 表、唯一约束、RLS/权限 |
| `infrastructure/db/00xx_claim_token.sql` | `claim_token` 表、索引、约束、审计接入 |
| `infrastructure/db/00xx_buyer_session.down.sql` | Down/封存脚本草案；是否允许执行须单独授权 |

禁止：

- 修改 `0001_auth_tenant.sql`；
- 修改 `0006_orders_delivery.sql`；
- 重开或修改 `0013_quote_fee.sql`；
- 修改 `0013_quote_access_write.patch.sql`；
- 修改 `0014_cart.sql`；
- 补建/回填 `gcos_migration_*` 控制表。

---

## 13. 表、索引、约束、RLS 与权限清单

| 对象 | RLS | 权限 | 关键约束 |
|---|---|---|---|
| `buyer_session` | 无，精确键信任域 | 仅 service/guard 按 `token_hash` 精确查；禁止列表 API | `UNIQUE(token_hash)`、`UNIQUE(buyer_ref)`、`expires_at`、`revoked_at`、`risk_state` |
| `buyer_identity_link` | ENABLE + FORCE 或受限 definer | 仅认领事务写；只读展示按 `app_user_id` | `UNIQUE(buyer_ref)`、`INDEX(app_user_id)`、写审计 |
| `claim_token` | 无，精确键信任域 | 仅 claim service | `UNIQUE(token_hash)`、`used_at`、`revoked_at`、`expires_at`、`attempt_count <= 5` |
| 审计对象 | 按现有机制 | 仅服务端写入 | 不写 token 明文；不硬删除 |

`gcos_app` 必须继续 `NOSUPERUSER NOBYPASSRLS`。不得新增 BYPASSRLS、SUPERUSER 或 PUBLIC 授权。

---

## 14. 测试设计

### 14.1 单元测试

- token CSPRNG 长度与 base64url 格式；
- `sha256(token)` 摘要一致性；
- Cookie Secure/HttpOnly/SameSite/Path/Max-Age；
- 过期、撤销、风控、轮换状态机；
- `last_seen_at` 不延长 `expires_at`；
- claim token 30min 过期；
- attempt_count 5 次上限；
- 同订单 5/h、单 IP 20/h 限流；
- 错误响应无敏感信息；
- `req.buyer` 与 `req.auth` 互不注入。

### 14.2 集成测试（代码可先写，运行需授权）

- BuyerSession 路由挂载；
- 无效/过期/撤销 Cookie 清 Cookie 并返回 401/403；
- 跨 buyer 访问拒绝；
- 跨 tenant / store 访问拒绝；
- claim 并发仅一个成功；
- claim 重放、过期、用尽均拒绝；
- 一个账户关联多个独立验证的 Guest Principal；
- `buyer_ref` 历史不重写；
- 真实 RLS 断言；
- 真实限流与 CSRF。

### 14.3 安全测试

- 明文 token 不落库；
- 明文 token 不进日志、URL、APM、错误上报；
- Cookie 属性 fail closed；
- 限流独立 bucket 与 fail closed；
- 代理链右起解析；
- 秘密扫描 0 命中；
- 硬删除路径扫描；
- 冻结文件 SHA 不变；
- 错误响应不泄露 SQL、连接对象、token、hash。

---

## 15. 回滚与恢复

- 禁用 `BuyerModule` 与新路由；
- 撤销/封存所有 S1 新会话；
- 保留审计与 `buyer_identity_link`；
- 不删除订单、Quote、支付、账本、争议、审计；
- Migration 若允许 Down，按单独授权执行；否则只封存对象并停用入口；
- 回滚后 Merchant / Platform 路由必须保持原行为；
- 回滚过程不得删除备份或历史证据。

---

## 16. 验收标准

详见 `S1_ACCEPTANCE_CRITERIA.md`。核心门禁：

```text
typecheck: PASS（实施阶段）
定向单测: PASS（实施阶段）
全量离线 API 测试: PASS（实施阶段）
静态安全检查: PASS（实施阶段）
冻结文件 SHA: UNCHANGED（实施阶段）
真实 PG / Redis / RLS: NOT RUN UNTIL SEPARATE AUTHORIZATION
S1 IMPLEMENTATION AUTHORIZATION: STILL REQUIRED BEFORE ANY CODE CHANGE
```

---

## 17. 与冻结架构兼容性

| 冻结项 | 兼容性要求 |
|---|---|
| 16A Q-A | Buyer Session 不在 Cart 阶段验证 Quote token；finalize 门禁不变 |
| `0013` | TTL 与门面签名不变 |
| `0014` | 服务端派生 `buyer_ref` 仍满足 `cart_active_buyer_uq` |
| `0006` | `order_access` 原文件不改；S1 不写订单域 |
| RLS | `gcos_app` 不变；精确键信任域不暴露集合查询 |
| MED-3 | 旧 Merchant 直购链路保留 |
| PRD H1 | 禁止交易硬删除；只撤销临时凭证 |
| Cookie 安全 | 复用已批准 fail-closed 策略 |

---

## 18. 需要额外授权的操作

S1 开始前必须单独书面授权：

1. 应用源码修改；
2. 新 Migration 创建与执行；
3. 新表、索引、约束、RLS 与权限变更；
4. `gcos_buyer_session` Cookie 与 BuyerSessionGuard 上线；
5. claim token / 验证码 / 认领写库；
6. 审计对象或审计写入路径变更；
7. 真实 PostgreSQL 连接与 RLS 验证；
8. 真实 Redis 限流验证；
9. 生产配置变更；
10. 任何冻结豁免；
11. 任何运行态验收或商业发布动作。

---

## 19. 停止声明

```text
S1 TASK DRAFT: COMPLETE
S1 IMPLEMENTATION AUTHORIZATION: NOT GRANTED
SOURCE CHANGES: NONE
MIGRATIONS: NONE
DATABASE / REDIS / PAYMENT: NOT CONNECTED
```

完成后停止，等待创始人对 S1 源码实施任务的单独授权。
