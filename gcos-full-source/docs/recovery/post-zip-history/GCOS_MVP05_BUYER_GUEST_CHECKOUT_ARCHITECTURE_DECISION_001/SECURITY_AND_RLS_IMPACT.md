# 安全与 RLS 影响评估（SECURITY_AND_RLS_IMPACT）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 性质 | 安全边界分析（**未实施**；所有建议需独立授权） |
| 冻结依据 | 0001_auth_tenant.sql、0006_orders_delivery.sql、0013_quote_fee.sql、0014_cart.sql、16A Q-A |

---

## 1. 不变量（必须保持）

1. `gcos_app` 为 `NOSUPERUSER NOBYPASSRLS`（0001:11-17），所有业务读在 `withTenant` 的 `SET LOCAL app.tenant_id/user_id` 下进行。
2. tenant 恒服务端派生，客户端提交的 tenant 不生效（PRD 安全规则；0001 `gcos_tenant_id()` 用 `::character(26)` 防截断）。
3. 凭证表（order_access / quote_access / 新增 buyer_session）保持无 RLS 的**精确键可达信任域**：明文不落库、不进日志，解析后才进 `withTenant` / RLS。
4. 金额、币种、费用、商品快照由服务端 Quote 生成，客户端不得提交可信值。
5. 最终消费门禁由冻结 `gcos_quote_order_finalize` Fail-Closed 承担，不改签名/intent 白名单（16A Q-A:32）。
6. MED-3 方案 D：保留 `gcos_app` 直购链路至 S2，权限收敛列为 S2 前置阻塞（01_FOUNDER_DECISIONS:24）——本设计**不**提前撤销。

---

## 2. RLS 矩阵（现状与影响）

| 表 | RLS | gcos_app 权限 | Buyer/Guest 设计影响 |
|---|---|---|---|
| `tenant` / `membership` / `merchant_profile` | ENABLE+FORCE | 受控 | 不变；Buyer 不进 membership |
| `customer_order` / `order_item` / `delivery_entitlement` | ENABLE+FORCE | 有 DML（MED-3 保留） | Buyer 读经 order_access 解析后 withTenant；不新增绕过 |
| `quote` | ENABLE+FORCE | 经 facade | Buyer 读经 quote_access facade；不改 |
| `cart` / `cart_item` | ENABLE+FORCE（0014:125-137） | 有 DML | Buyer 入口仍进 withTenant，tenant 由 store 派生 |
| `app_session` / `app_user` | 无 RLS | 按 token 精确查 | 不变（Merchant 域） |
| `order_access` | 无 RLS | GRANT SELECT/INSERT/UPDATE/DELETE（0006:213） | 凭证索引，明文不落库；设计保持 |
| `quote_access` | 无 RLS | 无表权限，仅 SECURITY DEFINER facade | 设计保持；撤销终态 |
| `buyer_session`（新增 [PROPOSED]） | 建议无 RLS | 仅按 token_hash 精确查，禁止列表/导出 | 新信任域，须 Fail-Closed 校验 revoked/expired |
| `platform_*` | 无 RLS | SECURITY DEFINER | 不变 |

---

## 3. 威胁与缓解

| 威胁 | 攻击面 | 缓解（设计） | 冻结依据 |
|---|---|---|---|
| 跨商户购物车 | 客户端提交 tenant_id / store_id | tenant 从 store 服务端解析；cart_active_buyer_uq；RLS FORCE | 0001、0014:70-72、D2:4181 |
| 跨买家访问 Cart/Quote | 猜测 ULID / buyer_ref | buyer_session 绑定 buyer_ref；id 非凭证（PRD H1）；凭证精确键 | PRD H1、16A Q-A:28 |
| 订单归属伪造 | 仅凭 order_no 认领 | 邮箱验证 + 风控 + 原子条件更新 + audit；订单号非凭证 | PRD B1:4100、BUY-002:1803 |
| Guest token 泄露 | URL/localStorage/日志 | 仅 Secure+HttpOnly+SameSite Cookie；token_hash 落库；no-store | PRD B1:4100、quote history 现有做法 |
| 金额篡改 | 客户端提交金额 | 全 item 服务端快照校验；finalize 金额断言（patch 三处） | 0013、差距 C-8 |
| 重放/重复下单 | 网络重试 | checkout_idempotency_key + quote_consumed_order_uq + facade 重放语义 | PRD BUY-007、16A Q-A |
| 凭证倒挂 | order_access 无过期/撤销 | 设计对称生命周期；不得因此改 quote_access 冻结语义 | 差距 C-2 |
| 限流绕过 | 变换 XFF / 维度 | 独立 bucket + HMAC key + TRUST_PROXY 右起解析（已实施安全修复） | SECURITY-FINDINGS-REPAIR-001 |

---

## 4. 关键风险裁决项

1. **R-1 凭证保护倒挂**：`quote_access` 有 credential_expires_at / revoked_at / history 窗口，`order_access` 无过期/撤销/认领字段（0006:205-211）。设计建议对称化，但**不得**反向削弱 quote_access（冻结）。
2. **R-2 MED-3 权限面**：`gcos_app` 仍保留 `customer_order` 直接 DML 与 `order_access` DELETE 授权。这是已接受的过渡风险（方案 D），本设计不扩大也不提前撤销；Buyer 入口不得依赖直接 DML 绕过门面。
3. **R-3 硬删除口径**：PRD H1:4333 `[MUST]` 禁止订单/支付/账本硬删除，与 `GRANT DELETE` 权限面不一致。权限面 ≠ 执行面：本设计不新增任何硬删除路径；Guest 凭证清理只删临时会话数据，不删交易/财务记录（PRD B1:4108）。
4. **R-4 finalize 履约缺口**：不改 16A Q-A:32 红线前提下修复 order_item/order_access/entitlement 缺口，是 Checkout 上线的**前置阻塞**（见 IMPLEMENTATION_BREAKDOWN D-7）。

---

## 5. 验证要求（未来实施阶段，本包不执行）

- 真实 PG 连接 + `gcos_app` 认证 + RLS 断言（当前 E13 UNKNOWN，未通过）。
- Buyer Session 无效/吊销/过期 Fail-Closed 测试；跨买家/跨商户越权 404 测试（防枚举）。
- 并发认领仅一个成功；并发重放仅一个订单。
- 限流独立 bucket + HMAC key + 代理链测试（已离线通过，运行态待测）。
- **以上均为 NOT RUN，本设计不声称任何真实运行态验证。**

---

## 6. 停止声明

本文件仅分析安全与 RLS 影响，未修改任何权限、RLS 策略、凭证或源码。完成后停止，等待创始人授权。
