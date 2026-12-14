# Phase 25 数据库持久化与 RLS/租户隔离报告

隔离数据库：`gcos_full_mig_verify_008`（PG16.6，独立容器 55433），113 张表；77 表 `rls=t AND forcerls=t`，36 表为精确键信任域/全局配置；`gcos_app` NOBYPASSRLS。原始输出：`runtime/PHASE25_DB_PERSISTENCE_PROOF.txt`。

## 持久化证据（真实 SQL 回读）

```text
customer_order（虚构买家）:
  GC-20261210-15EA72A2   paid            1999 USD  mock=t  entitlements=1
  GC-20261210-6491A3B2   paid            1999 USD  mock=t  entitlements=1
  GC-20261210-BED2D936   paid            1999 USD  mock=t  entitlements=1
  另有 3 笔 pending_payment，entitlements=0
商品/店铺/网站（P25 前缀）: 3 / 3 / 3
website_version / website_publish: 3 / 3
```

订单金额、币种、状态、Mock 支付标记、权益数量均与 API 响应一致。下架商品公开详情返回 404，证明读取路径跟随权威状态。

## 租户与权限负向

| 场景 | 结果 |
| --- | --- |
| 商户 B 读取商户 A 订单 | 404 |
| 商户 B 修改商户 A 商品 | 404 |
| 买家 B 对买家 A 订单发起退款 | 404 |
| 错误 accessToken 请求下载 | 403 |
| 未支付订单请求下载 | 403 |
| 无租户上下文写入受 RLS 表 | 由既有迁移/Phase24 证据覆盖（本轮未重跑全部表） |

所有业务写入以服务端会话/信任锚解析 tenantId，经 `withTenant` 设置事务级 GUC；未接受客户端 tenantId。

## 边界

- 0043/0044/0046 未执行；`merchant_entity_binding`、`service_order*`、订阅/事故表在本库不存在，相关能力保持 BLOCKED_AUTH。
- 夹具仅写入隔离库：`file_object`（purpose=product_cover/digital_delivery、status=available、scan_status=clean、final_* 齐全）、`product_category_policy`（digital=allowed，P25-FIXTURE-1）、虚构商户/买家会话。无生产数据、无真实用户文件。
- 隔离实例中为运行测试调整了 `gcos_app` 口令；隔离 Redis 执行 FLUSHDB 清除限流计数。两者均不涉及生产环境。
