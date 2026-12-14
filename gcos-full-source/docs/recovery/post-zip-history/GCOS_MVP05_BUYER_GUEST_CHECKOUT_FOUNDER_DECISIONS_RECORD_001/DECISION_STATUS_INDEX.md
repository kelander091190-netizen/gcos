# 决策状态索引：Buyer / Guest Checkout Founder Decision Record

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-FOUNDER-DECISIONS-RECORD-001` |
| 文档版本 | `FINAL-1.0` |
| 归档日期 | `2026-12-01` |
| 全局状态 | `ARCHITECTURE DECISIONS APPROVED` |
| 实施状态 | `S1–S8 PENDING SEPARATE WRITTEN AUTHORIZATION` |
| 冻结豁免 | `NONE GRANTED` |

---

## 1. 当前状态字符串

```text
GLOBAL ARCHITECTURE STATUS: ARCHITECTURE DECISIONS APPROVED
D-1..D-13: APPROVED
S0 DECISION ARCHIVAL: COMPLETED
S1 IMPLEMENTATION: NOT STARTED / PENDING AUTHORIZATION
S2-S8 IMPLEMENTATION: NOT STARTED / PENDING AUTHORIZATION
FROZEN FILE CHANGES: NOT AUTHORIZED
RUNTIME VERIFICATION: NOT RUN
COMMERCIAL RELEASE: BLOCKED
```

---

## 2. D-1～D-13 状态总表

| 决策 | 状态 | 关键参数/限定 | 冻结豁免 |
|---|---|---|---|
| D-1 | `APPROVED` | Buyer / Guest Principal、Buyer Session、服务端派生 `buyer_ref` | `NONE` |
| D-2 | `APPROVED` | claim 30min、临时凭证 30 天、验证码 10min、单码 5 次、同订单 5/h、单 IP 20/h | `NONE` |
| D-3 | `APPROVED` | Quote TTL 保持 30min；不改 0013 | `NONE` |
| D-4 | `APPROVED` | `checkout_attempt` + fingerprint；同 key 同请求返回首结果；不同 fingerprint 409；重放不返回明文 token；pending 超时窗口待 S4 明确 | `NONE` |
| D-5 | `APPROVED` | 新增 `/buyer/*`；旧 Merchant 路由保留过渡 | `NONE` |
| D-6 | `APPROVED` | `quote_line` + `requestHash v2`；历史 v1 不回填 | `NONE` |
| D-7 | `APPROVED` | 保留冻结门面；外层同事务补 `order_item` / `order_access`，支付成功后补 entitlement；明确不属于旁路凭证校验 | `NONE` |
| D-8 | `APPROVED` | 邮箱验证 + 风控 + 原子认领；一个账户可关联多个独立验证的 Guest Principal | `NONE` |
| D-9 | `APPROVED` | 仅批准架构；不授权实施 | `NONE` |
| D-10 | `APPROVED` | DR-004 保持不裁决；实施以当前源码为事实基线 | `NONE` |
| D-11 | `APPROVED` | 新增 `delivery_entitlement_item` | `NONE` |
| D-12 | `APPROVED` | 最小 `service_fulfillment` + event；自动验收默认关闭 | `NONE` |
| D-13 | `APPROVED` | 禁止交易硬删除；只撤销/封存临时凭证并写审计 | `NONE` |

---

## 3. 决策包文件状态

### 3.1 原始决策请求（保留）

| 文件 | 状态 | 说明 |
|---|---|---|
| `../GCOS_MVP05_BUYER_GUEST_CHECKOUT_DECISION_PACK_COMPLETION_001/DECISION_REQUEST.md` | `PRESERVED / IMMUTABLE FOR THIS TASK` | 保留 `[待填写]` 裁决栏；未被覆盖或删除 |
| SHA-256 | `70f0a5e126562e79f472460b35722ce14b9dc55cf80a1c111b79189b1c8d7809` | 与上一轮证据清单一致 |

### 3.2 本轮正式归档文件

| 文件 | 状态 | 用途 |
|---|---|---|
| `FOUNDER_DECISIONS_FINAL.md` | `FINAL` | 创始人 D-1～D-13 最终裁决记录 |
| `DECISION_STATUS_INDEX.md` | `FINAL` | 本文件；决策与阶段状态索引 |
| `S1_BUYER_GUEST_SESSION_IMPLEMENTATION_TASK.md` | `DRAFT / NOT AUTHORIZED` | S1 实施任务书草案 |
| `S1_SOURCE_AND_SCHEMA_IMPACT.csv` | `DRAFT / NOT AUTHORIZED` | S1 文件级源码、Migration、测试影响清单 |
| `S1_ACCEPTANCE_CRITERIA.md` | `DRAFT / NOT AUTHORIZED` | S1 验收标准门禁设计 |
| `S2_TO_S8_IMPLEMENTATION_ROADMAP.md` | `DRAFT / NOT AUTHORIZED` | S2～S8 后续实施路线图 |
| `EVIDENCE_MANIFEST.sha256` | `GENERATED` | 文件完整性哈希证据 |

---

## 4. 阶段状态

| 阶段 | 名称 | 架构裁决 | 实施授权 | 当前状态 |
|---|---|---|---|---|
| S0 | 创始人决策与冻结边界确认 | `APPROVED` | 无需实施授权 | `COMPLETED — DECISIONS ARCHIVED` |
| S1 | Buyer / Guest Principal & Session | `APPROVED` | `NOT GRANTED` | `NOT STARTED` |
| S2 | Cart / Quote 买家身份接入 | `APPROVED` | `NOT GRANTED` | `NOT STARTED` |
| S3 | 多商品 Quote 快照与完整性 | `APPROVED` | `NOT GRANTED` | `NOT STARTED` |
| S4 | Checkout 幂等与 Order 创建 | `APPROVED` | `NOT GRANTED` | `NOT STARTED` |
| S5 | OrderItem / Access / 数字商品交付 | `APPROVED` | `NOT GRANTED` | `NOT STARTED` |
| S6 | 数字服务最小履约 | `APPROVED` | `NOT GRANTED` | `NOT STARTED` |
| S7 | Refund / Ledger / Dispute / Settlement 接口衔接 | `APPROVED ARCHITECTURE ONLY` | `NOT GRANTED` | `NOT STARTED` |
| S8 | 真实运行态与端到端验收 | `APPROVED ARCHITECTURE ONLY` | `NOT GRANTED` | `BLOCKED / NOT RUN` |

---

## 5. 冻结文件与历史证据状态

| 对象 | 状态 |
|---|---|
| `GCOS_Core_Product_Production_PRD_v2.2.md` | `FROZEN / NOT MODIFIED` |
| `docs/recovery/post-zip-history/01_FOUNDER_DECISIONS.md` | `FROZEN / NOT MODIFIED` |
| `docs/recovery/post-zip-history/16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md` | `FROZEN / NOT MODIFIED` |
| `infrastructure/db/0001_auth_tenant.sql` | `FROZEN / NOT MODIFIED` |
| `infrastructure/db/0006_orders_delivery.sql` | `FROZEN / NOT MODIFIED` |
| `infrastructure/db/0013_quote_fee.sql` | `FROZEN / NOT MODIFIED` |
| `infrastructure/db/0013_quote_access_write.patch.sql` | `FROZEN / NOT MODIFIED` |
| `infrastructure/db/0014_cart.sql` | `FROZEN / NOT MODIFIED` |
| 应用源码 | `NOT MODIFIED BY THIS TASK` |
| 备份 | `NONE DELETED` |

---

## 6. 剩余阻塞与额外授权

| 阻塞/授权项 | 当前状态 |
|---|---|
| S1 源码实施 | `PENDING FOUNDER WRITTEN AUTHORIZATION` |
| 新 Migration 创建与执行 | `PENDING FOUNDER WRITTEN AUTHORIZATION` |
| RLS / 权限 / SECURITY DEFINER 变更 | `PENDING FOUNDER WRITTEN AUTHORIZATION` |
| 真实凭证读取、轮换或发布 | `PENDING FOUNDER WRITTEN AUTHORIZATION` |
| E13 | `UNKNOWN / NOT CLOSED` |
| `gcos_app` 真实认证 | `NOT RUN / HISTORICAL AUTH_FAIL` |
| Cart PostgreSQL 集成 T1～T12 | `BLOCKED / NOT RUN` |
| 真实 Redis 限流 | `NOT RUN` |
| 真实支付 Provider | `NOT CONNECTED` |
| 生产代理拓扑与限流阈值 | `PENDING CONFIRMATION` |
| D-4 pending 超时窗口 | `NOT FROZEN / S4 MUST DEFINE AND AUTHORIZE` |
| Credgen / T-08 | `OUT OF SCOPE` |
| 商业发布 | `BLOCKED` |

---

## 7. 索引结论

```text
D-1..D-13 ARCHIVED: PASS
ORIGINAL DECISION_REQUEST PRESERVED: PASS
ARCHITECTURE DECISIONS APPROVED: PASS
S1 IMPLEMENTATION AUTHORIZATION: PENDING
FROZEN BOUNDARY MODIFICATIONS: NONE
```

完成后停止，等待创始人对 S1 源码实施任务的单独授权。
