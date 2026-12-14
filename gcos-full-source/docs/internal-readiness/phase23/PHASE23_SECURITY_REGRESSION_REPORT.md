# Phase 23 安全回归报告

## 结果

`SECURITY_REGRESSION: PASS_WITH_GAPS`

## PASS 证据

- API 全量测试：1008 passed / 171 skipped / 0 failed。
- Web 全量测试：269 passed / 0 failed。
- typecheck、lint、format:check 全部 PASS。
- 未授权 `GET /platform/audit`：401 `PLATFORM_UNAUTHENTICATED`。
- 未授权 `GET /merchant/team/members`：401 `AUTH_UNAUTHENTICATED`。
- 虚构商户读取不存在/其他租户商品 ID：404 `PRODUCT_NOT_FOUND`。
- 错误订单访问 token：403 `ORDER_INVALID_ACCESS`。
- 平台虚构账号审计访问 200，offset/sort/filter 参数未绕过权限。
- B-02/B-03 缺函数时返回 500 `INTERNAL_ERROR`，未泄露内部 SQL/ID/租户信息；但错误分类仍不理想，记为 GAP。
- 冻结三哈希未变。
- Phase23 变更源码敏感模式扫描 0 hit；无真实 Provider 凭证、真实资金、真实身份资料、生产邮件配置。

## 边界

- 未启用生产 MFA Enforce；隔离 API 使用 `MFA_ENFORCEMENT_MODE=shadow`。
- 为验证 Mock 交易，隔离 API 使用 `NODE_ENV=development` 与 `MOCK_PAYMENT_ENABLED=true`；未用于生产或预发布。
- 未接真实 Webhook、真实 Provider、真实退款/结算。

## GAPS

- 生产 MFA Enforce、健康 ready 真探针、真实邮件、真实身份资料、Provider Sandbox/合同未验证。
- B-03 的 500 retryable 应进一步收敛为明确的 BLOCKED/DEPENDENCY 错误码，但本阶段不改冻结语义。
