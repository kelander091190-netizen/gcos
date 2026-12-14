# Founder Decision Freeze — Buyer Checkout Continuous Implementation

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`  
**文件性质：** 追加式决策冻结归档；不覆盖任何历史决策文件  
**授权状态：** `FOUNDER AUTHORIZED — CONTINUOUS EXECUTION`  
**冻结范围：** S1–S5 源码实施、新 Migration 文件创建、离线验证、真实 Nest HTTP 测试、阶段独立复审  
**明确未授权：** SQL/Migration 执行、真实 PostgreSQL/Redis 连接、生产凭证、支付 Provider、部署、S6–S8

---

## 1. 冻结依据

1. `FOUNDER_DECISIONS_FINAL.md` — FINAL-1.0，D-1～D-13 已批准。
2. `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-REVISION-001` — 最终设计修订。
3. 本任务书中创始人授权声明：`FOUNDER AUTHORIZED — CONTINUOUS EXECUTION`。

历史文件均保持原样；本文件只追加记录当前冻结事实。

---

## 2. 已冻结架构决策

### 2.1 Trust Anchor

```text
方案: A — 订单侧可信 Guest Principal 锚点
表: guest_order_trust_anchor
buyer_ref 来源: Buyer Session 服务端派生
客户端 buyer_ref: 禁止作为可信输入
订单关联: (order_id, order_no, tenant_id) 复合外键
绑定字段: 不可修改
状态迁移: 仅 ACTIVE → REVOKED
硬删除: 禁止
历史订单: 不自动回填
```

### 2.2 数据库安全基线

目标基线：

```text
SECURITY DEFINER functions: 30
gcos_app EXECUTE:            24
gcos_test_app EXECUTE:       0
PUBLIC EXECUTE:              0
```

执行约束：

- 该数字是**目标**，不是通过修改静态断言制造的结果。
- 实施前已逐项核对当前源码、0015 和 G12 基线。
- 不修改 0015 原文件；新增验收脚本以独立文件发布。
- 不为了让测试通过而放宽函数白名单、角色权限或冻结安全边界。

### 2.3 公开购买路径

```text
公开商品浏览: 匿名允许
Buyer Session: POST /buyer/session 建立
可信订单路径: POST /buyer/orders
旧公开订单路径: POST /public/orders 保留 legacy unanchored
旧路径伪造 Trust Anchor: 禁止
orderNo + email 认领: 禁止
```

### 2.4 事务一致性

Quote Checkout 同事务顺序：

```text
finalize → Trust Anchor → order_item → order_access → fulfillment bridge → checkout_attempt
```

任一步失败整体回滚；不得先提交订单再异步补写 Trust Anchor；履约桥接保留 `anchor_id`。

---

## 3. 实施边界

### 3.1 允许

- 修改相关应用源码和测试。
- 新增 S3/S4/S5 所需 Migration 文件。
- 修复独立复审发现的问题并重跑验证。
- 真实 Nest HTTP 测试（仅本地 TestingModule + listen(0)）。
- 静态安全检查和 SHA 证据生成。

### 3.2 禁止

- 执行任何 SQL / Migration Up / Down。
- 连接真实 PostgreSQL / Redis。
- 修改数据库角色、权限、RLS 或生产数据库。
- 读取、复制、轮换生产凭证；执行 Credgen / T-08。
- 启用真实邮件、支付、Provider 或资金结算。
- 部署生产环境或修改云端资源。
- 修改冻结 PRD、历史决策文件与冻结 Migration。
- 删除、清理或覆盖备份。
- 启动 S6–S8。

---

## 4. 条件性冻结项

D-4 `pending` 超时窗口仍未冻结。实施中：

- 不得自行选择分钟数。
- 不得把未冻结值写成默认值。
- `checkout_attempt` 将以 fail-closed 配置实现；缺少显式超时配置时，过期回收路径拒绝执行并输出集中决策请求。
- 超时候选值与故障恢复分析统一写入本任务交付包中的 `DECISION_REQUEST_PENDING_TIMEOUT.md`。

---

## 5. 冻结结论

```text
DECISION FREEZE: COMPLETE
SOURCE IMPLEMENTATION: AUTHORIZED (S1–S5)
MIGRATION FILE CREATION: AUTHORIZED (EXECUTION NOT AUTHORIZED)
REAL DATABASE / REDIS: NOT AUTHORIZED
PAYMENT / PRODUCTION / S6–S8: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```

本文件完成后，实施按依赖连续推进；每个阶段仍需保留独立复审证据，不得仅凭修复报告宣布 PASS。
