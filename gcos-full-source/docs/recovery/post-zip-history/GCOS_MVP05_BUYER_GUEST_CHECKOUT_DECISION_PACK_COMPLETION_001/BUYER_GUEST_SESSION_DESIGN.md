# Buyer / Guest Principal 与 Session 可实施设计（BUYER_GUEST_SESSION_DESIGN）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION` |
| 覆盖差距 | C-2、C-6、C-9；关联 C-3、C-8 |
| 冻结依据 | PRD v2.2 B1:4100、BUY-002:1803、D2:4180-4192、H1:4326-4335、N:4498；16A Q-A:25-34 |

---

## 1. 设计目标

1. 建立独立于 Merchant Session 与 Platform Session 的 Buyer / Guest 身份域。
2. 访客无需注册即可创建 Cart、取得 Quote、进入 Checkout。
3. 买家只能访问自己的 Cart、Quote、订单与交付物；商户只能访问授权 Tenant。
4. 自报 email 不再作为身份或授权凭证，只作为联系与认领信息。
5. 所有会话凭证满足 Secure / HttpOnly / SameSite，明文不落库、不进 URL、不进 localStorage、不进日志。

---

## 2. 三类 Principal 边界

| Principal | 现有/新增 | 凭证 | 服务端解析 | 是否注入 `req.auth` | Tenant 来源 |
|---|---|---|---|---|---|
| Merchant | 现有 | `gcos_session` | `app_session(token_hash)` + membership + tenant 重查 | 是 | 服务端 session |
| Platform | 现有 | `gcos_platform_session` | `gcos_platform_resolve_session(token_hash)` | 否，独立 platform context | 跨 Tenant，definer 权限 |
| Buyer / Guest | 新增 | `gcos_buyer_session` | `buyer_session(token_hash)` | **否**，使用 `req.buyer` | 服务端 store / Quote / Cart 快照 |

关键不变量：

- Buyer 不属于 `membership`，不获得商户角色。
- `req.buyer` 与 `req.auth` 不互相冒充；Buyer 路由不得直接调用依赖 `req.auth.tenantId` 的 Merchant 服务。
- Tenant 恒由服务端解析，客户端提交的 `tenant_id` 被忽略或拒绝。
- Buyer Session 只识别身份，不构成 Quote 消费凭证；最终消费仍由 `gcos_quote_order_finalize` Fail-Closed 承担（16A Q-A:27-32）。

---

## 3. `buyer_session` 设计（新增，未实施）

### 3.1 表结构建议 `[PROPOSED]`

| 列 | 类型建议 | 约束/用途 |
|---|---|---|
| `id` | `CHAR(26)` | ULID，资源标识，非凭证 |
| `token_hash` | `CHAR(64)` | `sha256(token)`，UNIQUE，精确键查找 |
| `buyer_ref` | `TEXT` | 服务端派生匿名稳定标识，建议 `guest_<ULID>` |
| `app_user_id` | `CHAR(26) NULL` | 认领成功后绑定，未认领为空 |
| `email` | `TEXT NULL` | 自报联系方式，未验证不得用于认领 |
| `email_verified_at` | `TIMESTAMPTZ NULL` | 邮箱验证通过时间 |
| `risk_state` | `TEXT` | `active` / `review` / `blocked`，默认 `active` |
| `expires_at` | `TIMESTAMPTZ` | 会话绝对过期时间 |
| `last_seen_at` | `TIMESTAMPTZ` | 滑动活动记录 |
| `revoked_at` | `TIMESTAMPTZ NULL` | 撤销终态，不复活 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | UTC |

设计约束：

- 表**无 RLS**，定位为精确键信任域，与 `app_session` / `order_access` 同类。
- 仅允许通过 `token_hash` 精确查询；禁止列表、导出、模糊搜索 API。
- 明文 token 绝不落库；数据库只存 64 字符十六进制摘要。
- 不提供 `UPDATE token_hash` 的通用 API；轮换通过新会话 + 旧会话撤销完成。

### 3.2 凭证生成

```text
token = CSPRNG(>= 32 bytes) → base64url(无填充)
token_hash = sha256(token)
cookie = gcos_buyer_session=<token>
Cookie attributes = Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=<D-2 裁决值>
```

- 不得写入 URL、fragment、localStorage、sessionStorage、日志、APM、错误上报。
- 错误响应不得包含 token、token_hash、cookie 原文。
- 所有 Cookie 写路径统一使用现有 `sessionCookieSecurity()` 等价策略，避免生产/未知环境 `secure=false`。

### 3.3 生命周期状态机

```text
[new]
  │ create buyer_session + Set-Cookie
  ▼
active ──expired──▶ expired
  │
  ├──logout / claim / risk / rotation──▶ revoked（终态）
  │
  └──email verified + claim success──▶ bound_to_user
```

| 事件 | 处理 |
|---|---|
| 首次访问 / 创建 Cart | 若无有效 Cookie，创建 Guest Principal 并写 Cookie |
| 活跃请求 | 按 D-2 裁决选择固定 TTL 或滑动续期；续期不换 token，避免并发标签页失效 |
| 过期 | `expires_at <= now()` 时拒绝，清 Cookie，要求重新匿名创建 |
| 主动退出 | 置 `revoked_at`，清 Cookie |
| 认领成功 | 绑定 `app_user_id`，撤销原 Guest Session，签发已登录 Buyer Session |
| 风控命中 | 置 `risk_state=review/blocked`，拒绝交易入口，保留审计 |
| 轮换 | 新 token + 新 session；旧 session 撤销，不复活 |

### 3.4 Fail-Closed Guard 链

```text
gcos_buyer_session cookie
  → 格式校验（长度/字符集）
  → hashToken
  → buyer_session(token_hash) 精确查
  → revoked_at IS NULL AND expires_at > now() AND risk_state='active'
  → req.buyer = { buyerSessionId, buyerRef, appUserId, emailVerified }
  → 失败：清 Cookie + 401/403 + 不写业务数据
```

要求：

- 不注入 `req.auth`。
- 失败路径不得回退到 Merchant Session 或匿名放行。
- 状态变更路由启用 CSRF 防护：SameSite=Lax + Origin/Referer 校验 + 独立 CSRF token；Cookie 为 HttpOnly，不作为前端可读 CSRF token。
- 越权访问统一返回 404 或统一 403，避免通过错误差异枚举 buyer_ref / order_no。

---

## 4. `buyer_ref` 与 email 的语义修正（C-9）

### 4.1 当前问题

当前 `buyer_ref = dto.buyerEmail.trim().toLowerCase()`：

- 是自报字符串，不验证邮箱所有权；
- 与 `app_user` 无安全绑定；
- 同邮箱不同人可共用 Cart 唯一键；
- 订单号或 email 都可能被误当作认领凭证。

### 4.2 目标语义

| 字段 | 目标语义 |
|---|---|
| `buyer_ref` | 服务端派生匿名稳定标识，如 `guest_01J...`；作为 Cart 唯一键与业务归属锚点 |
| `email` | 联系方式，可为空；未验证不得用于身份合并 |
| `app_user_id` | 认证账户 ID；仅在邮箱验证 + 风控 + 原子认领成功后绑定 |
| `order_no` | 资源引用，不是凭证 |
| `token` | 访问凭证，只在 `order_access` / `quote_access` / `buyer_session` 中以哈希形式体现 |

### 4.3 认领后的兼容策略

- 不重写历史订单/Cart 的 `buyer_ref`，保持快照不可变。
- 新增 `buyer_identity_link(app_user_id, buyer_ref, verified_at, created_at)`，唯一约束保证一个 buyer_ref 只能绑定一个 user。
- 已登录买家查询订单时，通过 `app_user_id → buyer_identity_link → buyer_ref` 扩展可见范围，仍受 Tenant/RLS 约束。
- 一个 user 可关联多个历史 guest buyer_ref，是否合并展示由 D-8 裁决。

---

## 5. Guest Order Claim 流程（C-8 关联）

### 5.1 前置

- 订单存在且未认领；
- 买家提供或确认邮箱；
- 一次性 claim token 有效：30min `[PROPOSED, DEC-001]`，10min 验证码 `[DEFAULT]`，最多 5 次尝试 `[G2]`；
- 风控通过：同订单每小时 5 次、单 IP 每小时 20 次等阈值需 D-2 冻结。

### 5.2 原子流程

```text
1. 校验 claim token hash + 未过期 + 未使用 + 尝试次数
2. 风控检查（独立 bucket，敏感值只入 HMAC 摘要）
3. 单事务：
   - SELECT order FOR UPDATE
   - 断言 buyer_user_id IS NULL 且未认领
   - UPDATE 绑定 app_user_id / claimed_at
   - INSERT buyer_identity_link
   - INSERT audit_event
   - 标记 claim token 已用
4. 撤销原 Guest Session；签发已登录 Buyer Session
5. 返回订单视图，不返回其他凭证
```

并发场景：两个账号同时认领同一订单，只有一个 UPDATE 成功；失败方返回冲突并进入人工争议流程，不覆盖归属。

### 5.3 禁止项

- 不得仅凭订单号认领；
- 不得仅凭自报 email 认领；
- 不得在日志中记录 claim token 明文；
- 不得因认领失败删除订单、交付记录或审计记录。

---

## 6. 路由分离

| 能力 | 现有 Merchant 路由 | 新增 Buyer/Guest 路由 `[DESIGN]` | 说明 |
|---|---|---|---|
| Cart 创建/读写 | `POST/GET /carts` | `POST/GET /buyer/carts` | 保留原路由过渡 |
| checkout-input | `GET /carts/:id/checkout-input` | `GET /buyer/carts/:id/checkout-input` | 只读 hand-off |
| Quote 创建/消费 | `/quotes` | `/buyer/quotes` | 最终仍走冻结 finalize |
| Quote 历史 | Bearer + no-store | 保持，或以 Buyer Session 重查（待裁决） | 不削弱现有 no-store |
| Checkout 提交 | 不存在 | `POST /buyer/checkout` | 本文设计的新消费者 |
| 订单认领 | 不存在 | `POST /buyer/orders/:orderNo/claim` | 邮箱验证 + 风控 |
| 订单查询/支付/下载 | `/public/orders/:orderNo/*` | 保持 | 依赖 `order_access` |

原则：**新增路由，不改现有路由 guard**。旧路由是否下线属于独立决策。

---

## 7. 冻结边界兼容性

| 冻结项 | 兼容性 |
|---|---|
| 16A Q-A:27-32 | 兼容：Buyer Session 不做 Cart 阶段凭证门禁；最终消费仍由 finalize 承担 |
| 0013 `quote_ttl_chk` | 不触碰；TTL 变更需 D-3 + 单独授权 |
| 0014 `cart_active_buyer_uq` | 兼容：服务端派生 buyer_ref 仍满足唯一键语义 |
| `gcos_app NOSUPERUSER NOBYPASSRLS` | 不改；业务读写仍进 `withTenant` |
| `order_access` 无 RLS 精确键 | 不改；Buyer Session 只是另一个精确键信任域 |
| MED-3 方案 D | 不提前撤销直接链路 |
| PRD H1 禁止硬删除 | 兼容：只撤销/封存会话，不删交易记录 |

---

## 8. 验证要求（未来实施阶段，本包不执行）

- Buyer Session 无效/过期/撤销/风控阻断 Fail-Closed 测试；
- 明文 token 不落库、不进日志、不进 URL 的静态与运行态检查；
- 跨买家 Cart/Quote/订单访问拒绝；
- 认领并发仅一个成功；
- Cookie 属性与 CSRF 测试；
- 与 Merchant Session 不混用的路由挂载测试；
- 真实 PG/Redis 运行态测试当前 `NOT RUN`，不得由本设计替代。

---

## 9. 待裁决项

对应 `DECISION_REQUEST.md` 的 D-1、D-2、D-5、D-8、D-13。任何一项未裁决，相关实施步骤不得开始。

---

## 10. 停止声明

本文件为可实施设计草案。未新增表、Cookie、Guard、路由或权限；未修改任何源码或冻结文件。等待创始人裁决与实施授权。
