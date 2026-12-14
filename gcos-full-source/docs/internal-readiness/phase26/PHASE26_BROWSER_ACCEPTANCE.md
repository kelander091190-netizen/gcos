# 模块 I：新版 UI 浏览器逐项验收

## 本轮可验证范围

当前正式前端是已合入的新版 UI（`ConsoleShell`）。Phase26 代码变更集中在 API：分类策略、presign、测试断言；**没有新增或修改新版 UI 页面**（任务书禁止重设计 UI）。

- 新版 UI 24 条平台路由中**不存在**分类策略列表/详情/编辑页面；因此平台分类策略的 UI 交互为 `NOT_IMPLEMENTED`，没有用旧后台页面替代。
- 商户商品/订单/文件上传等页面的新版 UI 交互证据沿用 Phase25/UI 合入轮次截图；本轮未新增可重复的逐按钮点击脚本，不能把旧截图当作本轮新证据。
- 商品创建、文件扫描状态、下载按钮、退款展示等逐项点击验收：`IMPLEMENTED_NOT_VERIFIED` / 受 MinIO/ClamAV 与退款证据阻断。

## 已完成的运行时验证（API 层）

分类策略 API 以真实平台会话验证（详见 `API_RUNTIME_EVIDENCE.json`）：登录 201、列表 200、详情 200、无审计函数写入 403。这不是浏览器 UI 证据。

## 判定

```text
MERCHANT_BROWSER_ACCEPTANCE   PARTIAL（沿用新版 UI 合入轮次，本轮未逐按钮重跑）
PLATFORM_BROWSER_ACCEPTANCE   PARTIAL（分类策略页面 NOT_IMPLEMENTED）
W3_BROWSER_ACCEPTANCE         PARTIAL（本轮未重跑 D2 矩阵）
```

解除条件：在下一轮为新版平台 UI 增加分类策略页面，并按桌面/移动逐项点击录制操作结果。
