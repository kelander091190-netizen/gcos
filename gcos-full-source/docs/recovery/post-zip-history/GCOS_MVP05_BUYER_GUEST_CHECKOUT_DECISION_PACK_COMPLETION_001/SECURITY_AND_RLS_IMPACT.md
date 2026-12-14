# 安全、RLS 与权限影响评估（SECURITY_AND_RLS_IMPACT）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION` |
| 覆盖差距 | C-2、C-3、C-5、C-6、C-7、C-9；关联全部 |
| 冻结依据 | 0001_auth_tenant.sql、0006_orders_delivery.sql、0013/0014、16A Q-A、PRD H1/N |

---

## 1. 必须保持的不变量

1. `gcos_app` 继续 `NOSUPERUSER NOBYPASSRLS`，不得获得 BYPASSRLS 或 SUPERUSER。
2. 业务读写必须进入 `withTenant`，使用 `SET LOCAL app.tenant_id / app.user_id`。
3. tenant 恒由服务端 session / store / Quote 快照派生，客户端提交 tenant 不生效。
4. 凭证表是无 RLS 的**精确键信任域**，不是 RLS 遗漏：`app_session`、`order_access`、`quote_access`、`buyer_session`、`platform_session`。
5. 明文 token 不落库、不进 URL、不进日志、不进 localStorage；库内只存 `sha256(token)`。
6. 金额、币种、费用、税、商品快照由服务端 Quote 生成；客户端零可信金额。
7. `gcos_quote_order_finalize` 继续承担最终消费 Fail-Closed 门禁；不改签名/intent 白名单。
8. 订单、支付、退款、账本、争议、审计禁止硬删除；临时会话可撤销/封存。
9. MED-3 方案 D 保留 `gcos_app` 直购链路至 S2，不提前撤销。
10. 生产/预生产/未知环境禁止 Mock 支付；Cookie 安全属性 fail closed。

---

## 2. RLS 与权限矩阵

### 2.1 现有对象

| 表/对象 | RLS | `gcos_app` 权限 | 本设计影响 |
|---|---|---|---|
| `tenant` / `store` / `product` / `membership` | ENABLE + FORCE | 受控 SELECT/DML | 不变；Buyer 不进 membership |
| `cart` / `cart_item` | ENABLE + FORCE（0014） | DML | Buyer 入口仍进 withTenant；tenant 由 store 派生 |
| `quote` / `fee_line` / `quote_order_binding` | ENABLE + FORCE | 主要经 facade | 不改 0013；多行快照新增独立表 |
| `customer_order` / `order_item` / `delivery_entitlement` | ENABLE + FORCE | DML（MED-3 保留） | 外层编排在 withTenant 下写，不绕过 RLS |
| `app_session` / `app_user` | 无 RLS | 精确键 | Merchant 域不变 |
| `order_access` | 无 RLS | SELECT/INSERT/UPDATE/DELETE | 继续精确键；明文不落库 |
| `quote_access` | 无 RLS | 无直接表权限，仅 facade | 不削弱；撤销终态不变 |
| `platform_*` | 无 RLS | SECURITY DEFINER | 不变 |

### 2.2 新增对象 `[PROPOSED]`

| 对象 | RLS 建议 | 权限建议 | 安全约束 |
|---|---|---|---|
| `buyer_session` | 无 RLS | 仅通过 Guard/service 精确键查；禁止列表 API | token_hash UNIQUE；revoked/expired/risk fail closed |
| `buyer_identity_link` | ENABLE + FORCE 或 definer 严格约束 | 仅服务端认领流程写 | 一 buyer_ref 只能绑一 user；写审计 |
| `quote_line` | ENABLE + FORCE | 仅 Quote 创建路径写 | 唯一 `(tenant_id, quote_id, line_no)` |
| `checkout_attempt` | ENABLE + FORCE | Checkout service 读写 | `(buyer_ref, idempotency_key)` 唯一；结果不可改写 |
| `order_fulfillment_bridge` | ENABLE + FORCE | Checkout 编排写 | `(order_id)` 主键，`quote_id` 唯一 |
| `delivery_entitlement_item` | ENABLE + FORCE | 支付成功后写 | `(tenant_id, order_item_id)` 唯一 |
| `service_fulfillment` / `service_fulfillment_event` | ENABLE + FORCE | 履约服务写 | 状态机约束；事件 append-only |
| `claim_token` | 无 RLS 精确键 | 仅 claim service | token_hash；过期/尝试次数/单次使用 |

所有新增表必须满足：

- 有 `tenant_id` 的业务表启用 `ENABLE + FORCE ROW LEVEL SECURITY`；
- 无 RLS 表仅作精确键凭证索引，不暴露集合查询；
- 不授予 PUBLIC 权限；
- 不新增 `ON DELETE CASCADE` 到订单/财务历史。

---

## 3. 威胁模型与缓解

| 威胁 | 攻击面 | 缓解 | 当前状态 |
|---|---|---|---|
| 跨商户 Cart 污染 | 客户端提交 store/tenant | tenant 由 store 服务端解析；RLS；`cart_active_buyer_uq` | 设计；运行态未验证 |
| 跨买家 Cart/Quote 访问 | 猜 ULID / buyer_ref | Buyer Session 绑定；ULID 非凭证；资源归属校验 | 设计 |
| 订单号认领伪造 | `order_no` 泄露 | 邮箱验证 + 风控 + 原子认领 + audit；订单号非凭证 | 设计，未实施 |
| Guest token 泄露 | URL / localStorage / 日志 | Secure/HttpOnly/SameSite；只哈希落库；no-store | 设计；现有 quote history 已有 no-store 先例 |
| CSRF | Buyer Cookie 自动携带 | SameSite=Lax + Origin/Referer + CSRF token | 设计 |
| 金额/数量篡改 | Checkout body | v2 hash + 全 item 快照校验 + finalize 主金额断言 | 设计；当前锚商品校验为缺口 |
| 重复下单 | 网络重试 | checkout_attempt + quote_consumed_order_uq | 设计 |
| 凭证倒挂 | `order_access` 无 TTL/revoke | 新生命周期另案；不反向削弱 quote_access | D-2 / D-13 待裁 |
| 限流绕过 | XFF / 多维度 | 已修复独立 bucket + HMAC key + 右起解析；运行态未测 | 源码 PASS；真实 Redis NOT RUN |
| Mock 支付误用 | 环境分类 | `unknown/production/preproduction` fail closed | 源码 PASS；运行态未测 |
| 硬删除交易 | GRANT DELETE | 流程禁止；只允许会话撤销/封存 | 设计；需审计验证 |
| 凭证泄露到错误响应 | 异常/traceback | SEC-14：不输出 token、hash、连接对象、敏感诊断 | 必须保持 |

---

## 4. 权限边界与 SECURITY DEFINER

### 4.1 冻结门面

- `gcos_quote_access_lookup` 和 `gcos_quote_order_finalize` 为受信任计算基；
- `gcos_app` 仅通过 GRANT EXECUTE 调用；
- 不改签名、intent 白名单、owner、REVOKED PUBLIC ACL；
- 外层 Checkout 不重新实现 token 校验，不改 `app.tenant_id` 到非服务端值。

### 4.2 新增编排层

推荐做法是**应用事务内编排**，不是新增一个万能 definer：

- 使用 `withTenant` 获取事务客户端；
- 调用冻结 finalize；
- 以同一客户端写 `order_item` / `order_access` / attempt；
- 由 RLS 与唯一约束保证租户隔离与幂等；
- 若 D-7 选择新增 definer，必须限定参数、owner、ACL 与审计，且仍调用冻结 finalize。

### 4.3 禁止的旁路

- Cart 阶段验证或使用 Quote Access token 作为授权；
- 以 `buyer_ref` 或 email 直接查订单；
- 以订单号重签访问凭证；
- 直接 UPDATE `quote.status` 或 `quote_access.revoked_at`；
- 在应用层伪造 `app.tenant_id` 覆盖冻结门面的租户上下文。

---

## 5. 凭证生命周期

| 凭证 | 当前 | 目标 | 约束 |
|---|---|---|---|
| `gcos_session` | 有 revoked/expired | 不变 | Merchant 域 |
| `gcos_platform_session` | definer 解析 | 不变 | Platform 域 |
| `quote_access` | 有 credential_expires/revoked/history | 不削弱 | 冻结语义 |
| `order_access` | 无 TTL/revoke/claim | 另案对称化或保持短期 token + 重签 | D-2/D-13 |
| `buyer_session` | 不存在 | 新增；expired/revoked/risk/rotate | D-1/D-2 |
| `claim_token` | 不存在 | 一次性、30min PROPOSED、5 次尝试 | D-2/D-8 |
| `checkout_idempotency_key` | 不存在 | 绑定 buyer_ref + fingerprint | D-4 |

---

## 6. 硬删除与数据保留

- 不因 Guest 会话过期而删除订单、Quote、支付、账本、争议、审计。
- `buyer_session` 的撤销/清理只影响临时身份域；历史订单通过 buyer_ref + link 保留可追溯性。
- 所有新表禁止 `ON DELETE CASCADE` 指向交易历史。
- Claim 冲突不删除原归属，不覆盖审计；进入人工争议流程。
- 凭证清理不得被解释为交易记录删除。

---

## 7. 运行态验证缺口（当前）

| 项目 | 状态 |
|---|---|
| 真实 PostgreSQL + `gcos_app` 认证 | `NOT RUN / AUTH_FAIL` 历史状态未变 |
| E13 | `UNKNOWN` |
| Cart PG 集成 T1～T12 | `BLOCKED / NOT RUN` |
| 真实 Redis 限流 | `NOT RUN` |
| 真实支付 Provider | `NOT CONNECTED` |
| 新增 Buyer/Checkout 运行态 | `NOT IMPLEMENTED / NOT RUN` |

本文件中的“验证要求”均为未来实施阶段的门禁，不代表已经通过。

---

## 8. 未来安全测试清单

- RLS：跨 tenant/跨 buyer/跨 store 读写拒绝；
- Guard：无效/过期/撤销/风控 Buyer Session fail closed；
- CSRF：跨站 POST 拒绝；
- 凭证：明文不落库、不进日志、不进 URL；
- 幂等：并发重放仅一订单；
- 认领：并发仅一个成功，失败不覆盖；
- 金额：全 item 篡改拒绝；
- 支付：重复 webhook、金额不匹配、乱序事件；
- 交付：仅已授权买家与有效 entitlement 可下载；
- 硬删除：交易/审计记录无业务硬删除路径；
- 限流：独立 bucket、HMAC key、代理链；
- 秘密扫描：无口令、token、DSN、Provider secret 泄露。

---

## 9. 待裁决项

D-1、D-2、D-3、D-4、D-7、D-8、D-11、D-12、D-13。

---

## 10. 停止声明

本文件只评估安全与 RLS 影响。未修改权限、RLS、凭证、源码或冻结文件。等待创始人裁决与实施授权。
