# Security Regression Report

覆盖：RBAC、Tenant Isolation、RLS、CSRF、XSS、SQL Injection、文件上传、API 参数校验、敏感数据、审计、资金状态展示。

## 证据

- `runtime/P13_FROZEN_AND_SECRETS.evidence.json`
- `runtime/P13_SECURITY_REGRESSION.evidence.json`

## 判定

`SECURITY_REGRESSION: PASS_WITH_GAPS`。`runtime/P13_SECURITY_REGRESSION.evidence.json` 15/15 PASS、0 failed；`runtime/P13_FROZEN_AND_SECRETS.evidence.json` 冻结守卫 2/2 匹配、564 文件敏感扫描 0 hit；`runtime/P13_RUNTIME_SMOKE.evidence.json` 四个新增端点未认证访问均 401。运行态修复了 `buyerView` 对受限表的直读，改为 SECURITY DEFINER 只读函数；没有给应用角色授予额外表权限。缺口：未做生产渗透测试、真实身份资料/KYB 或 Provider 密钥验证。
