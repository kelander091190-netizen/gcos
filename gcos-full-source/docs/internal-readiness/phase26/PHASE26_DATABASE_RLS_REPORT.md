# 数据库持久化与 RLS/租户隔离

隔离库：`gcos_full_mig_verify_008`（PG16.6），113 表 / 77 表 RLS+FORCE / `gcos_app` NOBYPASSRLS。本轮未改 RLS、未关闭 FORCE、未放宽 Guard。

## 本轮数据库事实

- `ensureDefaults()` 在真实 PG 上写入 4 条缺失的默认分类策略，保留已有 `digital` 夹具行不覆盖（幂等证明）。
- `post_category_policy` 写入走 `gcos_app` INSERT 权限；更新必须走尚未安装的审计 DEFINER 函数，运行时返回 403，无直接 UPDATE 回退。
- `delivery_entitlement` 的订单权益持久化沿用 Phase25 真实验证；本轮未篡改状态。
- 测试夹具在隔离库内创建/清理；平台 owner 夹具与 owner-bootstrap 测试冲突已识别并移除，不把夹具当产品能力。

## 租户隔离结论

沿用 Phase25 已验证证据：跨商户订单/商品访问 404、跨买家退款 404、错误 token 下载 403、未支付订单下载 403。本轮新增 API 不接收客户端 tenantId；分类策略是平台全局配置，经平台会话与权限位保护。

```text
DATABASE_PERSISTENCE:  PARTIAL（新增初始化已真实验证；文件/履约受环境或迁移阻断）
RLS_TENANT_ISOLATION:  PARTIAL（核心链路已证；全量逐页面未重跑）
```
