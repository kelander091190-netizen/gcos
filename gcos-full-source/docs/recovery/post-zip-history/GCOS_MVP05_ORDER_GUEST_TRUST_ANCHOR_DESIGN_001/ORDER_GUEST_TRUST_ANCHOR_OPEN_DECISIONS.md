# Order Guest Principal Trust Anchor Open Decisions

**任务编号：** `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-001`  
**文档性质：** Decision Register / 不构成授权  
**总体状态：** `PENDING FOUNDER DECISION`  
**日期：** 2026-12-01

---

## 1. 使用说明

本设计以任务书所述“创始人已批准方案 A”为前提。但现有证据存在以下待归档事实：

```text
S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md 文件当前仍标记 PENDING FOUNDER DECISION。
本 DESIGN ONLY 任务不得改写该历史文件。
```

因此本登记册把所有超出“设计”范围的动作列为待裁决/待授权项。任何一项未获书面裁决或授权，实施者不得自行推进。

---

## 2. 决策清单

### OD-01 — 方案 A 批准的归档与状态更新

**问题：** 原 DR-001 仍显示 `PENDING FOUNDER DECISION`，与当前任务书“已批准方案 A”存在证据状态差异。  
**建议：** 由创始人书面确认并创建独立批准记录或勘误，不覆盖原 DR-001。  
**影响：** 不更新会影响后续审计追溯。  
**状态：** `PENDING FOUNDER DECISION RECORD`

---

### OD-02 — 实施阶段归属

**问题：** Trust Anchor 应在 S2、S5 还是独立任务实施？  
**分析：**

- S2 负责 Buyer Cart/Quote 路由与 buyer_ref hand-off。
- S5 负责 finalize 外层同事务履约桥接。
- Anchor 必须和订单创建同事务，因此最适合 S5；但 S5 依赖 S2/S3/S4 前置。

**建议：** 作为独立子任务嵌入 S5 实施授权，前置 S2/S3/S4 完成。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-03 — 新 Migration 编号、账本登记与执行授权

**问题：** 新增 `guest_order_trust_anchor` 需要独立 Migration；当前账本 UP 到 step_order 17（0015），且 0016/0017 未登记。  
**建议：**

```text
先单独授权 0016/0017 登记与执行；
再按账本 UNIQUE(direction, step_order) 与 DOWN 反向规则分配新编号；
新增文件与 DOWN 均登记 SHA，不改冻结账本控制文件本体。
```

**状态：** `PENDING FOUNDER DECISION`

---

### OD-04 — SECURITY DEFINER 函数基线从 27 扩展到 30

**问题：** 0015 精确断言 public schema 中 27 个 DEFINER 函数；设计推荐新增 3 个函数。  
**备选：**

| 选项 | 含义 | 风险 |
|---|---|---|
| A | 授权更新安全基线为 30 个函数 | 需同步更新 0015 后续验收基线；不改 0015 原文件 |
| B | 不使用 DEFINER，改为 gcos_app 直写 | 应用可伪造原始信任事实，语义较弱 |
| C | 复用现有 finalize 门面 | 必须改签名/内部写入，突破 16A Q-A:32 |

**建议：** A，但必须由创始人书面授权新安全基线。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-05 — Trust Anchor 表的 RLS 模型

**问题：** 表带 tenant_id，但认领发生在 Buyer 侧、无商户租户上下文。  
**选项：**

| 选项 | 含义 | 优点 | 风险 |
|---|---|---|---|
| A（建议） | 非 RLS 精确键信任域，类似 quote_access/order_access | claim 可按 buyer_ref+order_no 查找 | 必须严格禁止表 DML |
| B | ENABLE+FORCE RLS，函数内设置 app.tenant_id | 与租户表一致 | 跨租户认领复杂；函数必须先读 anchor 再设上下文 |

**建议：** A。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-06 — 公开下单路径是否必须产生 Trust Anchor

**问题：** `POST /public/orders` 当前无 BuyerSessionGuard；若保持不动，公开订单没有可信 anchor。  
**选项：**

| 选项 | 含义 |
|---|---|
| A | 新增 `/buyer/orders`，公开路径保持 legacy unanchored |
| B | 公开路径自动签发 Buyer Session 并写 Cookie，同事务写 anchor |
| C | 公开路径要求 Buyer Cookie；等价于改变公开 API 语义 |

**建议：** A；legacy 订单明确不可通过 anchor 认领。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-07 — email 在锚点中的存储与验证语义

**问题：** 认领需要把验证码发到订单原始联系方式，但锚点不应重复明文 email。  
**建议：**

```text
anchor 只存 email_digest = SHA-256(normalizeEmail(...))；
明文 email 仍只在冻结 customer_order.buyer_email；
claim lookup 函数在服务端内部读取 email 用于投递，绝不返回给客户端；
下单时 email_verified 只记录会话验证状态，不替代认领验证码。
```

**状态：** `PENDING FOUNDER DECISION`

---

### OD-08 — 历史订单处理

**问题：** 历史订单没有 buyer_ref 锚点，D-8 又已批准“历史 buyer_ref 不重写”。  
**选项：**

| 选项 | 含义 |
|---|---|
| A（建议） | 历史订单保持 unanchored，不可通过本 Trust Anchor 认领 |
| B | 另行裁决可信回填规则，要求一手证据与审计 |
| C | 明确接受 email-code + customer_order.buyer_email 作为历史订单的弱信任锚点 |

**建议：** A。B/C 必须另行书面裁决。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-09 — 正式账户认证机制

**问题：** 当前 S1 使用 Merchant Session 的窄桥只取 `req.auth.userId`；S1 修复报告指出 Merchant 耦合是架构债，Platform Session 不适合作为 Buyer 账户凭证。  
**选项：**

| 选项 | 含义 |
|---|---|
| A | 继续窄桥，只取 userId |
| B | 新增独立 Buyer Account Session，需新架构决策与实施 |
| C | 使用 Platform Session，不推荐，扩大管理面 |

**建议：** 当前阶段 A，长期演进 B 必须另行裁决。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-10 — D-4 pending 超时窗口

**问题：** `FOUNDER_DECISIONS_FINAL.md:82-86` 明确 pending 超时窗口未冻结，S4 实施前必须单独书面明确。  
**建议：** 冻结业务值后再实施 checkout_attempt，不由实现者自选。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-11 — 多商品与 requestHash v2 前置关系

**问题：** 当前 requestHash 只含 productId + regionCode；Cart 支持多商品数量，但 finalize 只接单商品快照。Anchor 是订单级，不修复该缺口。  
**建议：** S5 写 anchor 前，S3 必须完成 quote_line + requestHash v2；否则多商品订单仍缺完整性证据。  
**状态：** `PENDING FOUNDER DECISION`

---

### OD-12 — `order_fulfillment_bridge` 是否记录 anchor_id

**问题：** D-7 已批准新增 `order_fulfillment_bridge`，但没有规定是否包含 Trust Anchor 关联。  
**建议：** 包含 `anchor_id`，使订单履约桥接可直接定位原始 Buyer 归属；这属于 S5 表结构决策，需授权。  
**状态：** `PENDING FOUNDER DECISION`

---

## 3. 明确不得自行突破的边界

```text
不修改 0006 / 0013 / 0014 文件。
不修改 gcos_quote_order_finalize 签名。
不修改 gcos_quote_access_lookup intent 白名单。
不修改 owner / ACL / search_path 既有 27 函数矩阵。
不在 Cart 阶段验证或替代 Quote Access token。
不把 buyer_email 相等比较作为认领身份证据。
不把 order_access token 作为 Buyer 身份凭证。
不把 cart.buyerRef（email）作为 Buyer Principal。
不硬删除订单、锚点或认领记录。
不回填历史订单 buyer_ref，除非另行裁决。
不连接真实 PostgreSQL / Redis / 支付 / 邮件。
```

---

## 4. 推荐决策顺序

```text
1. OD-01 归档方案 A 批准
2. OD-02 / OD-03 / OD-04 确定阶段与授权边界
3. OD-05 / OD-06 / OD-07 / OD-08 / OD-09 确定架构语义
4. OD-10 / OD-11 / OD-12 冻结 S3/S4/S5 参数与表结构
5. 发布 S2–S5 对应书面实施授权
```

---

## 5. 最终状态

```text
ALL OPEN DECISIONS: PENDING FOUNDER DECISION
DESIGN: COMPLETE
IMPLEMENTATION: NOT AUTHORIZED
S2–S8: NOT STARTED BY THIS TASK
```

完成后停止，等待创始人审查与书面授权。
