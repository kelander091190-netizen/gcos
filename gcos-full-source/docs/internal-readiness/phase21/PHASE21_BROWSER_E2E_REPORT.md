# Phase 21 浏览器 E2E 报告

环境：Microsoft Edge headless `--dump-dom`；Web `127.0.0.1:3000`（`API_UPSTREAM=http://127.0.0.1:3102`）；API `127.0.0.1:3102`；隔离 PG16 `gcos_phase8_e2e_pg16_rt_001`。  
虚构买家邮箱仅使用 `@example.test`，无真实身份、真实 Provider 或真实资金。DOM 证据保存在 `runtime/browser/*.dom.html`。

| 路由 | 观察结果 | 判定 |
|---|---|---|
| `/w/p15-digital-store` | 渲染 `<h1>数字商品商店</h1>` | PASS |
| `/s/gcos-demo-store` | 渲染店铺名与商品卡 | PASS |
| `/s/gcos-demo-store/products/{id}` | 渲染商品标题、USD 99.00、立即购买 | PASS |
| `/checkout/gcos-demo-store/{id}` | 渲染确认订单、商品与价格 | PASS |
| `/cart/recover` | 渲染跨设备购物车恢复页，未出现 buyerId 输入 | PASS |
| `/refunds` | 渲染退款申请页与订单号输入 | PASS |
| B-02/B-03 实际提交 | 需 0043 DEFINER 函数；未执行 | BLOCKED |

## 说明

- 首次 Web dev 因旧 `.next` 出现 `Cannot find module './1442.js'`，已清理重建；随后因 `API_UPSTREAM` 默认指向 3001 导致代理 500，已以 `API_UPSTREAM=http://127.0.0.1:3102` 重启并复验 200。
- W3 站点 `products` 数组为空，因此浏览器中没有真实商品卡购买按钮； Phase20 静态测试覆盖按钮生成逻辑，但不冒充浏览器 E2E。
- 五条 E2E 的最终状态见 `PHASE21_RUNTIME_READINESS_REPORT.md`。
