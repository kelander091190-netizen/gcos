# 多商品 Quote 快照与完整性校验设计（MULTI_ITEM_QUOTE_INTEGRITY_DESIGN）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION` |
| 覆盖差距 | C-8（主）、C-1、C-4、C-7；关联 C-5 |
| 冻结依据 | BUY-003/004:1813-1847；D1/D2/D3:4166-4200；16A Q-A:25-34 |

---

## 1. 当前缺口

| 位置 | 当前行为 | 后果 |
|---|---|---|
| `quote.service.ts:64-67` | `requestHash = sha256(JSON.stringify({productId, regionCode}))` | 不含数量、多 item、Cart 版本、费用政策版本 |
| `cart.domain.ts` | `isCheckoutReady()` 只校验锚商品 | 其他行的实时价格/币种不一致也可通过 |
| `CheckoutInput` | 含多 item 与服务端 subtotal | 但没有 POST Checkout 消费者落多行 |
| `0013_quote_fee.sql` | Quote 单商品金额字段，`quote_ttl_chk` 30min | 无法表达多行订单，不能直接改 |
| finalize | 只接单商品金额与 `q.request_hash` | 多商品总额不能被冻结门面原生校验 |

结论：**多商品能力不能靠信任客户端 CheckoutInput，也不能通过改 finalize 签名解决；必须引入多行 Quote 快照与外层同事务校验，同时保留 finalize 作为凭证门禁。**

---

## 2. 设计原则

1. Quote 创建后不可变；任何金额、数量、币种、费用规则变化必须创建新 Quote。
2. 客户端不得提交可信金额；所有金额来自服务端 Quote 快照。
3. 一个 Cart 只属于一个 store；禁止跨商户聚合。
4. 一个 Quote 绑定一个 Cart 版本；不得复用到不同 buyer、merchant、currency 或 cartVersion。
5. 冻结 finalize 继续承担 token/revoked/TTL/tenant/status/主金额门禁；多行校验是外层完整性校验，不替代凭证门禁。
6. 不修改 0013 的 `quote_ttl_chk`、门面签名或 intent 白名单。

---

## 3. 新增数据模型 `[PROPOSED]`

### 3.1 `quote_line`

| 列 | 类型建议 | 说明 |
|---|---|---|
| `id` | `CHAR(26)` | ULID |
| `tenant_id` | `CHAR(26)` | 与 quote 一致 |
| `quote_id` | `CHAR(26)` | 引用 quote |
| `line_no` | `INTEGER` | 从 1 开始，确定性 |
| `cart_item_id` | `CHAR(26)` | 来源 Cart 行 |
| `product_id` | `CHAR(26)` | 商品 ID |
| `product_version_id` | `CHAR(26)` | 不可变发布版本 |
| `quantity` | `INTEGER` | 正整数，受 min/max 限制 |
| `option_snapshot_hash` | `CHAR(64)` | 选项/需求答案快照摘要 |
| `unit_amount_minor` | `BIGINT` | 服务端价格快照 |
| `line_amount_minor` | `BIGINT` | `unit_amount_minor * quantity` |
| `pricing_currency` | `CHAR(3)` | 定价币种 |
| `region_code` | `TEXT` | 可售区域快照 |
| `created_at` | `TIMESTAMPTZ` | UTC |

约束建议：

- `UNIQUE (tenant_id, quote_id, line_no)`；
- `UNIQUE (tenant_id, quote_id, cart_item_id)`；
- `quote_line` 启用 `ENABLE + FORCE ROW LEVEL SECURITY`；
- 只通过服务端 Quote 创建路径写入，不提供买家直接写接口。

### 3.2 与冻结 Quote 的关系

- 冻结 `quote.product_id` / `product_amount_minor` 继续作为**锚商品**与主金额门禁字段；
- `quote_line` 保存完整多行快照；
- `quote.request_hash` 保存 v2 摘要（仍是 CHAR(64)，不改列类型）；
- finalize 的 `$10 = q.request_hash` 不变，语义由 D-6 裁决后统一为 v2；
- 若创始人要求 requestHash 语义保持 v1，则需另设 `quote_snapshot_hash` 新列/新表，不能直接覆盖。

---

## 4. canonical `requestHash` v2

### 4.1 输入结构

```text
sha256(
  canonical_json({
    "v": 2,
    "tenantId": string,
    "storeId": string,
    "cartId": string,
    "cartVersion": integer,
    "buyerRef": string,
    "pricingCurrency": string,
    "regionCode": string,
    "items": [
      {
        "lineNo": integer,
        "productId": string,
        "productVersionId": string,
        "quantity": integer,
        "optionSnapshotHash": string,
        "unitAmountMinor": integer,
        "lineAmountMinor": integer,
        "pricingCurrency": string
      }
    ],
    "subtotalMinor": integer,
    "feePolicyVersion": string,
    "taxPolicyVersion": string,
    "feeLinesHash": string,
    "termsVersion": string
  })
)
```

### 4.2 canonicalization 规则

- JSON 键按字典序排序；
- 无空白、无浮点、金额一律整数 minor unit；
- `items` 按 `lineNo` 升序；
- 字符串统一 UTF-8，币种大写 ISO 4217；
- 不包含客户端提交金额、订单状态、支付状态、访问 token；
- 不包含可变的 `expires_at`（由服务端派生且不作为请求差异）；
- 摘要输出 64 位小写十六进制。

### 4.3 兼容性

| 项目 | 处理 |
|---|---|
| 冻结 `quote_idem_uq(tenant_id, idempotency_key)` | 保持；同 key 不同 v2 hash → 409 |
| finalize `$10` | 继续传 `q.request_hash`；不重算客户端 hash |
| consumed 重放 | 交 facade 按可信 v2 hash 比较；不同则 409 |
| DR-004 | 不裁决；只改变 hash 覆盖字段，不改变冲突处理位置 |
| 历史 Quote | 旧 v1 hash 保持历史值；不得回填改写成 v2 |

---

## 5. Quote 创建流程

```text
1. 读取 Cart（withTenant + RLS）
2. 校验 Cart active、单 store、buyer_ref 归属、cartVersion
3. 逐行重新校验：
   - 商品 published / available / 可售区域 / 数量与套餐限制
   - 商户 active
   - 币种一致
   - 费用与税务政策版本存在
4. 服务端生成 quote + quote_line[]（不可变快照）
5. 计算 subtotal / fee lines / grand total（全部服务端）
6. 计算 requestHash v2
7. 写 quote 与 quote_line 在同一事务
8. 返回 quoteId、expiresAt、金额摘要；客户端不提供金额
```

---

## 6. Checkout 前完整性校验

`isCheckoutReady()` 应升级为全 item 校验：

| 校验项 | 规则 |
|---|---|
| Quote 状态 | active，未过期、未消费、未撤销 |
| Tenant | 与 Cart/store 一致 |
| buyer_ref | 与 Buyer Session 一致 |
| cartVersion | 与 Quote 绑定版本一致 |
| line count | Quote 行数 = Cart 行数 |
| 每行 productId | 匹配 |
| 每行 productVersionId | 匹配快照 |
| 每行 quantity | 匹配，且为正整数 |
| 每行 unitAmountMinor / currency | 与 Quote 快照一致 |
| optionSnapshotHash | 匹配 |
| fee/tax/terms version | 匹配且仍有效 |
| 商品可售状态 | 重新校验；变更则作废旧 Quote 并重新报价 |

失败语义：

- 返回可理解错误码（如 `CHECKOUT_SNAPSHOT_CHANGED`）与重新报价入口；
- 不得静默改价；
- 不得用锚商品通过代替全行通过；
- 不得在客户端计算最终金额。

---

## 7. 与 finalize 的职责边界

| 职责 | finalize（冻结） | 外层 Checkout（新增） |
|---|---|---|
| Token 有效性 / revoked / TTL | 是 | 否，不重复实现凭证门禁 |
| Tenant 绑定 / Quote 状态 / 首订单重放 | 是 | 否 |
| 锚商品主金额断言 | 是 | 否 |
| 多 item 快照一致性 | 否 | 是 |
| 多 item order_item 写入 | 否 | 是 |
| order_access 写入 | 否 | 是 |
| 支付/entitlement | 否 | 支付成功后独立写 |

该边界必须避免两种错误：

1. 把外层快照校验说成“替代凭证门禁”——不允许；
2. 要求冻结 finalize 原生支持多商品——除非 D-7 明确书面豁免，否则不允许。

---

## 8. 验证矩阵（未来实施阶段）

- 单行、多行、最大行数边界；
- 数量 0、负数、非整数、超 min/max；
- 同一 product 重复行；
- 币种不一致；
- productVersionId 变化；
- 费用政策版本变化；
- 客户端篡改金额/数量/币种；
- 同 key 不同 v2 hash；
- 不同 key 同 Quote；
- 历史 v1 Quote 不被改写；
- Quote 过期后重新报价；
- 跨 buyer / 跨 store / 跨 tenant 访问拒绝。

---

## 9. 待裁决项

对应 `DECISION_REQUEST.md` 的 D-6、D-7、D-10。D-6 必须明确 requestHash v2 是否覆盖既有 `quote.request_hash` 语义；若否决，则需要新增独立哈希字段与迁移方案。

---

## 10. 停止声明

本文件仅设计多行 Quote 与完整性校验。未修改 `quote.service.ts`、`cart.domain.ts`、0013 或任何数据。等待创始人裁决与实施授权。
