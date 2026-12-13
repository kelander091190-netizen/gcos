# PHASE33 数据库 Schema 报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
纪律: 复用既有迁移，禁止改写冻结历史 Migration；新增从 0052 起，仅隔离 PG16 验证，不碰生产；权威账本 V2 Phase B 未授权（BLOCKED_AUTH）。

## 1. 迁移序列现状（实读 infrastructure/db/）

0001–0051 连续。支付/商业相关既有迁移：

| 编号 | 用途 |
|---|---|
| 0006 | orders / delivery（冻结） |
| 0013 / 0013 patch / 0014 / 0014a | quote fee / cart / cart guard（冻结） |
| 0019 | checkout_attempt |
| 0020 | guest_order_trust_anchor |
| 0021 / 0022 | order_fulfillment_bridge |
| 0023 | payment_event_intake（支付事件接收） |
| 0024 | financial_ledger（账本 + reconciliation_case） |
| 0025 | refund_lifecycle（退款状态） |
| 0026 | commercial_v1_operations |
| 0027 | mock_order_binding（支付-订单桥接） |
| 0031 / 0032 | ops_outbox / ops_lifecycle persistence |
| 0035 | ops_idempotency |
| 0036 | provider_foundation |
| 0037 / 0038 | merchant RBAC settlement / reporting governance |
| 0043 / 0044 / 0046–0049 | Phase20/31 persistence（历史 DB 状态由隔离验证裁决） |
| 0050 | feature_flag（Phase32，FORCE RLS + 双 GUC + append-only） |
| 0051 | order_idempotency（Phase32，部分唯一索引） |

## 2. 复用原则（禁止第二套）

- 支付：复用 0023 payment_event_intake + 0027 桥接；不建 order_payment_link。
- 账本/对账：复用 0024 financial_ledger / reconciliation_case。
- 退款：复用 0025 refund_lifecycle。
- Provider：复用 0036 provider_foundation + binding store。
- 订阅：复用 0044 subscription_usage_and_incident + unified PG repo。
- 费用：新增规则与快照表（0052），不复用支付表存费用规则。

## 3. 新增迁移 0052（C 组实施，隔离验证）

用途：平台费用规则版本化 + 费用快照持久化。设计约束（待 C 组落地后逐项核对）：
- 所有租户数据表带 tenant_id；适用表 ENABLE + FORCE RLS。
- 复用 gcos_tenant_id() 与双 GUC 租户上下文，fail-closed。
- gcos_app 无 BYPASSRLS。
- 金额 NUMERIC(20,0)（整数 minor），显式 currency CHAR(3)/TEXT。
- 幂等键、唯一约束、审计字段（created_at/updated_at/actor）。
- 规则版本 + 生效/失效时间 + approvalRef；历史快照不可变。
- 提供 down migration；隔离库 Up/Down/Re-Up 验证。

状态: C 组文件落地后由 F 组执行隔离验证，实测结果写入 `PHASE33_TEST_REPORT.md` 与 evidence。本文件在集成后核对最终字段。

## 4. 安全基线（所有新增/修改表）
1. tenant_id 正确；2. 适用表 FORCE RLS；3. 复用 gcos_tenant_id()/withTenant()；4. 双 GUC fail-closed；5. gcos_app 无 BYPASSRLS；6. 跨租户查询 DB 层阻断；7. Provider 密钥不明文；8. Webhook 防重放；9. 支付接口幂等；10. 精确数值类型；11. 显式币种；12. 关键操作审计；13. 高风险 Step-up；14. 后台权限服务端校验；15. 敏感日志不泄漏。

## 5. 隔离验证环境
- Docker postgres:16.6，隔离库新号段 `gcos_full_mig_verify_009`，验证后清理归零。
- 不连生产；权威账本 APPLIED 不伪造（BLOCKED_AUTH）。
- 原始命令与输出落 `evidence/`。
