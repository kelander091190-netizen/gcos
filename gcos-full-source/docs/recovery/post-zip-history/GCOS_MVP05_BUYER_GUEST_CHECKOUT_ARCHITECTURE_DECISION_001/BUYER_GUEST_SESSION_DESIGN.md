# Buyer / Guest Checkout 身份架构设计（BUYER_GUEST_SESSION_DESIGN）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 性质 | 方案设计（**未实施**，等待创始人批准） |
| 适用 | 冻结 PRD v2.2 B1:4100 `[MUST]`、BUY-002:1803、D2:4180-4192 |

---

## 1. 设计目标与非目标

### 1.1 目标

- 建立**独立于 Merchant Session** 的 Buyer / Guest 身份，使 Cart → Quote → Checkout 不再依赖商户登录态。
- 访客无需注册即可创建 Cart、取得 Quote、进入 Checkout（PRD BUY-001 / D2 匿名用户）。
- 买家只能访问自己的 Cart / Quote / 订单；商户只能访问授权 Tenant 范围内业务数据。
- 与现有 `order_access` / `quote_access` 两类凭证索引表及 SECURITY DEFINER 门面兼容。

### 1.2 非目标（本设计明确不做）

- 不修改 `gcos_session`（Merchant）与 `gcos_platform_session`（Platform）现有语义。
- 不在 Cart 阶段实现凭证门禁（冻结 16A Q-A:27-32：Cart 创建不验证 Quote Access token；最终消费由 `gcos_quote_order_finalize` Fail-Closed 承担）。
- 不修改冻结 0013 / 0014 SQL，不改门面签名 / intent 白名单（16A Q-A:32）。
- 不执行任何源码实施、Migration、权限变更、真实支付。

---

## 2. 身份域划分（三类 Principal）

| Principal | 凭证 | 服务端表 | 权限域 | 与 Tenant 关系 |
|---|---|---|---|---|
| Merchant | `gcos_session` | `app_session` + `membership` | 单 Tenant，role 来自 membership | Session 派生，RLS |
| Platform | `gcos_platform_session` | `platform_session` | 跨 Tenant，permission 来自 definer | 独立，SECURITY DEFINER |
| **Buyer / Guest（新增）** | `gcos_buyer_session`（建议） | **新增 `buyer_session`（建议）** | 买家本人 Cart/Quote/订单 | 不属于 Tenant，凭证解析后才进入 `withTenant` |

关键原则：

- **Buyer/Guest 身份与 Tenant 正交**。买家不与 `membership` 挂钩，不是商户员工。
- Tenant 恒由**服务端**（Quote/Cart/店铺快照）派生，不接受客户端提交的 `tenant_id`（对齐 0001 RLS 与 PRD 安全规则）。
- 凭证解析成功后，所有业务读写必须进入 `withTenant` / RLS；凭证表本身是无 RLS 的精确键信任域。

---

## 3. Guest Principal 生命周期（建议模型）

> 以下表结构与参数均为**设计建议**，标注 `[PROPOSED]`，需创始人裁决 DEC-001 / 迁移授权后方可实施。

### 3.1 创建

- 访客首次访问公开店铺或触发 `POST /carts` 时，服务端生成 `buyer_session`：
  - `id` ULID（Crockford Base32，26 字符）；
  - `token` = 高熵随机（≥32 字节），仅以 `token_hash = sha256(token)` 落库，明文不落库、不进日志；
  - `buyer_ref`：建议由服务端派生稳定匿名标识（如 `guest_<ULID>`），**不**直接用自报 email（修正当前 `buyer_ref = dto.buyerEmail` 的自报语义，差距 C-9）。
  - `email`：可为空；若提供，进入待验证状态（见 §4 认领）。
- 写入 `Set-Cookie: gcos_buyer_session=<token>; Secure; HttpOnly; SameSite=Lax; Path=/`，生命周期对齐 PRD DEC-001 `[PROPOSED]`（Guest 临时凭证 30 天，待确认）。
- 不写 localStorage、不写 URL、不写日志（PRD B1:4100 `[MUST]`）。

### 3.2 续期 / 过期 / 撤销

| 事件 | 规则 |
|---|---|
| 续期 | 活跃请求滑动续期或固定 TTL，二选一需裁决；每次续期不换 token（避免并发多标签失效）。 |
| 过期 | `expires_at` 到期 → 401/ Guest 身份失效 → 客户端重新匿名创建；已存在的 Cart/Quote 按各自 TTL 处理。 |
| 撤销 | 认领成功、用户主动退出、风控命中、邮箱验证链接异常 → `revoked_at` 置位，清 Cookie。 |
| 不可重激活 | 与 `quote_access` 一致：撤销为终态，重新签发新 session，不复活旧 token。 |

### 3.3 风控与限流

- Guest claim 对齐 PRD G2:4296：同订单每小时 5 次、单 IP 每小时 20 次；叠加账号/设备/租户信号，不仅 IP（G2:4300）。
- 邮箱验证码 10 分钟过期、单码最多 5 次尝试（PRD B1:4105 `[DEFAULT]`）。
- 所有限流 key 走现有 HMAC `RATE_LIMIT_KEY_SECRET`，敏感值只入摘要。

---

## 4. Guest → 注册买家的订单认领（Claim）

- PRD B1:4100 / BUY-002:1803 `[MUST]`：不得仅凭订单号或邮箱地址认领；必须邮箱验证 + 风控 + 服务端原子检查归属、未认领、风险状态；认领后绑定 `user_id` 并写 audit event。
- 设计流程：
  1. Guest 下单后，服务端发送一次性认领链接（30 分钟 `[PROPOSED]`，DEC-001）或验证码（10 分钟）。
  2. 已登录买家 / 新注册买家点击链接 → 服务端校验 token + 未过期 + 未使用 + 风控通过。
  3. **单事务**内：检查订单 `buyer_user_id IS NULL` → 绑定 `user_id` → 写 audit → 标记 claim token 已用。并发两账号认领仅一个成功（原子条件更新）。
  4. 已被认领：不覆盖归属，向已验证邮箱发安全提示，进入人工争议流程（PRD B1 表）。
- 订单号不是授权凭证：详情/下载仍要求登录归属校验或有效 `order_access` token（PRD B1 表 + BUY-009）。

---

## 5. Buyer Session Guard 与现有 Guard 的关系

建议新增独立 Guard（**设计，非实施**）：

```
gcos_buyer_session cookie
  → hashToken
  → buyer_session(token_hash)  [无 RLS，精确键查]
  → revoked / expired 检查（失败清 Cookie）
  → 解析 buyer_ref / email_verified / risk_state
  → req.buyer = { buyerSessionId, buyerRef, emailVerified }
```

- 与 `SessionGuard` 对称：无效/吊销/过期时 `res.clearCookie(...)`。
- **不注入 `req.auth`**（那是 Merchant 的 AuthContext），单独用 `req.buyer`，避免误用 tenant 语义。
- 挂在 Cart / Quote 的 **buyer 入口路由**上；现有 Merchant 入口保留，二者路由分离（避免破坏已交付功能）。

---

## 6. 路由分离方案（避免破坏冻结功能）

| 能力 | 现有 Merchant 路由 | 新增 Buyer/Guest 路由（建议） |
|---|---|---|
| Cart 创建/读写 | `POST/GET /carts`（SessionGuard） | `POST/GET /buyer/carts`（BuyerSessionGuard） |
| checkout-input | `GET /carts/:id/checkout-input` | `GET /buyer/carts/:id/checkout-input` |
| Quote 创建/消费 | `POST /quotes`、`/consume`（SessionGuard） | `POST /buyer/quotes`、`/consume`（BuyerSessionGuard 或凭证门禁） |
| Quote 历史 | `GET /quotes/:id/history`（Bearer，无 SessionGuard） | 保持，或改为 buyer token（待裁决） |
| 订单认领 | 无 | `POST /buyer/orders/:orderNo/claim`（邮箱验证 + 风控） |

原则：**新增路由，不改现有路由的 guard**（防止破坏 MED-3 / 已交付 MVP 功能；对齐 01_FOUNDER_DECISIONS §6 禁止事项）。旧路由是否最终下线，属独立决策。

---

## 7. 与冻结约束的兼容性检查

| 冻结项 | 本设计兼容性 |
|---|---|
| 16A Q-A:27-32 Cart 不校验凭证 | 兼容：Buyer Session 只做身份识别，不做 Quote token 门禁 |
| 16A Q-A:32 不改门面 | 兼容：最终消费仍由 `gcos_quote_order_finalize` 承担 |
| 0013 quote_ttl_chk 30min | 不触碰；TTL 变更需 DEC-002 裁决 + 独立授权 |
| 0014 cart_active_buyer_uq | 兼容：Buyer Session 提供稳定 buyer_ref，仍满足 active 唯一 |
| RLS FORCE + gcos_app NOBYPASSRLS | 兼容：业务读仍进 withTenant |
| 无 RLS 凭证表精确键可达 | 兼容：buyer_session 同样设计为无 RLS + 精确键 + 明文不落库 |

---

## 8. 待裁决清单（Design Request）

1. DEC-001：Guest claim 链接 30min / 临时凭证 30 天是否冻结？（当前 `[PROPOSED]`）
2. 是否批准新增 `buyer_session` 表与 `gcos_buyer_session` cookie（新 Migration）？
3. buyer_ref 是否改为服务端派生匿名标识，自报 email 仅作认领联系（修正 C-9）？
4. 路由分离（新增 `/buyer/*`）是否批准；旧 Merchant 路由是否保留过渡期？
5. 认领成功后 buyer_session 与 app_user 的映射关系（是否允许同一 user 多 guest 历史订单合并）？

---

## 9. 停止声明

本文件为架构设计草案，未实施任何源码、Migration、权限或 RLS 变更。完成后停止，等待创始人就 §8 逐项裁决并给出实施授权。
