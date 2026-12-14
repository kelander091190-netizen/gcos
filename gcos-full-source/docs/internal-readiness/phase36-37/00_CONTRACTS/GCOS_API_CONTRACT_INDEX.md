# GCOS Phase36+37 统一契约

- 权威工作区：E://AI智能//2026-11-27-22-41-29//GCOS_WORKSPACE_20261127
- 本目录文件由总架构师维护；各组只可按 TaskList 中文件所有权修改源码与各自报告。
- 冻结三文件哈希不得变：session.guard.ts=ae4ce7cd…；platform.guard.ts=1f2cf6c2…；payment-state-machine.ts=b2eb4b06…
- 外部冻结：真实 Provider、真实资金、真实身份资料、生产 DB、生产部署均未授权。
- Mock/Sandbox/Synthetic 必须标注 NOT_LIVE / authoritative:false / INTERNAL_SIMULATION。

## 统一规则
- Controller 必须先有 operationId、权限位、DTO 校验、tenant scope、错误码、审计与测试。
- 前端只能调用 `apps/web/src/lib/api-endpoints.ts` 白名单内 operationId。
- 平台侧查询必须显式 tenantId；不得隐式跨租户。
- 对账差异为 OBSERVATION_ONLY，只读，不解析不修正。
- 身份页相关 API 显示 INTERNAL_SIMULATION/NOT_PERFORMED/NOT_LIVE，不得显示 Provider authoritative。

## 已登记关键端点
- `GET /internal/payments/:id|status|timeline`（PaymentQueryController）
- `GET /platform/reconciliation/differences`（platformReconciliationDifferences，需 tenantId + platform:ledger:read）
- `GET /platform/providers`、`GET /platform/subscription`、`GET /platform/fees/rules` 等若不存在，前端必须显示真实限制，不得假接线。
