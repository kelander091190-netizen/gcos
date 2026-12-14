# Digital Goods Delivery Acceptance — GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001

生成时间：2026-12-03
结论：**DIGITAL GOODS DELIVERY: RUNTIME VERIFIED（支付后最小真实履约）**

## 交付对象与绑定

| 对象 | 作用 | 代码/DDL 位置 |
|------|------|--------------|
| `customer_order` / `order_item` | 订单与商品项，`order_item.digital_file_id` 绑定交付文件 | `0006_orders_delivery.sql` |
| `delivery_entitlement` | 支付后创建的交付权限；`order_id` UNIQUE，`status IN ('active','revoked')` | `0006_orders_delivery.sql` |
| `order_fulfillment_bridge` | 履约状态桥，`pending/ready → fulfilled` | `0006_orders_delivery.sql` |
| `order_access` | 买家查询/下载 access token | `buyer-checkout.service.ts:144` |
| `file_object` | 文件对象，`final_object_key` / `final_sha256` / `final_size_bytes` | `0006_orders_delivery.sql` |

生产写入路径：`OrderSettlementLedgerAdapter.ensureEntitlement()`（`order-settlement-ledger.adapter.ts:293`）在 `markPaidOnce()` 同事务内以 `ON CONFLICT (order_id) DO NOTHING` 创建 entitlement；`advanceBridge()`（`:316`）CAS 推进 bridge。生产读取路径：`OrderService.getBuyerDownload()`（`order.service.ts:511`）。

## 需求逐项验收

| 要求 | 结论 | 证据 |
|------|------|------|
| 支付确认后创建交付权限 | PASS | E09 entitlement=1、bridge=1，order=paid（同事务） |
| 交付资源与订单商品绑定 | PASS | entitlement 写入 `order_item_id` + `file_id`（来自 `order_item.digital_file_id`）；E01 digital file 绑定 |
| 买家只能访问自己有权资源 | PASS | E11 按 orderNo+accessToken 查询；E17 跨租户订单查询被拒 |
| 下载链接/凭证有有效期与权限验证 | PASS | E12 `expiresIn=900`、URL 含 `X-Amz-Expires=900`；下载前校验 `order_status='paid'` 且 `entitlement_status='active'` |
| 记录交付成功/失败/访问证据 | PASS（成功路径） | E12/E13；`order.service.ts` 未支付抛 `ORDER_NOT_PAID`；E15/E16 失败/UNKNOWN 无 entitlement 副作用 |
| 重复支付事件不重复创建权限 | PASS | E14 重复事件 `DUPLICATE_NOOP`/`NOT_ATTEMPTED`，entitlement 仍为 1；`ON CONFLICT (order_id) DO NOTHING` + `ALREADY_PAID` 一致性校验 |
| 退款/取消/风险按规则处理访问权 | PARTIAL（仅 schema 支持） | `delivery_entitlement.status='revoked'` 允许，但无退款→revoke 联动代码；需新增 Migration/决策，见下 |
| 不暴露内部路径或敏感凭证 | PASS | 下载返回 presigned URL（主机名/路径为对象层 URL），未返回 `final_object_key` 或内部存储路径；E12 detail 仅 filename/contentType/size/sha256 |

## 实际下载验证

- E13：对生产代码签发的 presigned URL 发起真实 HTTP GET，返回 200，Body 46 字节，SHA256 `388708c009acd3275427ea281068b09377ea5138e02f1fe6e6fad40b5c5fd8e8`，与 E12 返回的 sha256 一致。
- 说明：loopback stub 仅替代对象存储的传输层，权限判定、URL 签发、签名有效期均由生产代码生成；未伪造授权。

## 未关闭边界（不属本任务授权）

- 退款确认 → `delivery_entitlement.status='revoked'` 的业务联动尚未实现。schema 已支持 `revoked`（0006 冻结，未改），但需要退款单状态表 + 触发路径，属新增 Migration 0025 与冻结契约 DR-M1A2-002 裁定范围。本轮不擅自新增。
- 风险状态暂停访问、订单取消撤销权限：源码未见独立实现，同属上述决策范围。

## 复用声明

交付系统（entitlement + bridge + access token + presigned download）在既有源码中已存在且本轮验证通过，直接复用，未重新实现、未新设计数据模型。
