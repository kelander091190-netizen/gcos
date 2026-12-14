# Phase 21 安全回归报告

## 结论

`SECURITY_REGRESSION: PASS`  
`FROZEN_SEMANTICS: PASS`

## 执行内容

1. 全量测试：API 970 passed / 171 skipped / 0 failed；Web 264 passed / 0 failed。
2. 定向安全/HTTP 接线：`buyer-http-wiring.test.ts`、`security-wiring.test.ts`、`phase20-http-contracts.test.ts`、`refund-controller.test.ts` 通过。
3. RLS / Tenant：
   - 0043 静态策略为 FORCE RLS + tenant GUC，上下文缺失 fail-closed。
   - 隔离 PG16 只读确认 customer_order、delivery_entitlement、refund_request 为 FORCE RLS。
   - B-05 HTTP 验证其他买家无法看到或 claim 购物车。
   - B-02/B-03 未通过客户端 orderId 绕过服务端解析；但因 0043 缺失而 BLOCKED。
4. 冻结哈希：
   - session.guard.ts `ae4ce7cd…`
   - platform.guard.ts `1f2cf6c2…`
   - payment-state-machine.ts `b2eb4b06…`
   - 三者均未变。
5. 敏感扫描：Phase21 报告中排除 API 启动日志后 0 hit；启动日志中的 2 个匹配为 `/auth/password-reset/...` 路由名，非凭据，已在门禁日志标注为误报。

## 边界

- 未执行真实 Provider、真实退款、真实资金操作或生产 MFA enforce。
- 未关闭 RLS、未使用全局共享连接、未以假数据冒充真实 PG16 验证。
- 未修改尚未批准的商业语义。
