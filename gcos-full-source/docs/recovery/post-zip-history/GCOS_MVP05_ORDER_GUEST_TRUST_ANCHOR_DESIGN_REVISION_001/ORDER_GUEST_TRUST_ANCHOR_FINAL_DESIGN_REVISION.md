# GCOS Order Guest Principal Trust Anchor — Final Design Revision

**任务编号：** `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-REVISION-001`  
**任务类型：** `DESIGN REVISION ONLY`  
**修订对象：** `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-001`  
**批准依据：** 创始人已正式批准方案 A — 订单侧可信 Guest Principal 锚点  
**本文件状态：** `DESIGN REVISION COMPLETE — NO IMPLEMENTATION AUTHORIZATION`  
**日期：** 2026-12-01

---

## 1. 修订结论摘要

本修订只解决四项问题，并把原设计的四份文档合并为一份最终设计报告：

1. **决策归档**：保留原 `S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md` 的历史 `PENDING FOUNDER DECISION` 状态不改写；在本报告新增独立批准归档记录，记录创始人已正式批准方案 A。历史快照与当前批准事实并存，不覆盖、不伪造签名。
2. **0015 安全基线**：确认新增三个 `SECURITY DEFINER` 函数会与 0015 的 27 函数精确集合断言冲突。推荐新基线 `DEF-30 / EXEC-24 / TEST-0`，通过后续授权的安全基线转换更新 G12 验收，不修改 0015 原文件。
3. **订单关联完整性**：把原设计的两个独立外键修订为**单一复合外键**，目标为 `customer_order(id, order_no, tenant_id)` 的新增唯一索引；由数据库保证 `order_id`、`order_no`、`tenant_id` 同指一笔订单，不再依赖应用层校验。
4. **公开购买路径**：推荐 D-5 对齐方案 — 公开店铺浏览保持匿名；可认领订单必须走新增 `/buyer/orders`，先通过现有 `POST /buyer/session` 建立 Buyer Session；旧 `POST /public/orders` 明确保留为 legacy unanchored，不静默产生可信锚点。

```text
设计修订: COMPLETE
源码修改: NONE
Migration 修改: NONE
数据库 / Redis: NOT USED
实施授权: PENDING SEPARATE FOUNDER AUTHORIZATION
S1 最终通过: NOT CLAIMED
```

本报告中的 DDL、函数签名、调用顺序与验收矩阵均为**设计草案**，未执行、未写入 Migration、未连接数据库。

---

## 2. 冻结边界与授权门禁

### 2.1 必须保持的冻结边界

```text
不修改 0006_orders_delivery.sql
不修改 0013_quote_fee.sql
不修改 0013_quote_access_write.patch.sql
不修改 0014_cart.sql / 0014a_cart_guard_fix.sql
不修改 0015_security_definer_owner_hardening.sql
不修改 gcos_quote_order_finalize 的 10 参数签名
不修改 gcos_quote_access_lookup 的 CONSUME / HISTORY_READ intent 白名单
不把客户端提交的 buyer_ref 当作可信身份
不把 orderNo + email 相等比较当作认领证据
不自动回填历史订单的 buyer_ref 或 Trust Anchor
不改变 D-4 pending 超时窗口未冻结的事实
不启动 S2–S8
```

### 2.2 与 FINAL-1.0 的关系

`FOUNDER_DECISIONS_FINAL.md` 已归档创始人 2026-12-01 书面裁决：

> 全部按推荐方案批准，D-2、D-4采用上述明确参数，D-8允许一个账户关联多个经过独立验证的Guest Principal；D-7增加同事务一致性要求。D-9仅批准架构，不授权实施。

本修订继承其中三项直接相关边界：

| 决策 | 本修订中的落实 |
|---|---|
| D-5 | 新增 `/buyer/*` 路由承载 Buyer Session；旧公开路由保留过渡，不修改其 guard |
| D-7 | finalize 仍是唯一冻结消费门禁；外层同事务补 order_item / order_access / bridge / anchor |
| D-9 | 本设计不构成 S2–S8 实施授权；每个后续任务仍需单独书面授权 |

### 2.3 本任务实际执行边界

```text
修改应用源码: NO
修改测试源码: NO
创建或修改 Migration: NO
执行 SQL / Migration: NO
连接 PostgreSQL / Redis / 外部服务: NO
启用真实邮件 / 认领 / 支付 / Provider: NO
删除或清理备份: NO
```

---

## 3. 创始人决策归档记录及状态核对

### 3.1 历史文件保留事实

原决策请求文件：

```text
docs/recovery/post-zip-history/GCOS_MVP05_S1_BUYER_GUEST_SESSION_FINDINGS_REPAIR_001/S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md
```

修订前 SHA-256：

```text
b954f712d5be3577e2b403f6c4cbde880925e044cd488020e11161bc4c2e5428
```

该文件第 5 行仍为：

```text
状态：PENDING FOUNDER DECISION — 本文件不构成实施授权。
```

本任务**不覆盖、不改写、不删除**该文件。它是决策请求提出时的历史快照，保留 `PENDING` 是正确的历史事实。

### 3.2 新增批准归档记录

| 字段 | 归档内容 |
|---|---|
| 归档编号 | `FOUNDER-APPROVAL-ARCHIVE-TRUST-ANCHOR-A-001` |
| 批准对象 | `S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md` 方案 A — 订单侧可信 Guest Principal 锚点 |
| 批准事实 | 创始人已正式批准方案 A；由 `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-REVISION-001` 任务书明确载明 |
| 方案 A 原文 | 「在订单创建链路中写入服务端派生的 `buyer_ref` 与验证状态，认领时查询该锚点。」 |
| 证据等级 | `TASK-DECLARED FOUNDER APPROVAL` — 任务书载明的创始人批准记录 |
| 签名处理 | 本任务未收到新的签署栏、签名图像或签署日期；不伪造签名、不补写签署人 |
| 历史文件处理 | 原 DR-001 保留 `PENDING FOUNDER DECISION`，作为提出时快照 |
| 当前操作状态 | 方案 A 是设计与后续实施任务的可引用依据；仍不等于源码、Migration 或运行态授权 |
| 对 IR-S1-001 的影响 | 修复方向已获批准；源码闭合和 S1 最终通过仍需实施、运行态验证和独立复核 |

### 3.3 状态冲突消解

```text
历史层：DR-001 = PENDING FOUNDER DECISION（提出时快照，保留）
批准层：FOUNDER-APPROVAL-ARCHIVE-TRUST-ANCHOR-A-001 = APPROVED（本任务书载明）
实施层：PENDING SEPARATE FOUNDER AUTHORIZATION（未改变）
```

因此不存在需要改写历史文件来消除的冲突。后续审计应同时引用历史 DR-001 SHA 与本归档编号，不得把 DR-001 的 `PENDING` 改写为 `APPROVED`。

### 3.4 原开放决策状态核对

| 编号 | 原状态 | 本修订后的记录状态 |
|---|---|---|
| OD-01 方案 A 批准归档 | PENDING FOUNDER DECISION RECORD | `ARCHIVED — APPROVED BY TASK DECLARATION`；原文件未改 |
| OD-02 实施阶段归属 | PENDING | `DESIGN RECOMMENDATION: S5 子任务，前置 S2/S3/S4`；实施仍 PENDING |
| OD-03 Migration 编号与账本 | PENDING | `DESIGN REQUIREMENT: 新 Migration 必须晚于 0015 并登记 SHA`；实施仍 PENDING |
| OD-04 DEFINER 基线 27→30 | PENDING | `DESIGN RESOLVED: DEF-30 / EXEC-24 / TEST-0`；基线更新授权仍 PENDING |
| OD-05 RLS 模型 | PENDING | `DESIGN RECOMMENDATION: 非 RLS 精确键信任域`；授权仍 PENDING |
| OD-06 公开购买路径 | PENDING | `DESIGN RECOMMENDATION: /buyer/orders + legacy unanchored`；授权仍 PENDING |
| OD-07 email 存储与验证 | PENDING | `DESIGN FIXED: 只存 email_digest；明文只在冻结订单表` |
| OD-08 历史订单 | PENDING | `DESIGN FIXED: 不回填、不可通过 anchor 认领` |
| OD-09 正式账户认证 | PENDING | `DESIGN FIXED: 当前只取 req.auth.userId 窄桥` |
| OD-10 D-4 pending 超时 | PENDING | 保持 PENDING；本任务不选择数值 |
| OD-11 多商品前置 | PENDING | 保持 PENDING；S3 仍为 S5 前置 |
| OD-12 bridge 是否记录 anchor_id | PENDING | `DESIGN RECOMMENDATION: 记录 anchor_id`；授权仍 PENDING |

---

## 4. Trust Anchor 最终表结构与约束设计

### 4.1 原设计的关键修订

原设计的两个独立外键：

```sql
FOREIGN KEY (order_id, tenant_id) REFERENCES customer_order(id, tenant_id)
FOREIGN KEY (order_no) REFERENCES customer_order(order_no)
```

**不足**：它们只能分别证明 `(order_id, tenant_id)` 存在、以及 `order_no` 存在，不能证明三者属于同一笔订单。例如 `order_id/tenant_id` 指向订单 A、`order_no` 指向订单 B 时，两个外键仍可能全部通过。

最终设计改为**单一复合外键**：

```sql
FOREIGN KEY (order_id, order_no, tenant_id)
  REFERENCES customer_order(id, order_no, tenant_id)
  MATCH FULL
  ON UPDATE RESTRICT
  ON DELETE RESTRICT
```

### 4.2 新增引用目标索引

PostgreSQL 复合外键的被引用列必须有唯一约束或唯一索引。`customer_order` 已有 `PRIMARY KEY(id)`、`UNIQUE(order_no)`、`UNIQUE(id, tenant_id)`，但没有覆盖 `(id, order_no, tenant_id)` 的单一唯一对象。

因此新 Trust Anchor Migration 必须先创建：

```sql
-- 设计草案；未执行。不得写入 0006 原文件。
CREATE UNIQUE INDEX customer_order_id_no_tenant_uq
  ON public.customer_order (id, order_no, tenant_id);
```

说明：

- 这是**新增数据库对象**，不是修改 `0006_orders_delivery.sql` 原文。
- `id` 已是主键，因此该索引在业务上冗余，但作为复合外键目标是必要的。
- 该动作需在实施授权和 Migration 账本登记后执行；本任务仅设计。
- DOWN 中必须在删除依赖表后按反向顺序删除该索引；生产环境不得借 DOWN 绕过 D-13 硬删除禁令。

### 4.3 最终表 DDL 草案

```sql
-- 设计草案；未执行。
CREATE TABLE public.guest_order_trust_anchor (
  id                  CHAR(26)     NOT NULL,
  order_id            CHAR(26)     NOT NULL,
  order_no            TEXT         NOT NULL,
  tenant_id           CHAR(26)     NOT NULL,
  buyer_ref           TEXT         NOT NULL,
  created_app_user_id CHAR(26)     NULL,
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

  CONSTRAINT guest_order_trust_anchor_pkey
    PRIMARY KEY (id),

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
  CONSTRAINT guest_order_trust_anchor_lifecycle_chk
    CHECK (
      (anchor_state = 'ACTIVE'
       AND revoked_at IS NULL
       AND revocation_reason IS NULL)
      OR
      (anchor_state = 'REVOKED'
       AND revoked_at IS NOT NULL
       AND revocation_reason IS NOT NULL)
    ),
  CONSTRAINT guest_order_trust_anchor_source_chk
    CHECK (
      (source_channel = 'QUOTE_CHECKOUT'     AND quote_id IS NOT NULL)
      OR
      (source_channel = 'PUBLIC_BUYER_ORDER' AND quote_id IS NULL)
    ),

  CONSTRAINT guest_order_trust_anchor_order_uq
    UNIQUE (order_id, order_no, tenant_id),
  CONSTRAINT guest_order_trust_anchor_order_no_uq
    UNIQUE (order_no),

  CONSTRAINT guest_order_trust_anchor_order_triple_fk
    FOREIGN KEY (order_id, order_no, tenant_id)
      REFERENCES public.customer_order(id, order_no, tenant_id)
      MATCH FULL
      ON UPDATE RESTRICT
      ON DELETE RESTRICT,
  CONSTRAINT guest_order_trust_anchor_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES public.tenant(id),
  CONSTRAINT guest_order_trust_anchor_app_user_fk
    FOREIGN KEY (created_app_user_id) REFERENCES public.app_user(id)
);

CREATE INDEX guest_order_trust_anchor_buyer_idx
  ON public.guest_order_trust_anchor (buyer_ref, anchor_state, created_at DESC);

CREATE INDEX guest_order_trust_anchor_order_idx
  ON public.guest_order_trust_anchor (tenant_id, order_no);
```

### 4.4 字段语义

| 字段 | 语义 |
|---|---|
| `id` | 锚点自身 ULID；不参与订单业务编号 |
| `order_id` / `order_no` / `tenant_id` | 三元组共同指向同一笔 `customer_order`，由复合 FK 保证 |
| `buyer_ref` | 服务端派生的 `guest_<ULID>`；只来自 Buyer Session，不接受客户端 DTO |
| `created_app_user_id` | 下单当时已合法绑定的正式账户；认领成功后不改写 |
| `email_digest` | `SHA-256(normalizeEmail(...))`；用于完整性校验，不是身份凭证 |
| `email_verified` | 下单时 Buyer Session 的验证状态；不替代认领验证码 |
| `source_channel` | `QUOTE_CHECKOUT` 或 `PUBLIC_BUYER_ORDER` |
| `quote_id` | Quote 路径必填；公开 Buyer 订单路径必须为空 |
| `checkout_attempt_id` | S4 实施后接入；当前允许为空且不建外键 |
| `anchor_digest` | 绑定字段的规范 JSON SHA-256；用于幂等与冲突判定 |
| `anchor_state` | `ACTIVE` / `REVOKED`；只有状态迁移，无硬删除 |
| `revocation_reason` / `revoked_at` | 撤销审计；REVOKED 时必填 |
| `created_at` / `updated_at` | 创建与最后状态变更时间 |

### 4.5 `anchor_digest` 规范

固定字段顺序，null 显式写入，不做字符串拼接：

```text
order_id
order_no
tenant_id
buyer_ref
created_app_user_id
email_digest
email_verified
source_channel
quote_id
checkout_attempt_id
```

重复 create 时使用同一 digest 做幂等比较；digest 不同则确定性冲突，不覆盖原锚点。

---

## 5. 0015 安全基线兼容设计

### 5.1 当前 0015 硬事实

只读核对 `infrastructure/db/0015_security_definer_owner_hardening.sql`：

| 位置 | 当前断言 |
|---|---|
| `:354-382` | 27 个精确 `to_regprocedure` OID 数组 |
| `:391-397` | public schema 中 `prosecdef` 函数数必须等于 27 |
| `:399-405` | 27 个目标函数必须都是 SECURITY DEFINER |
| `:407-413` | 不得存在数组外的 SECURITY DEFINER 函数 |
| `:415-458` | 27 个函数 owner 精确映射，owner 不得为 superuser |
| `:460-481` | PUBLIC / `gcos_test_app` 不得显式持有 EXECUTE |
| `:487-494` | `gcos_app` effective EXECUTE 数必须等于 21 |
| `:498-527` | 21 个允许函数的逐项正向 EXECUTE 断言 |
| `:529-545` | 6 个禁止函数的逐项负向 EXECUTE 断言 |
| `:547-554` | `gcos_test_app` 对所有 DEFINER 的 EXECUTE 数必须为 0 |
| `:556-596` | 27 个函数的 `proconfig` 精确匹配 |

`infrastructure/db/postgres_security_acceptance.sql` 的 G12 部分镜像上述 27/21 基线；本任务不修改这两个文件。

### 5.2 新增函数推荐

| 函数 | 参数签名 | Owner | 权限 |
|---|---|---|---|
| `gcos_guest_order_trust_anchor_create` | `(CHAR(26), TEXT, CHAR(26), TEXT, CHAR(26), CHAR(64), BOOLEAN, TEXT, CHAR(26), CHAR(26))` | `gcos_s1_owner` | `gcos_app` EXECUTE |
| `gcos_guest_order_trust_anchor_lookup` | `(TEXT, TEXT)` | `gcos_s1_owner` | `gcos_app` EXECUTE |
| `gcos_guest_order_trust_anchor_revoke` | `(TEXT, TEXT, TEXT)` | `gcos_s1_owner` | `gcos_app` EXECUTE |

三个函数均为：

```text
LANGUAGE plpgsql
SECURITY DEFINER
OWNER gcos_s1_owner（非 superuser）
SET search_path = pg_catalog, public, pg_temp
REVOKE ALL FROM PUBLIC, gcos_test_app
GRANT EXECUTE TO gcos_app
```

不可变触发器函数：

```text
gcos_guest_order_trust_anchor_immutable_guard()
必须 SECURITY INVOKER（prosecdef = false）
不得进入 SECURITY DEFINER 计数
```

这一点必须明确断言；否则计数会变成 31，新基线 30 失配。

### 5.3 新安全基线

本修订推荐：

```text
DEFINER 函数总数:        27 → 30
gcos_app EXECUTE 数:     21 → 24
gcos_test_app EXECUTE:   0（不变）
PUBLIC EXECUTE:          0（不变）
新函数 search_path:      pg_catalog, public, pg_temp
新函数 owner:            gcos_s1_owner（非 superuser）
```

命名：`DEF-30 / EXEC-24 / TEST-0`。

若后续决定 `revoke` 仅允许运维域调用，可改为 `DEF-30 / EXEC-23 / TEST-0`，并把 revoke 加入 `gcos_app` 负向列表；但这属于新决策，不是本默认的默认方案。

### 5.4 基线更新策略

1. **0015 原文件不改**。它在步骤 17 执行时仍应看到 27 个函数并通过。
2. Trust Anchor Migration 必须排在 0015 之后；若有人在新增函数后重跑 0015，0015 应 fail closed，这是预期行为。
3. 在实施授权中单独批准 `postgres_security_acceptance.sql` 的新版本：
   - `v_expected_oids` 增加三个新函数，长度 30；
   - `v_count <> 27` 改为 `v_count <> 30`；
   - `gcos_app EXECUTE count <> 21` 改为 `<> 24`；
   - 21 项正向 EXECUTE 列表增加三个新签名，形成 24 项；
   - owner 映射增加三项；
   - search_path 映射增加三项；
   - 负向 6 项保持不变；
   - `gcos_test_app = 0` 保持不变；
   - 增加触发器函数 `prosecdef = false` 断言。
4. 新 Migration 账本中的 SHA 必须登记；不得通过删除 0015 断言、放宽 count、或把新函数设为 invoker-rights 来规避基线。
5. 若创始人拒绝 DEF-30，则 Trust Anchor 不得实施；不得退回 `gcos_app` 直写信任事实的弱方案。

### 5.5 函数内部安全要求

#### create

```text
1. buyer_ref 格式合法。
2. order_no 格式合法。
3. current_setting('app.tenant_id', true) 必须等于 p_tenant_id；缺失即拒绝。
4. 在同一 RLS 租户上下文下确认 customer_order 中
   id = p_order_id AND order_no = p_order_no AND tenant_id = p_tenant_id 的行存在。
5. created_app_user_id 为 NULL 或 app_user 中存在；req.buyer/req.auth 一致性由应用层保证。
6. email_digest / anchor_digest 为 64 位小写 hex。
7. source_channel 与 quote_id 空值规则一致。
8. 已存在同订单锚点时比较 anchor_digest：相同幂等返回，不同确定性冲突。
9. 并发 UNIQUE 冲突时重新读取并比较 digest，不得覆盖。
```

#### lookup

```text
1. buyer_ref 来自服务端 req.buyer，order_no 来自请求参数。
2. 只查找 buyer_ref + order_no + ACTIVE 的锚点。
3. 未命中时返回空集；不返回订单是否存在、是否属于他人等差异信息。
4. 命中后读取锚点 tenant_id，临时设置 app.tenant_id 后读取 customer_order.buyer_email。
5. 函数退出前恢复原 app.tenant_id；异常路径也必须恢复。
6. buyer_email 只供服务端 claim service 投递验证码，不进入客户端响应与日志。
```

#### revoke

```text
1. 只按 buyer_ref + order_no 定位，禁止仅凭 order_no 撤销。
2. 只允许 ACTIVE → REVOKED。
3. 重复撤销幂等返回当前状态。
4. 不删除行；revocation_reason / revoked_at 必填。
```

### 5.6 ACL 与负向测试矩阵

| ID | 测试 | 预期 |
|---|---|---|
| S-01 | 以 `gcos_app` 直接 `SELECT/INSERT/UPDATE/DELETE` anchor 表 | 全部 `42501` |
| S-02 | 以 `gcos_test_app` EXECUTE 三个新函数 | `42501` |
| S-03 | PUBLIC EXECUTE 三个新函数 | `42501` 或 ACL 无授权 |
| S-04 | `gcos_app` EXECUTE 三个新函数 | 成功 |
| S-05 | 三个新函数 owner 不是 `gcos_s1_owner` | 迁移断言失败 |
| S-06 | 任一新函数 `proconfig != ARRAY['search_path=pg_catalog, public, pg_temp']` | 迁移断言失败 |
| S-07 | 触发器函数 `prosecdef = true` | 验收失败 |
| S-08 | `gcos_app` 成为 `gcos_s1_owner` 成员 | 验收失败 |
| S-09 | 新函数出现未知 DEFINER | count 断言失败 |
| S-10 | 旧 6 项禁止 EXECUTE 被授权 | 负向断言失败 |

---

## 6. Quote Checkout 与公开购买路径事务流程

### 6.1 Quote Checkout 路径（主推荐）

```text
HTTP POST /buyer/checkout/quote
  BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard
  tenant 由 store / quote 服务端解析
  buyer_ref 只从 req.buyer.buyerRef 取得
  ↓
BEGIN（同一应用数据库事务）
  1) checkout_attempt = pending（S4；未实施前跳过）
  2) 调用 gcos_quote_order_finalize（既有 10 参数；签名不变）
     → customer_order + quote_order_binding + quote consume
     → consumed_order_id_out
  3) 调用 gcos_guest_order_trust_anchor_create(...)
     → buyer_ref = req.buyer.buyerRef
  4) INSERT order_item[]（S5；数量/多行来自 S3 quote_line v2 快照）
  5) INSERT order_access（token_hash；不外泄）
  6) INSERT order_fulfillment_bridge(order_id, quote_id, anchor_id, ...)
  7) UPDATE checkout_attempt → succeeded（S4）
COMMIT
任一步失败 → ROLLBACK；quote 不被消费，订单不存在。
```

不得：

```text
把 buyer_ref 加入 finalize 参数
在 Cart 阶段验证或替代 Quote Access token
先提交订单再补锚点
把 anchor create 放在后台异步任务
```

### 6.2 公开购买路径推荐方案

#### 6.2.1 明确推荐

推荐采用 **D-5 对齐方案**：

```text
公开店铺浏览: 保持匿名，GET /public/stores/* 不变
可认领订单创建: 新增 POST /buyer/orders，强制 BuyerSessionGuard + BuyerCsrfGuard
Buyer Session 获取: 使用现有 POST /buyer/session 显式建立
旧 POST /public/orders: 保留为 legacy unanchored，不写 Trust Anchor，不静默签发 Buyer Cookie
```

这不是让匿名公开订单凭空获得身份，而是把“公开店铺购买”分成两个明确阶段：

1. 匿名浏览公开店铺；
2. 下单前显式建立 Buyer Session，再进入可认领的 Buyer 下单路径。

#### 6.2.2 Buyer Session how

现有 `POST /buyer/session` 已实现：

```text
createSession({ email: dto.email })
  → BuyerCookieService.setSession(res, token)   // gcos_buyer_session, HttpOnly
  → BuyerCookieService.setCsrf(res, csrfToken)  // gcos_buyer_csrf, 非 HttpOnly
```

客户端拿到的 `buyerRef` / `csrfToken` 只用于展示与双提交；后续下单请求**不得**把 `buyerRef` 放进 DTO，服务端必须从 Cookie 解析 `req.buyer.buyerRef`。

#### 6.2.3 推荐事务流程

```text
前端:
  1) POST /buyer/session（匿名）
     ← Set-Cookie: gcos_buyer_session + gcos_buyer_csrf
     ← 响应包含 csrfToken
  2) GET /public/stores/:slug/products（可不带 Buyer Cookie）
  3) POST /buyer/orders
     Header: x-csrf-token = csrfToken
     Cookie: gcos_buyer_session + gcos_buyer_csrf
     Body: 仅商品、store、联系方式等业务字段；无 buyerRef/appUserId

后端:
  BuyerSessionGuard → BuyerCsrfGuard → RateLimitGuard
  ↓
BEGIN
  1) 服务端按 store slug 解析 tenant/product/file 快照
  2) INSERT customer_order + order_item + order_access
  3) 调用 gcos_guest_order_trust_anchor_create(...)
     buyer_ref = req.buyer.buyerRef
     created_app_user_id = 仅当已绑定且 req.buyer.appUserId === req.auth.userId
     email_digest = SHA-256(normalizeEmail(下单联系方式))
     source_channel = PUBLIC_BUYER_ORDER
     quote_id = NULL
  4) 写必要履约桥接（如适用）
COMMIT
anchor 写入失败 → 整笔订单回滚。
```

#### 6.2.4 Cookie 安全边界

证据：

```text
apps/api/src/buyer/buyer-cookie.service.ts:13-27
  session cookie: ...sessionCookieSecurity(), path '/', maxAge TTL
  csrf cookie:    ...sessionCookieSecurity(), httpOnly: false

apps/api/src/common/deployment-environment.ts:84-91
  httpOnly: true
  secure: resolveDeploymentEnvironment(env) !== 'development'
  sameSite: 'lax'
```

结论：

```text
production / preproduction / unknown: Secure = true
development-like: Secure = false
SameSite 固定 lax
session cookie HttpOnly = true
csrf cookie HttpOnly = false（供同源 JS 双提交）
```

约束与代价：

- 前端必须与 API 同 site，或在跨 site 部署时另行裁决 `SameSite=None; Secure` 与 CORS credentials；本设计不改 Cookie 策略。
- `POST /buyer/session` 返回 `buyerRef` 仅作展示；不得作为后续身份输入。
- Buyer Cookie 丢失意味着该 Guest Principal 无法再通过 anchor 认领该订单；本设计不提供 email-only 弱恢复。
- 旧 `POST /public/orders` 的匿名调用方必须明确知道自己创建的是 unanchored 订单。

#### 6.2.5 被拒绝的替代方案

| 方案 | 拒绝理由 |
|---|---|
| 在 `POST /public/orders` 内自动签发 Buyer Session 并写 Cookie | 隐式改变公开 API 语义；跨 site SameSite=lax 下 Cookie 可能无法建立；无 Cookie 客户端会得到不可认领订单；把身份副作用混入订单创建 |
| 要求 `POST /public/orders` 必须已有 Buyer Cookie | 直接破坏现有公开 API 与 MED-3 已批准的过渡链路 |
| 让 `buyerRef` 由客户端传入 | 违反 D-1 / 服务端派生身份原则，可伪造原始归属 |
| 不区分路径，所有订单先建后补 anchor | 违反 D-7 同事务一致性，会产生半提交状态 |

#### 6.2.6 明确代价

```text
1. 前端需要新增“先建 Buyer Session，再下单”的两步流程。
2. 旧公开订单不可通过 Trust Anchor 认领；只能通过既有 access token 查询/下载。
3. 需要新增 /buyer/orders 路由、CSRF 接线与 REAL-HTTP 测试。
4. 跨 site 部署需单独裁决 Cookie SameSite / CORS 策略。
5. 用户清除 Cookie 后无法凭邮箱单独恢复该 Guest Principal。
```

---

## 7. RLS、ACL、函数安全与不可变性

### 7.1 RLS 模型

推荐：

```text
guest_order_trust_anchor: RLS DISABLED，非 RLS 精确键信任域
```

理由：

- 认领发生在 Buyer 侧，没有商户 `app.tenant_id` 上下文；
- 类似 `quote_access` / `order_access`，访问边界由受控函数和精确键决定；
- tenant_id 只做审计和复合 FK 完整性，不作为 RLS 隔离依据；
- 函数按服务端 `buyer_ref + order_no` 定位，杜绝跨租户枚举。

负向要求：

```text
gcos_app 无表 SELECT/INSERT/UPDATE/DELETE
gcos_app 无列级 SELECT 例外
gcos_test_app 无表权限、无函数 EXECUTE
PUBLIC 无表权限、无函数 EXECUTE
```

### 7.2 不可变触发器

设计草案：

```text
BEFORE UPDATE OR DELETE ON guest_order_trust_anchor

DELETE:
  总是 RAISE EXCEPTION

UPDATE:
  仅允许 anchor_state ACTIVE → REVOKED
  仅允许变化:
    anchor_state
    revocation_reason
    revoked_at
    updated_at
  其余字段任何变化均拒绝
  重复 REVOKE（NEW = OLD）可幂等通过
```

绑定字段包括但不限于：

```text
id, order_id, order_no, tenant_id, buyer_ref, created_app_user_id,
email_digest, email_verified, source_channel, quote_id,
checkout_attempt_id, anchor_digest, created_at
```

`SECURITY DEFINER` 函数不能绕过触发器；触发器的 `prosecdef` 必须为 false。

### 7.3 账户认领边界

```text
订单创建: 写 anchor，不写 buyer_identity_link（除非该 buyer_ref 已完成认领）
认领时:   lookup(anchor) → 发码 → 验证 → 同事务写 buyer_identity_link
认领后:   通过 app_user_id → buyer_ref → anchor 解析历史订单
anchor:   永不因认领而更新
```

一个 `buyer_ref` 最多绑定一个 `app_user_id`；一个 `app_user_id` 可关联多个独立验证的 `buyer_ref`，符合 D-8。

---

## 8. 并发、幂等、回滚与历史订单

### 8.1 幂等

| 层级 | 键 | 行为 |
|---|---|---|
| Checkout | `(buyer_ref, idempotency_key)` + fingerprint | 同 key 同 fingerprint 返回首结果；同 key 不同 fingerprint 返回 409 |
| Anchor | `(order_id, order_no, tenant_id)` | 相同 digest 幂等返回；不同 digest 确定性冲突 |
| Revoke | `(buyer_ref, order_no)` | ACTIVE→REVOKED 一次生效；重复返回当前状态 |
| Claim | `(buyer_ref, order_no)` + advisory lock | 沿用 S1 修复顺序 buyer_ref → order_no |

D-4 `pending` 超时窗口仍未冻结；本设计不选数值。

### 8.2 回滚

```text
finalize 成功但 anchor create 失败 → ROLLBACK → quote 未消费、订单不存在
anchor 成功但 order_item 失败     → ROLLBACK
anchor 成功但 order_access 失败   → ROLLBACK
bridge 失败                       → ROLLBACK
checkout_attempt succeeded 失败   → ROLLBACK
```

禁止“先提交订单再补 anchor”。

### 8.3 并发验收要求（本任务未执行）

| ID | 场景 | 预期 |
|---|---|---|
| C-01 | 并发同 checkout key | 仅一个成功；其余返回首结果或 409 |
| C-02 | 并发同订单不同 buyer_ref | 仅一个 anchor；冲突不覆盖 |
| C-03 | 并发同订单同 digest | 返回同一 anchor_id |
| C-04 | 并发认领同订单 | 一个 winner；无身份分叉 |
| C-05 | revoke 与 claim 并发 | REVOKED 后认领失败 |
| C-06 | 伪造 order_id + 他人 order_no | 复合 FK 拒绝，无法创建 anchor |
| C-07 | 跨 tenant_id | app.tenant_id 与 p_tenant_id 不一致即拒绝 |

Fake Pool 顺序测试不得描述为真实数据库并发。

### 8.4 历史订单

```text
历史订单: 无 anchor，默认 unanchored
自动回填: NO
email-only 回填: NO
legacy /public/orders 新订单: unanchored
认领: 无 ACTIVE anchor 则不得发码
查询/下载: 仍走既有 order_access + entitlement，不受影响
```

任何历史回填或追溯认领必须另行书面裁决，并要求一手证据与审计；不得仅凭 `customer_order.buyer_email`。

---

## 9. 实施依赖、风险与待裁决事项

### 9.1 实施依赖

```text
T0 本设计修订完成（DESIGN REVISION COMPLETE）
T1 创始人批准 Trust Anchor 实施、公开购买路径与新安全基线
T2 0016/0017 合法登记与执行；S1 独立复核通过
T3 新增 Trust Anchor Migration 与 DEF-30/EXEC-24/TEST-0 基线登记
T4 S2 /buyer/* 路由与 Buyer Session hand-off
T5 S3 quote_line + requestHash v2
T6 S4 checkout_attempt 与 pending 超时窗口冻结
T7 S5 finalize 外层同事务写 anchor / order_item / order_access / bridge
T8 真实 PostgreSQL / Redis / HTTP 验收与独立复核
```

### 9.2 风险

| 风险 | 说明 | 处置 |
|---|---|---|
| R-01 | 0015 精确断言与新 DEFINER 函数冲突 | 必须授权 DEF-30 基线转换；不得削弱旧断言 |
| R-02 | 复合 FK 需要新增唯一索引 | 新 Migration 中创建；不改 0006；登记 SHA |
| R-03 | 公开购买两步流程改变前端 | 需前端改造与 REAL-HTTP 测试 |
| R-04 | 跨 site Cookie SameSite=lax 限制 | 部署拓扑需单独裁决；本设计不自行改 Cookie |
| R-05 | Cookie 丢失导致不可认领 | 明确告知；不提供 email-only 弱恢复 |
| R-06 | S1 IR-S1-001 设计已批准但源码未闭合 | 实施后仍需独立复核；S1 FINAL PASS NOT CLAIMED |
| R-07 | 真实 DB 并发未运行 | C-01～C-07 必须在实施阶段执行 |
| R-08 | D-4 pending 超时未冻结 | S4 前必须书面冻结 |
| R-09 | 多商品完整性依赖 S3 | S3 未完成前 S5 不得宣称多商品可信 |

### 9.3 待裁决 / 待授权

```text
A-01 Trust Anchor 实施授权（S5 子任务）
A-02 新增 Migration 编号、SHA 登记与执行授权
A-03 DEF-30 / EXEC-24 / TEST-0 安全基线更新授权
A-04 新增 /buyer/orders 与 legacy /public/orders unanchored 语义授权
A-05 D-4 pending 超时窗口业务值冻结
A-06 S3 quote_line / requestHash v2 与 S5 的前置顺序授权
A-07 跨 site Cookie SameSite / CORS 拓扑裁决（如适用）
A-08 order_fulfillment_bridge 包含 anchor_id 的授权
A-09 真实 PostgreSQL / Redis / HTTP 验收与独立复核授权
A-10 0016/0017 登记执行与 S1 独立复核（既有未决项）
```

---

## 10. 未来真实验收清单（本任务 NOT RUN）

| 类别 | 验收项 |
|---|---|
| 结构 | information_schema 列类型/可空/默认值；pg_constraint 的 PK/UNIQUE/CHECK/复合 FK；pg_indexes |
| 复合完整性 | `order_id/order_no/tenant_id` 错配组合无法插入；复合 FK 名称与定义精确匹配 |
| RLS | anchor 表 `relrowsecurity=false`、`relforcerowsecurity=false`；无策略 |
| 函数 | 三个新函数 `prosecdef=true`、owner=`gcos_s1_owner`、非 superuser、proconfig 精确匹配 |
| ACL | DEF-30 / EXEC-24 / TEST-0；PUBLIC 与 test_app 全负向；anchor 表无 gcos_app DML |
| 触发器 | `prosecdef=false`；DELETE 拒绝；绑定字段 UPDATE 拒绝；ACTIVE→REVOKED 成功且幂等 |
| 幂等 | 同 order 同 digest 返回同 anchor；不同 digest 冲突；checkout key 重放不新建订单 |
| 回滚 | anchor / order_item / bridge 失败均整体回滚，quote 未消费 |
| 认领 | 错 buyer_ref、错 order_no、REVOKED 均拒绝且不泄漏订单存在性 |
| 并发 | 真实多连接执行 C-01～C-07，无双订单、双 anchor 或身份分叉 |
| 账本 | 新 Migration SHA 登记；DOWN 反向；0015 与 G12 基线版本明确 |

当前证据等级：

```text
DESIGN-STATIC: PASS（本报告内部一致性、原文件只读核对、基线 SHA）
RUNTIME-DB: NOT RUN
RUNTIME-REDIS: NOT RUN
RUNTIME-HTTP: NOT RUN
REAL EMAIL / PAYMENT: NOT RUN
```

---

## 11. 文件变更清单与 SHA-256

### 11.1 新增文件

```text
docs/recovery/post-zip-history/GCOS_MVP05_ORDER_GUEST_TRUST_ANCHOR_DESIGN_REVISION_001/ORDER_GUEST_TRUST_ANCHOR_FINAL_DESIGN_REVISION.md
docs/recovery/post-zip-history/GCOS_MVP05_ORDER_GUEST_TRUST_ANCHOR_DESIGN_REVISION_001/ORDER_GUEST_TRUST_ANCHOR_REVISION_CHANGE_MANIFEST.sha256
```

清单文件记录本报告 SHA-256 以及修订前 23 项基线文件的修订后 SHA-256。清单文件本身不记录自身哈希。

### 11.2 未修改的关键历史文件

```text
S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md
FOUNDER_DECISIONS_FINAL.md
ORDER_GUEST_TRUST_ANCHOR_DESIGN.md
ORDER_GUEST_TRUST_ANCHOR_IMPACT_ANALYSIS.md
ORDER_GUEST_TRUST_ANCHOR_TEST_STRATEGY.md
ORDER_GUEST_TRUST_ANCHOR_OPEN_DECISIONS.md
0006_orders_delivery.sql
0013_quote_fee.sql
0013_quote_access_write.patch.sql
0014_cart.sql
0014a_cart_guard_fix.sql
0015_security_definer_owner_hardening.sql
```

`I:/.trust_anchor_revision_pre_sha256.txt` 的 23 项在写入本报告前后均以 `sha256sum -c` 校验为 OK。

---

## 12. 最终状态

```text
DESIGN REVISION: COMPLETE
SOURCE CHANGES: NONE
MIGRATION CHANGES: NONE
DATABASE / REDIS: NOT USED
IMPLEMENTATION: PENDING SEPARATE FOUNDER AUTHORIZATION
```

补充状态：

```text
FOUNDER APPROVAL ARCHIVE: RECORDED (TASK-DECLARED FOUNDER APPROVAL)
ORIGINAL DR-001: UNCHANGED / HISTORICAL PENDING SNAPSHOT
0015 BASELINE: UNCHANGED / DEF-30 TRANSITION DESIGNED ONLY
FROZEN 0006 / 0013 / 0014: UNCHANGED
FINALIZE SIGNATURE: UNCHANGED
INTENT WHITELIST: UNCHANGED
D-4 PENDING TIMEOUT: STILL UNFROZEN
S1 FINAL PASS: NOT CLAIMED
S2–S8: NOT AUTHORIZED
```

本任务完成后立即停止；不得解释为源码、Migration、数据库或实施授权。
