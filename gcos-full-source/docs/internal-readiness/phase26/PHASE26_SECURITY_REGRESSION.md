# 安全与回归

## 冻结边界

```text
session.guard.ts          ae4ce7cd… 未变
platform.guard.ts         1f2cf6c2… 未变
payment-state-machine.ts  b2eb4b06… 未变
```

- 未改支付/退款/资金冻结语义；未执行 0043/0044/0046；0014a 仍为只读建议。
- 未连接生产 DB、未部署、未接 Provider、未处理真实资金/身份。
- 未关闭 RLS、未放宽 Guard、未绕过 Step-up。

## 本轮新增安全行为

- 分类策略更新无审计函数时 403 fail-closed；不直接 UPDATE 表。
- 下载签名 URL 在未配置对外 Endpoint 的生产环境直接拒绝，不再回退内网地址。
- cart 集成测试从硬编码库名改为显式 allowlist，避免误报且未跳过断言。

## 回归

API 全量 1135 passed / 0 failed；Web 3/3；typecheck/lint-equivalent、baseline 21/21、ledger 54/54；冻结哈希未变。官网/Buyer/W3 页面代码本轮未改，沿用新版 UI 合入轮次回归结论。

```text
SECURITY_REGRESSION: PASS（隔离口径）
OFFICIAL_SITE_REGRESSION / BUYER_REGRESSION / W3_PUBLIC_RENDER_REGRESSION: PARTIAL（本轮未逐页浏览器重跑）
```
