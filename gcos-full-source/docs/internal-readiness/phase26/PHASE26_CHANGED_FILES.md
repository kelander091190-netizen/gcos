# Phase26 修改文件清单

## 产品源码

| 文件 | 变更 |
| --- | --- |
| `apps/api/src/platform/category-policy.service.ts` | 新增：幂等默认分类初始化、只读查询、审计写入适配 |
| `apps/api/src/platform/platform.module.ts` | 注册/导出 CategoryPolicyAdminService |
| `apps/api/src/platform/platform.controller.ts` | 新增 3 条平台分类策略 API |
| `apps/api/src/files/presign.ts` | 新增：内部/对外签名 Endpoint 分离与生产 fail-closed |
| `apps/api/src/files/file.service.ts` | 下载签名改用 `presignDownload` |
| `apps/api/src/order/order.service.ts` | 买家交付签名改用 `presignDownload` |
| `apps/api/src/cart/cart.postgres.integration.test.ts` | 冻结库名断言改为显式隔离库白名单 |
| `apps/api/src/files/presign.test.ts` | 新增：签名 Endpoint 安全测试 |
| `apps/api/src/platform/category-policy.service.test.ts` | 新增：默认策略幂等与审计 fail-closed 测试 |

## 交付物与建议

- `docs/internal-readiness/phase26/*`（15 份报告 + 日志 + 哈希 + 运行时证据）
- `docs/internal-readiness/phase26/0047_phase26_category_policy_admin_PROPOSED_NOT_EXECUTED.sql`：建议迁移，**未执行、未进迁移目录、未改账本**

## 未修改

新版 UI 源码、官网/Buyer/W3 页面、支付/退款/资金语义、RLS/Guard/Step-up、migration 文件。
