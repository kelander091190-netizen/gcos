# Order Guest Principal Trust Anchor Architecture Design

**任务编号：** `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-001`  
**任务类型：** `DESIGN ONLY`  
**设计前提：** 创始人已批准 `S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md` 的 **方案 A — 订单侧可信 Guest Principal 锚点**。  
**本文件状态：** `DESIGN COMPLETE — NO IMPLEMENTATION AUTHORIZATION`  
**日期：** 2026-12-01

---

## 1. 结论摘要

本设计把“订单原本属于哪个 Guest Principal”从**事后由客户端 orderNo + email 推断**改为**订单创建事务内由服务端写入可信锚点**。核心结论：

```text
1. 不能修改冻结 0006 / 0013 / 0014。
2. 不能修改 gcos_quote_order_finalize 签名或 intent 白名单。
3. 不能把 buyer_ref 塞进 finalize 的现有 10 个参数。
4. 应在 finalize 成功返回 consumed_order_id 后，由外层 Checkout 编排在同一个应用数据库事务内写入独立 Trust Anchor。
5. Trust Anchor 是订单级、不可变、非 RLS 的精确键信任域；读写必须走受控函数，不允许 gcos_app 直写。
6. 当前 S1 只提供 buyer_ref / Buyer Session，尚未提供订单侧锚点；IR-S1-001 仍需本设计进入实施阶段后关闭。
7. 新增 Migration、新增 SECURITY DEFINER 函数、S2/S5 源码改动、0016/0017 登记执行均不在本 DESIGN ONLY 任务授权内。
```

本设计中的 SQL 片段、调用顺序和字段定义均为**设计草案**，未执行、未写入 Migration、未连接数据库。

---

## 2. 授权边界与口径

### 2.1 已批准方案 A 的准确含义

原决策请求 `S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md:41-46` 对方案 A 的定义是：

```text
在订单创建链路中写入服务端派生的 buyer_ref 与验证状态，认领时查询该锚点。
优点：语义最强，订单与 Guest Principal 有原始绑定。
代价：需要新增 Migration，并改动 Checkout / finalize 传参链；涉及 S2/S5 边界，需单独授权。
```

本任务书明确“依据已批准的方案 A”。但原决策请求文件当前仍保留 `PENDING FOUNDER DECISION`（同文件 `:5`），本任务不改写该文件；其状态归档与索引更新列为 `ORDER_GUEST_TRUST_ANCHOR_OPEN_DECISIONS.md` 的 OD-01。

### 2.2 不能混淆的另一个“方案 A”

`FOUNDER_DECISIONS_FINAL.md:90-98` 已批准 D-7 方案 A：

```text
保留冻结门面；外层同事务补 order_item / order_access，支付成功后补 entitlement；
不修改 finalize 签名、intent 白名单、owner、ACL 或 16A Q-A 冻结边界。
```

本设计继承 D-7 A 的“外层同事务编排”，但不要求扩展 finalize 签名。若实施者试图把 `buyer_ref` 加入 `gcos_quote_order_finalize` 参数，即突破 16A Q-A:32，必须另行书面豁免。

### 2.3 本任务禁止事项执行确认

```text
修改源码: NO
修改 Migration: NO
执行 SQL / Migration: NO
连接 PostgreSQL / Redis / 外部服务: NO
启用真实邮件 / 认领 / 支付: NO
修改 0006 / 0013 / 0014: NO
修改 finalize 签名 / intent 白名单: NO
启动 S2–S8: NO
删除或清理备份: NO
```

---

## 3. 当前真实源码调用链

### 3.1 Quote 创建

入口：`apps/api/src/quote/quote.controller.ts:38-52`，`POST /quotes`，受 `SessionGuard` 保护。  
服务：`apps/api/src/quote/quote.service.ts:133-174`。

关键事实：

```text
tenantId = auth.tenantId（服务端 Session，非客户端）
requestHash = sha256({ productId, regionCode })
quote 写入：INSERT INTO quote ... ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
quote_access 写入通过 pending patch / gcos_quote_access_create
```

证据：`quote.service.ts:62-67,133-174,178-235`，`0013_quote_fee.sql:134,218-234`。

### 3.2 Cart checkout input 只是只读 hand-off

入口：`apps/api/src/cart/cart.controller.ts:44-46,114-118`。  
服务：`apps/api/src/cart/cart.service.ts:226-240`。  
领域：`apps/api/src/cart/cart.domain.ts:409-469`。

```text
注释原文：Read-only hand-off for a future Checkout service. Creates NO order.
buildCheckoutInput 返回 requestHash = quote.requestHash 和 items[]；
isCheckoutReady 只校验锚商品一致，不证明多商品全部有效。
```

因此 Cart 阶段不能写 Trust Anchor，也不能替代 Quote Access 凭证校验（16A Q-A:32）。

### 3.3 Quote 消费 / finalize 是当前唯一 Quote 订单入口

入口：`apps/api/src/quote/quote.controller.ts:54-66`，`POST /quotes/:quoteId/consume`。  
服务：`apps/api/src/quote/quote.service.ts:310-402`。

调用点 `quote.service.ts:372-387`：

```ts
SELECT new_status, consumed_order_id_out, request_hash_out
FROM gcos_quote_order_finalize($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
```

参数来源：

```text
$1 quoteId                       路径参数
$2 auth.tenantId                 SessionGuard
$3 orderId                       newUlid()
$4 orderNo                       GC-YYYYMMDD-XXXXXXXX，应用层生成
$5 dto.buyerEmail.toLowerCase()  客户端 DTO，仅联系方式
$6 quote.product_amount_minor    服务端 Quote 快照
$7/$8 quote 商品快照
$9 hashToken(dto.accessToken)    bearer 凭证摘要
$10 quote.request_hash           持久化 Quote 快照，不是 requestId
```

冻结门面：`infrastructure/db/0013_quote_fee.sql:617-624`：

```sql
gcos_quote_order_finalize(
  p_quote_id CHAR(26), p_tenant_id CHAR(26),
  p_order_id CHAR(26), p_order_no TEXT, p_buyer_email TEXT,
  p_amount_minor BIGINT, p_product_name_snapshot TEXT, p_product_desc_snapshot TEXT,
  p_token_hash CHAR(64), p_request_hash CHAR(64))
RETURNS TABLE(new_status TEXT, consumed_order_id_out CHAR(26), request_hash_out CHAR(64))
```

intent 白名单只在 lookup 函数中：`0013_quote_fee.sql:357-359`，值为 `CONSUME` 和 `HISTORY_READ`。finalize 内部固定用 `CONSUME`（`:634-635`）。本设计不得改变这些值。

### 3.4 finalize 不写完整履约对象

`0013_quote_fee.sql:681-697` 实际写入：

```text
customer_order
quote_order_binding
quote 状态/消费字段
quote_access.history_readable_until
```

未写入：

```text
order_item
order_access
delivery_entitlement
service_fulfillment
order_fulfillment_bridge
Trust Anchor
```

公共店铺路径 `apps/api/src/order/order.service.ts:325-349` 写入：

```text
customer_order + order_item + order_access
```

支付成功后 `order.service.ts:441-462` 写 `delivery_entitlement`。这就是 D-7/S5 要求外层同事务补齐履约缺口的原因。

### 3.5 结论

当前系统存在两个断点：

```text
断点 1：Quote 订单没有 order_item / order_access / entitlement。
断点 2：两条订单路径都没有 buyer_ref 可信锚点。
```

Trust Anchor 必须放在外层同事务编排中，和 D-7 的履约桥接一起实施；不能寄希望于冻结 finalize 自己写入。

---

## 4. Buyer Session 如何安全传递至订单创建事务

### 4.1 唯一可信身份源

Buyer 身份的可信源只有：

```text
gcos_buyer_session Cookie
  → BuyerSessionGuard 解析
  → req.buyer.buyerRef（服务端派生）
  → req.buyer.appUserId（仅已绑定时非空）
```

证据：

- Cookie 常量：`apps/api/src/buyer/buyer.constants.ts:3-4`
- Guard：`apps/api/src/buyer/buyer-session.guard.ts:16-29`
- `req.buyer` 类型：`apps/api/src/buyer/buyer.types.ts:5-12`
- buyerRef 服务端生成：`apps/api/src/buyer/buyer.ulid.ts:32-35`
- 客户端 DTO 明确无 buyerRef：`apps/api/src/buyer/buyer.dto.ts:1-9`

`cart.buyerRef` 当前是 email 小写（`apps/api/src/cart/cart.service.ts:107-119`），不是 `guest_<ULID>` Buyer Principal。**不得把 cart.buyerRef 当 Trust Anchor 输入。**

### 4.2 可安全进入订单事务的参数

允许：

```text
buyer_ref       服务端派生，格式 ^guest_[0-9A-HJKMNP-TV-Z]{26}$
app_user_id     仅 req.buyer.appUserId 且等于 req.auth.userId；未认领为 NULL
email_digest    SHA-256(normalizeEmail(下单联系方式))，不是身份
tenant_id       服务端 store 解析，不接受客户端声明
quote/cart id   服务端 hand-off 快照中的资源标识
```

禁止：

```text
客户端 buyerRef / app_user_id
Buyer session token 明文、CSRF token、csrf_hash
claim token、验证码明文、code_hash
gcos_session / gcos_platform_session token
req.auth.tenantId / role / sessionId 作为 Buyer 身份
orderNo + buyer_email 相等比较作为认领证据
```

### 4.3 三种合法组合

| 场景 | buyer_ref | app_user_id | email |
|---|---|---|---|
| 未认领 Guest 下单 | 服务端 `guest_<ULID>` | NULL | 下单联系方式；仅用于投递/认领，不证明身份 |
| 认领后查看历史订单 | 原始 buyer_ref，不重写 | 已绑定账户，且 `req.buyer.appUserId === req.auth.userId` | 认领验证过的联系方式 |
| 已登录账户直接下单 | 复用已绑定 Buyer Session 的 buyer_ref | 仅来自窄桥 `req.auth.userId` 并一致 | 会话/账户联系方式，仍需规范化 |

正式账户认领窄桥已由 S1 修复实现：只读取 `req.auth.userId`，不读 tenant/role；证据 `buyer.controller.ts:145-161,176-185`。平台 Session 不采用为 Buyer 账户凭证。

### 4.4 传递路径设计

推荐新 Buyer 下单入口：

```text
POST /buyer/checkout/quote
  BuyerSessionGuard → BuyerCsrfGuard → RateLimitGuard
  req.buyer.buyerRef 进入 Checkout orchestrator
  tenant 由 store / quote 服务端解析
```

公开店铺路由 `POST /public/orders` 当前没有 BuyerSessionGuard（`public-order.controller.ts:10-14,43-55`）。因此：

- 若不授权修改公开路由，则公开路径产生的订单必须标记为 legacy unanchored，不能通过本 Trust Anchor 认领。
- 若要求公开路径也产生锚点，需要 Decision Request 决定“是否由下单流程自动签发 Buyer Session 并写 Cookie”；本设计不自行突破。

---

## 5. Trust Anchor 对象设计

### 5.1 设计原则

1. **订单级**：一个订单最多一个有效锚点；多商品由 order_item/quote_line 负责，不由锚点表达。
2. **不可变**：创建时绑定的 buyer_ref、order_id、order_no、tenant_id、email_digest、source_channel 永不更新。
3. **不硬删除**：撤销只能 `ACTIVE → REVOKED`，符合 D-13。
4. **精确键信任域**：表不启用 tenant RLS，读写通过受控函数依据 buyer_ref + order_no 定位；记录 tenant_id 仅用于审计和跨校验。
5. **不重复明文 email**：email 明文继续只存在于冻结的 `customer_order.buyer_email`，锚点只存摘要用于完整性校验。
6. **不依赖 claim_token 作为身份**：claim_token 是 30min 的一次性验证凭证；Trust Anchor 是订单原始归属事实。

### 5.2 建议表：`public.guest_order_trust_anchor`

以下为设计草案，不是本任务执行的 SQL：

```sql
CREATE TABLE public.guest_order_trust_anchor (
  id                  CHAR(26)     PRIMARY KEY,
  order_id            CHAR(26)     NOT NULL,
  order_no            TEXT         NOT NULL,
  tenant_id           CHAR(26)     NOT NULL,
  buyer_ref           TEXT         NOT NULL,
  created_app_user_id CHAR(26)     NULL REFERENCES public.app_user(id),
  email_digest        CHAR(64)     NOT NULL,
  email_verified      BOOLEAN      NOT NULL DEFAULT FALSE,
  source_channel      TEXT         NOT NULL,
  quote_id            CHAR(26)     NULL,
  checkout_attempt_id CHAR(26)     NULL,
  anchor_digest       CHAR(64)     NOT NULL,
  anchor_state        TEXT         NOT NULL DEFAULT 'ACTIVE',
  revocation_reason   TEXT         NULL,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  revoked_at          TIMESTAMPTZ  NULL,

  CONSTRAINT guest_order_trust_anchor_ref_chk
    CHECK (buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT guest_order_trust_anchor_email_digest_chk
    CHECK (email_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT guest_order_trust_anchor_digest_chk
    CHECK (anchor_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT guest_order_trust_anchor_order_no_chk
    CHECK (order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'),
  CONSTRAINT guest_order_trust_anchor_state_chk
    CHECK (anchor_state IN ('ACTIVE','REVOKED')),
  CONSTRAINT guest_order_trust_anchor_source_chk
    CHECK (source_channel IN ('QUOTE_CHECKOUT','PUBLIC_BUYER_ORDER')),

  CONSTRAINT guest_order_trust_anchor_order_uq
    UNIQUE (order_id, tenant_id),
  CONSTRAINT guest_order_trust_anchor_order_no_uq
    UNIQUE (order_no),
  CONSTRAINT guest_order_trust_anchor_order_fk
    FOREIGN KEY (order_id, tenant_id)
      REFERENCES public.customer_order(id, tenant_id),
  CONSTRAINT guest_order_trust_anchor_order_no_fk
    FOREIGN KEY (order_no) REFERENCES public.customer_order(order_no),
  CONSTRAINT guest_order_trust_anchor_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES public.tenant(id)
);

CREATE INDEX guest_order_trust_anchor_buyer_idx
  ON public.guest_order_trust_anchor (buyer_ref, created_at DESC);
CREATE INDEX guest_order_trust_anchor_order_idx
  ON public.guest_order_trust_anchor (tenant_id, order_no);
```

字段说明：

- `created_app_user_id`：下单当时的正式账户绑定；认领成功后**不更新此字段**。账户查看历史订单通过 `buyer_identity_link.app_user_id → buyer_ref → anchor` 完成。
- `email_verified`：来自下单时 Buyer Session 的验证状态；认领仍必须完成一次 email-code 验证。
- `anchor_digest`：以规范 JSON 计算 SHA-256，输入固定为：
  ```text
  order_id, order_no, tenant_id, buyer_ref, created_app_user_id,
  email_digest, email_verified, source_channel, quote_id, checkout_attempt_id
  ```
  null 使用显式 null，不使用字符串拼接。
- `checkout_attempt_id` 可为 NULL；S4 未实施前不建立外键，S4 实施后再以独立 Migration 添加。

### 5.3 RLS 与 ACL

建议：

```text
RLS: DISABLED（与 quote_access / order_access 一样属于精确键信任域）
REVOKE ALL ON TABLE ... FROM PUBLIC;
不授予 gcos_app SELECT / INSERT / UPDATE / DELETE 表权限；
只授予 gcos_app EXECUTE 于受控函数。
```

理由：认领发生在 Buyer 侧，没有商户 `app.tenant_id` 上下文；如果对锚点表启用 tenant RLS，合法认领会被 RLS 阻断，除非通过函数临时设置租户上下文。采用非 RLS 精确键域可避免跨租户 Cookie 枚举，因为函数只按服务端 `buyer_ref` + `order_no` 定位，并校验订单租户一致。

若创始人要求锚点表必须启用 tenant RLS，则需另行决策；函数内必须先从锚点记录读取 tenant_id，再 `set_config('app.tenant_id', tenant_id, true)` 后校验订单。

### 5.4 受控函数草案

需要三个新增函数；均为设计草案：

```text
gcos_guest_order_trust_anchor_create(
  p_order_id, p_order_no, p_tenant_id, p_buyer_ref,
  p_created_app_user_id, p_email_digest, p_email_verified,
  p_source_channel, p_quote_id, p_checkout_attempt_id)
RETURNS anchor id / digest

gcos_guest_order_trust_anchor_lookup(
  p_buyer_ref, p_order_no)
RETURNS anchor_id, order_id, tenant_id, email_digest,
        created_app_user_id, email_verified, anchor_state, buyer_email

gcos_guest_order_trust_anchor_revoke(
  p_buyer_ref, p_order_no, p_reason)
RETURNS new state
```

函数安全约束：

```text
LANGUAGE plpgsql
SECURITY DEFINER
OWNER = gcos_s1_owner
SET search_path = pg_catalog, public, pg_temp
REVOKE ALL FROM PUBLIC
GRANT EXECUTE TO gcos_app
```

create 函数必须验证：

```text
1. buyer_ref 格式合法。
2. order_no 格式合法。
3. tenant_id 与当前 app.tenant_id 一致。
4. (order_id, tenant_id) 与 customer_order 一致。
5. order_no 与 customer_order 一致。
6. created_app_user_id 只能为 NULL 或合法 app_user；调用方已做 req.buyer/req.auth 一致性检查。
7. email_digest 为 64 位小写 hex。
8. 重复调用时比较 anchor_digest；相同则幂等返回，不同则抛出确定性冲突。
```

lookup 函数必须验证：

```text
1. buyer_ref 来自服务端 req.buyer，不来自 DTO。
2. order_no 必须匹配锚点。
3. anchor_state = ACTIVE。
4. 用锚点 tenant_id 设置事务内 app.tenant_id 后读取 customer_order.buyer_email。
5. 不向客户端返回 email 明文；只向服务端 claim service 返回用于投递的内部值。
```

revoke 函数只允许 `ACTIVE → REVOKED`，不删除行。

### 5.5 不可变触发器草案

新增一个非 SECURITY DEFINER 的 trigger guard（设计草案）：

```text
BEFORE UPDATE OR DELETE ON guest_order_trust_anchor
DELETE: 总是拒绝
UPDATE: 仅允许 anchor_state ACTIVE→REVOKED，并允许 revoked_at / revocation_reason / updated_at 变化
所有绑定字段变化一律拒绝
```

绑定字段包括：

```text
id, order_id, order_no, tenant_id, buyer_ref, created_app_user_id,
email_digest, email_verified, source_channel, quote_id,
checkout_attempt_id, anchor_digest, created_at
```

---

## 6. 同事务编排

### 6.1 Quote Checkout 路径（推荐）

```text
HTTP POST /buyer/checkout/quote
  BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard
  ↓
服务端读取 Cart / Quote 快照；tenant 由 store 解析
  ↓
BEGIN / withTenant(tenantId, userId?)
  1) checkout_attempt pending（S4；若未实施则跳过）
  2) 调用 gcos_quote_order_finalize(既有 10 参数，签名不变)
     → customer_order + quote_order_binding + quote consume
     → consumed_order_id_out
  3) 调用 gcos_guest_order_trust_anchor_create(...)
     → buyer_ref 来自 req.buyer
  4) INSERT order_item[]（S5；数量/多行来自 quote_line v2 或当前快照）
  5) INSERT order_access（token_hash，不外泄）
  6) INSERT order_fulfillment_bridge(order_id, quote_id, anchor_id, ...)
  7) UPDATE checkout_attempt → succeeded（S4）
COMMIT
任一步失败 → ROLLBACK，包括 quote consume 与 customer_order。
```

关键：步骤 2 之后的锚点写入与 finalize 处在同一事务。应用拿到的 `orderNo` 是调用 finalize 前自己生成的，因此无需修改 finalize 返回签名。

### 6.2 公共 Buyer 订单路径（需授权）

```text
POST /buyer/orders（新增，需 S2/D-5 授权）
  BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard
  ↓
BEGIN / withTenant
  1) 服务端解析 store/product/file 快照
  2) INSERT customer_order + order_item + order_access
  3) 调用 gcos_guest_order_trust_anchor_create(...)
COMMIT
```

若继续使用 `POST /public/orders` 且不引入 Buyer Session，则不能写可信锚点。该路径应被视为 legacy unanchored，不能通过 Trust Anchor 认领。

### 6.3 Buyer 绑定与认领的关系

订单创建时：

```text
写 guest_order_trust_anchor = 原始归属绑定
不写 buyer_identity_link（除非该 buyer_ref 已在先前完成认领）
```

认领时：

```text
1. req.buyer.buyerRef 服务端来自 Buyer Cookie
2. lookup(buyerRef, orderNo) 校验锚点 ACTIVE
3. 读取 order.buyer_email 仅用于发送验证码
4. email-code 验证成功
5. 同一事务内 INSERT buyer_identity_link
6. UPDATE buyer_session.app_user_id / email_verified_at
7. 写 buyer_audit_log
```

认领成功后锚点不变；账户查看历史订单走 `app_user_id → buyer_ref → anchor` 的只读解析。

---

## 7. 对冻结 finalize 门面的保持方式

```text
gcos_quote_order_finalize 参数: 不改
gcos_quote_access_lookup intent 白名单: 不改
0013 / patch / 0014 / 0006 文件: 不改
owner / ACL / search_path（既有 27 函数）: 不改
Cart 侧凭证校验: 不新增
```

外层只处理冻结门面无法表达的多行/跨领域事实：

```text
Trust Anchor
order_item[]
order_access
order_fulfillment_bridge
checkout_attempt 状态
```

这符合 D-7 已批准 A 的“外层同事务补齐”，不是凭证旁路。若实施中需要让 finalize 接收 buyer_ref 或写锚点，必须提交书面豁免。

---

## 8. 兼容性分析

| 主题 | 设计结论 |
|---|---|
| 多商品订单 | 锚点是订单级，不表达行项目。多商品必须由 `quote_line` v2 / `order_item[]` / `order_fulfillment_bridge` 保证；当前 requestHash v1 不含数量，本设计不修复该缺口。 |
| 数字商品 | 锚点不影响下载门禁。下载仍需 order paid + `order_access` + `delivery_entitlement` + 文件安全校验。 |
| 数字服务 | S6 `service_fulfillment` 可通过 anchor 找到 Buyer Principal，但服务状态机不属于本设计。 |
| 历史订单 | D-8 已批准“历史 buyer_ref 不重写”。历史订单没有 anchor，默认不可通过本 Trust Anchor 认领。任何回填/追溯认领必须另行裁决。 |
| 正式账户认领 | 一 `buyer_ref` 最多绑定一个 `app_user_id`；一 `app_user_id` 可关联多个独立验证的 buyer_ref。认领只写 `buyer_identity_link`，不改写 anchor。 |
| 已登录账户下单 | 必须使用已绑定 Buyer Session 的 buyer_ref；不得用 `req.auth` 直接合成 Buyer 身份。 |
| 匿名公开订单 | 未授权引入 Buyer Session 前不得产生可信 anchor。 |

---

## 9. 重试、回滚、并发与幂等

### 9.1 重试与幂等

- 推荐以 D-4 `checkout_attempt` 为幂等入口，scope = `(buyer_ref, idempotency_key)`。
- 同 key + 同 fingerprint：返回首次结果，不创建第二个订单或锚点。
- 同 key + 不同 fingerprint：409，不覆盖首次结果。
- pending 超时窗口尚未冻结，S4 实施前必须取得书面值；本设计不选择数值。
- Anchor create 函数自身也做二次幂等：同一 `(order_id, tenant_id)` 重放时比较 `anchor_digest`；相同返回成功，不同抛确定性冲突。

### 9.2 事务回滚

```text
finalize 成功但 anchor 失败 → 整个事务回滚 → quote 不被消费、订单不存在
anchor 成功但 order_item 失败 → 整个事务回滚
checkout_attempt succeeded 失败 → 整个事务回滚
```

禁止“先提交订单再补锚点”。

### 9.3 并发

- 订单创建并发：依赖 checkout_attempt 唯一键和 anchor `(order_id, tenant_id)` 唯一键；真实并发必须验证。
- 认领并发：沿用 S1 修复的 advisory lock 顺序（buyer_ref → order_no），并先查 anchor 再发码。
- 锚点撤销并发：只允许一次 ACTIVE→REVOKED，重复撤销幂等返回当前状态。
- Fake Pool 顺序模拟不得替代真实 PostgreSQL 并发验收。

---

## 10. RLS、列级权限、不可变性与真实验收

### 10.1 设计态安全不变量

```text
gcos_app 不能直接 INSERT / UPDATE / DELETE / SELECT guest_order_trust_anchor
gcos_app 只能 EXECUTE 三个受控函数
锚点绑定字段不可变
锚点不可硬删除
撤销只改状态/原因/时间
lookup 只按服务端 buyer_ref + order_no 定位
```

### 10.2 与 0015 的硬冲突

0015 对 public schema 中 27 个 SECURITY DEFINER 函数做精确集合断言（`0015_security_definer_owner_hardening.sql:391-397`），并对允许/禁止 gcos_app EXECUTE 的函数做双断言（`:487-545`）。

新增三个 DEFINER 函数会把集合变成 30 个，必须：

```text
单独授权新的安全基线；或
由创始人裁决不使用 DEFINER 函数而接受应用直写信任事实的风险；或
选择其他经裁决的受控写入机制。
```

本设计不修改 0015，也不修改 `postgres_security_acceptance.sql`。

### 10.3 真实 PostgreSQL 验收方案（本任务未执行）

| 类别 | 验收项 |
|---|---|
| 结构 | information_schema 列类型/可空/默认值；pg_constraint 唯一键/FK/CHECK；pg_indexes |
| RLS | `pg_class.relrowsecurity/relforcerowsecurity` 与 `pg_policies`；若采用非 RLS，断言 relrowsecurity=false 且函数入口受控 |
| 函数 | `pg_proc.prosecdef`、owner、`proconfig = search_path`、精确函数集合、ACL |
| 权限 | gcos_app 对表无 DML；对函数有 EXECUTE；负向直写必须权限拒绝 |
| 不可变 | UPDATE 绑定字段被拒绝；DELETE 被拒绝；ACTIVE→REVOKED 成功且幂等 |
| 幂等 | 同 order 重复 create 返回同 anchor；不同 digest 冲突；同 checkout key 重放不新建订单 |
| 回滚 | 注入 anchor 失败、order_item 失败、bridge 失败，验证 quote 未消费且订单不存在 |
| 认领 | buyer_ref 匹配才返回锚点；错 orderNo、错 tenant、REVOKED 均拒绝；email-code 仍必需 |
| 账本 | 新 Migration SHA 与 registry 一致；无 UNKNOWN；DOWN 顺序反向；0016/0017 状态符合授权 |
| 并发 | 真实多连接并发创建与认领，验证无双订单、双锚点、身份分叉或死锁 |

---

## 11. S1 / S2 / S5 依赖与阶段划分

| 阶段 | 本设计中的角色 | 当前状态 |
|---|---|---|
| S1 | 提供 Buyer Session、buyer_ref、claim/identity-link 与账户边界；IR-S1-001 由本设计进入实施后关闭 | 源码修复 PARTIAL；独立复核仍必需；0016/0017 未执行 |
| S2 | 新增 `/buyer/carts`、`/buyer/quotes`，把服务端 buyer_ref 传入 hand-off/checkout | NOT AUTHORIZED |
| S3 | quote_line + requestHash v2，解决多商品/数量完整性 | NOT AUTHORIZED |
| S4 | checkout_attempt 幂等与 pending 超时窗口 | NOT AUTHORIZED；pending 值未冻结 |
| S5 | finalize 外层同事务编排，写 order_item/order_access/bridge/entitlement；本 Trust Anchor 最适合在此落地 | NOT AUTHORIZED |
| S6 | 数字服务履约状态；读取 anchor 找到 Buyer Principal | NOT AUTHORIZED |

推荐实施顺序：

```text
T0 本设计完成（DESIGN ONLY）
T1 创始人裁决开放问题并给出实施授权
T2 登记并执行 0016/0017；登记新 Trust Anchor Migration；更新 DEFINER 基线
T3 S2/S3/S4 源码前置接线
T4 S5 同事务写 Anchor + 履约桥接
T5 真实 PostgreSQL / Redis / HTTP 验收，独立复核
```

---

## 12. 最终状态

```text
DESIGN: COMPLETE
SOURCE CHANGES: NONE
MIGRATION CHANGES: NONE
SQL / DB / REDIS / EXTERNAL SERVICES: NOT USED
FROZEN FILES: UNCHANGED
FINALIZE SIGNATURE: UNCHANGED
INTENT WHITELIST: UNCHANGED
S2–S8: NOT AUTHORIZED
IMPLEMENTATION: BLOCKED PENDING FOUNDER AUTHORIZATION
```

本设计不得解释为实施授权，也不得解释为 S1 最终通过。完成后停止，等待创始人审查。
