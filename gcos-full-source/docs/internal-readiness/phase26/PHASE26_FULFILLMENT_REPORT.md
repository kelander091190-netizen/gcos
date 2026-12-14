# 模块 F：Fulfillment 持久化与退款后权益撤销

## 已验证的数字商品权益链

- 订单 `paid` 后 `ensureEntitlement()` 写入 `delivery_entitlement`（UNIQUE(order_id)，幂等）。
- `OrderService.getBuyerDownload()` 要求订单 paid + entitlement active + 文件快照一致 + 文件 clean/final_* 齐全；否则 403。
- Phase25 E2E 实测：重复 Mock 支付 201 且权益不重复；错误 token 403；未支付订单下载 403。
- 权益撤销表/函数 `entitlement_revoke_task`、`gcos_refund_ensure_revoke_task` 等已存在（Phase25 结构证据）。

## 阻断

- `service_order` / `service_order_event` / `service_profile` 依赖 Migration 0043，隔离库不存在；服务型履约保持 `BLOCKED_MIGRATION_0043`。
- 退款成功后的权益撤销端到端链因退款 422（权威证据缺失）无法触发；本轮未伪造退款成功或撤销结果。

## 判定

```text
FULFILLMENT_PERSISTENCE: PARTIAL（数字权益真实持久化已验；服务履约 BLOCKED_AUTH）
REFUND_ENTITLEMENT_REVOCATION: PARTIAL（结构与函数就绪，端到端缺合法退款样本）
```
