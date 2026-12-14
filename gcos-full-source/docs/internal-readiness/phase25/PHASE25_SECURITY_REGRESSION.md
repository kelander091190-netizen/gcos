# Phase 25 安全与回归报告

## 冻结边界

```text
apps/api/src/auth/session.guard.ts            ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de
apps/api/src/platform/platform.guard.ts       1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81
packages/contracts/src/payment-state-machine b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9
```

三哈希与项目冻结记录一致；未修改 payment.ts / webhook.ts / amount.ts、0006/0013/0014/finalize 签名、intent 白名单与退款语义。未执行 0043/0044/0046 Up/Down；0014a 仅保留既有修复建议。

## 工程回归

- typecheck PASS、lint PASS、format:check PASS（修复后）、verify:baseline 21/21 PASS、verify-migration-ledger 54/54 PASS。
- API 全量 1121 passed / 0 failed / 107 skipped；Web 269 passed / 0 failed。
- cart 集成测试文件因冻结库名断言在全量验证库上 FAIL（测试断言层面），无测试断言失败；未删除或放宽该断言。
- build：API PASS、Web PASS。

## 敏感扫描

扫描 12,577 个源码/文档文件（排除 node_modules、各 .next 产物、dist、扫描器脚本自身），0 hit。日志：`runtime/PHASE25_SENSITIVE_SCAN.log`。

## 未修改保护区的证明

本轮仅修改 5 个源码文件（见 `PHASE25_CHANGED_FILES.md`）；官网、Buyer Shell、公开店铺、W3 公开渲染代码未改。浏览器实际访问了公开店铺、公开商品、W3 公开站与商户后台，均 200 且渲染真实数据；未发现回归。

`SECURITY_REGRESSION: PASS`（隔离环境口径，不等于商业发布就绪）。
