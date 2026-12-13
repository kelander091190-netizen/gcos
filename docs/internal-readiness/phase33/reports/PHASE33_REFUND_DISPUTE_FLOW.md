# PHASE33 退款与争议流程报告

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
实读源码: `apps/api/src/refund/**`（state-machine + PG repo + mock adapter + 10 组测试）、`apps/api/src/ops/ops.dispute.service.ts`

## 1. 退款领域（复用现有完整实现）

Phase33 复用 Phase32 已建成的退款领域：独立状态机、Postgres repository、mock adapter、退款策略、未知状态隔离、账本冲销集成、限流、证据校验。不重建退款系统。

## 2. 退款双层模型

- Refund Case（业务案件）：申请人、原因、关联订单/支付、申请金额、审核状态、审核记录、业务结论。
- Refund Execution（Provider 执行）：Provider、退款标识、请求、结果、状态、失败原因、查询重试记录。
- 二者分离：案件批准 ≠ Provider 已退款；Provider 成功也需有效事件验证。

## 3. 退款工作流
1. 提交申请 → 2. 校验订单/支付/资格 → 3. 校验退款金额 → 4. 校验历史累计 → 5. 并发锁定额度 → 6. 创建案件 → 7. 权限与风险检查 → 8. Sandbox/Mock 执行 → 9. 接收结果事件 → 10. 更新状态 → 11. 同步订单投影 → 12. 审计与商户展示。

## 4. 金额与并发纪律
- 核心规则：`累计已确认退款 + 当前有效退款占用金额 <= 原支付可退款金额`。
- 计算在事务 + 并发控制（advisory lock / generation CAS）下执行，不靠前端判断，不靠普通查询后插入。
- 明确哪些状态占用额度、哪些失败释放、未知如何占用；防止并发超额与重复退款。
- 支持全额/部分/多次部分/失败/处理中/重复请求/Provider 超时/状态未知/迟到结果/人工复核。

## 5. 退款与履约状态分离
明确区分 Payment Status / Refund Status / Order Status / Fulfillment Status。退款成功 ≠ 所有履约资源自动撤销；数字商品访问权限、已交付文件、数字服务交付版本按既有业务规则处理，不绕过履约领域，不简单删订单/交付记录。

## 6. 争议管理
- 争议案件：来源、关联支付/订单、金额、币种、原因、证据引用、处理期限、状态、责任人、操作记录、处理结论。
- 复用三方 ops 争议端点：`/{buyer,merchant,platform}/ops/disputes` 及平台 close/resolve/under-review/link-tenant/request-evidence。
- 争议裁决受状态机约束（前端不模拟裁决结果）；证据用受控文件存储与授权，不放普通商品文件管线，不放身份原件。
- 本阶段不代表已接入真实 Provider 争议系统。

## 7. 真实资金边界
真实 Provider 退款、真实资金划转未授权。所有退款执行为 Sandbox/Mock，带 authoritative=false 与 NOT_LIVE 标注。退款批准不等于款项到账。实施与测试见 `C_FINOPS.md`、`PHASE33_TEST_REPORT.md`、`PHASE33_E2E_EVIDENCE.md`。
