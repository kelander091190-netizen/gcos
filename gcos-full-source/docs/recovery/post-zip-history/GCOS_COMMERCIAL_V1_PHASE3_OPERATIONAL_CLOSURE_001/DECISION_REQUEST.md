# Phase 3 Decision Request — Operational Closure Blockers

任务：`GCOS-COMMERCIAL-V1-PHASE3-OPERATIONAL-CLOSURE-001`

状态：`PENDING FOUNDER DECISION`。本任务书只识别和提交决策请求，不实施下列事项。

## DR-P3-01 — 新租户 KYB 行播种与商户自助提交

- 现状：Migration 0026 只为迁移时已存在租户 seed `merchant_review`；新注册租户无行，平台 decide 报 `COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN`，商户端无 submit/resubmit。
- 需要授权：
  1. 新增 Migration 0027，在受控 DEFINER 路径为新租户确保 `NOT_SUBMITTED` 行；或等效 application-level ensure 函数。
  2. 新增商户端 `POST /merchant/review/submit` / `resubmit`，白名单 `NOT_SUBMITTED|NEEDS_INFO → PENDING`。
  3. `reviewStatus` 返回 `reason_code`，商户端展示补充资料提示。
- 不实施原因：涉及新 Migration 与 KYB 合规流程，超出本任务授权。

## DR-P3-02 — 标准订单退款权威凭证链

- 现状：标准 mock 下单链路不生成 quote/trust anchor/settlement journal；退款申请恒 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`。
- 需要授权二选一：
  - A：在订单支付成功链路接入真实报价与结算 journal（需确认不触碰 PAY-SM/PAY-EI/Financial Ledger 冻结语义）；
  - B：创始人批准新的 fail-closed 退款策略并明确账务状态与审计口径。
- 不实施原因：触及支付、结算、财务与退款冻结语义，属于重大合规决策。

## DR-P3-03 — UNKNOWN 退款恢复的权威证据核验

- 现状：服务端只校验 64 位小写 hex 格式；任意符合格式的字符串即可把 UNKNOWN 恢复为 SUCCEEDED，并触发过账与权益撤销。
- 需要授权：定义 `evidenceSha256` 与既有权威凭证/结算 Journal 的绑定规则、失败时状态（拒绝或 `NEEDS_REVIEW`）、审计字段。
- 不实施原因：改变退款业务语义与财务副作用门槛。

## DR-P3-04 — 统一平台审计视图

- 现状：平台审计页只读 `platform_audit_log`；KYB 决策写 `financial_audit_log`，退款操作写 `refund_audit`，运营侧不可追踪。
- 需要授权：新增只读 DEFINER 统一审计函数/API，映射三类来源；修正 0026 KYB 审计 payload 中缺失的 `reasonCode`。
- 不实施原因：需要新 Migration 或改变 0026 已冻结 SQL，且涉及合规审计口径。

## DR-P3-05 — KYB 按租户精确查询

- 现状：`gcos_platform_merchant_review_list` 无 tenant 过滤且当前 cap 100；商户详情页在 >100 商户时可能误报未提交。
- 需要授权：新增 `gcos_platform_merchant_review_get(token_hash, tenant_id)` 或等价精确查询函数。
- 不实施原因：需要新 Migration / DEFINER 函数。

## DR-P3-06 — 商户订单处置入口

- 现状：商户订单详情页明确无商户侧订单操作入口；订单取消/从订单发起退款等快捷动作不存在。
- 需要授权：定义允许的商户订单动作、状态机约束、幂等与审计证据。
- 不实施原因：涉及订单状态机与资金相关业务边界。

以上决策未签署前，Phase 3 保持对应功能为未解决 P0/P1，不得推断为 PASS。
