# 新版 UI 交互完整性审计

分类：`REAL_API_ACTION` / `LOCAL_PRESENTATION_ONLY` / `DISABLED_BY_PERMISSION` / `DISABLED_BY_BUSINESS_RULE` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH` / `NOT_IMPLEMENTED`。

## 已确认 REAL_API_ACTION

- 商户登录 `/login`：`POST /auth/login` 201，跳转 `/dashboard`（浏览器实测）。
- 平台登录 `/platform/login`：`POST /platform/auth/login` 201，跳转 `/platform`。
- 商户订单/商品/仪表盘：`GET /orders`、`GET /products` 真实加载；搜索/筛选在客户端对服务端返回行生效。
- 平台商户管理：`GET /platform/merchants` 真实加载；搜索在客户端过滤服务端行。
- 购物车恢复：`POST /buyer/carts/prepare`、`GET /buyer/carts/recover`、`POST /buyer/carts/recover/:cartId/claim`（沿用新版 UI 已实现链路，Phase25 E2E 已验证 fail-closed）。
- 买家结算/支付/工单/争议表单：新版 UI 原有 `API_PATHS` 调用保留，指向真实后端。

## LOCAL_PRESENTATION_ONLY（明确标注）

- 仪表盘销售趋势图、待办事项、能力横幅：新版 UI 原始 `DEMO_SEED` 示例，未伪装为真实。
- 各静态表格页在 `DEMO_MODE=true` 下的示例行：明确标注"示例数据 · 未连接运行态接口"。
- 真实模式下无后端端点的页面：显示"此页面尚无经核实的真实后端列表接口"，不展示假数据。

## DISABLED / BLOCKED

- 退款全链：`REFUND_AUTHORITATIVE_EVIDENCE_MISSING` → 冻结语义，按钮不可用（BLOCKED_AUTH/业务规则）。
- 数字服务履约：0043 未执行 → `BLOCKED_MIGRATION_0043`。
- 文件上传/扫描/下载：无 MinIO/ClamAV → BLOCKED_EXTERNAL。
- 订阅/事故（0044）：未授权迁移 → BLOCKED_AUTH。
- 平台高风险 Step-up：生产 MFA enforce 未授权，未做真实挑战场景。

## 未逐项点击

W3 编辑器 D2 全矩阵、所有筛选/排序/分页/导出/弹窗/确认/取消按钮未逐页运行态点击，不能判 COMPLETE。

`INTERACTION_COMPLETENESS: PARTIAL`。
