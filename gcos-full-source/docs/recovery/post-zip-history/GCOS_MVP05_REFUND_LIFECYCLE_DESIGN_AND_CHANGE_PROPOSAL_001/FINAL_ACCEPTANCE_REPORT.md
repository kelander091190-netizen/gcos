# Final Acceptance Report — GCOS-MVP05-REFUND-LIFECYCLE-DESIGN-AND-CHANGE-PROPOSAL-001

生成时间：2026-12-03
任务性质：只读基线核对 + 退款生命周期设计与变更提案。**未执行任何 SQL/Migration，未改数据库/角色/权限/RLS，未改冻结 0001–0024、PAY-SM/PAY-EI 语义，未接真实 Provider，未做真实资金操作，未碰生产环境。**

## 最终判定

```
REFUND LIFECYCLE DESIGN: PASS
```

该判定仅表示：设计交付完整、状态机/规则/撤销/迁移提案/PG16 矩阵/台账核对/决策请求齐备，且经 SHA 校验。**不表示退款业务已实现，不表示商业发布就绪**（`COMMERCIAL RELEASE STATUS: NOT READY` 保持不变）。

## 1. 完成标准逐项核对

| 完成标准 | 结果 | 证据文件 |
|----------|------|----------|
| 退款业务状态机完整 | PASS（9 状态 + 合法转换矩阵 + 权限主体 + 幂等 + 恢复 + 审计） | `REFUND_STATE_MACHINE_FINAL_DESIGN.md` |
| 金额、幂等、并发、UNKNOWN、审计规则明确 | PASS（32 条业务规则 R-REF-01…32） | `REFUND_BUSINESS_RULES.md` |
| 数字商品权限撤销及恢复路径明确 | PASS（含 presigned URL/本地文件能力边界明示） | `REFUND_ENTITLEMENT_REVOCATION_DESIGN.md` |
| Migration 0025 变更提案完整 | PASS（表/字段/PK/FK/唯一键/幂等/累计/并发/RLS/索引/append-only/Up-Down/兼容/PG16） | `MIGRATION_0025_CHANGE_PROPOSAL.md` |
| 0023/0024 权威台账注册状态真实核对 | PASS（明确"权威未注册、隔离库 extension 注册、生产无证据"） | `MIGRATION_0023_0024_REGISTRATION_STATUS.md` |
| PG16 测试矩阵完整 | PASS（M/S/I/A/C/L/E/U/AU 六类 40+ 用例，DESIGNED/NOT EXECUTED） | `REFUND_PG16_TEST_MATRIX.md` |
| 不触碰未授权数据库和生产操作 | PASS（全程只读源码/文档核对，无 DB 连接） | 本文件 §3 |
| SHA 校验通过 | PASS（见 §4） | `SHA256_MANIFEST.txt` |
| 最终报告给出 PASS/FAIL | PASS | 本文件 |

## 2. 关键设计结论

1. **三层状态分离**：PAY-SM（冻结，不改）/ Financial Ledger posting kind（复用）/ 退款业务 9 状态（新增）。`APPROVED ≠ 资金已退回`，`SUCCEEDED` 才触发账务与撤销；Mock 退款强制 `is_mock_refund=true` 标识。
2. **复用而非重建**：直接调用 `postRefundSucceeded`（含累计上限 `REVERSAL_LIMIT_EXCEEDED`、generation fencing、observation-only）；沿用 `delivery_entitlement.status='active|revoked'`（0006）、Delivery Bridge（0021）、presigned URL（900s）、Quote revoke 幂等骨架、tenant RLS。
3. **权限撤销边界诚实披露**：数据库 revoke 阻断新下载，**不能收回已下载本地文件**；已签发 presigned URL 无服务端即时失效，仅 900s TTL 收敛；order_access token 不可撤销（无 RLS/过期/撤销字段）。bridge 无 revoked 态，不改 bridge。
4. **UNKNOWN fail-closed**：不自动重试/不自动冲回/不自动撤销；额度保持预留；仅平台带 evidence 人工恢复。
5. **0023/0024 状态精确结论**：权威冻结 V2 控制 SQL（0001–0022，48 行 seed）与 baseline extension 全文无 0023/0024；隔离 PG16 库经非权威 extension 追加注册（registry 52）并执行 Up；生产无证据。不得简化为"已注册"或"未注册"。

## 3. 授权边界核对（未触碰）

- 未执行 SQL/Migration；未创建或执行 Migration 0025（仅提案文档）。
- 未修改数据库角色、权限、RLS；未改 0001–0024 与冻结控制 SQL/extension。
- 未修改 PAY-SM / PAY-EI 冻结语义；未接入真实 Provider；未发起真实退款/资金操作。
- 未改生产环境；未改动服务费/佣金/收入确认/商户结算政策；未关闭 DR-M1A2-002。
- 未重审已通过的 Buyer Checkout / PAY-EI / Financial Ledger / MVP-05 Commerce E2E——仅引用其结论作为基线。

## 4. 交付与 SHA

11 份交付全部落盘本目录：
`REFUND_LIFECYCLE_BASELINE.md`、`REFUND_STATE_MACHINE_FINAL_DESIGN.md`、`REFUND_BUSINESS_RULES.md`、`REFUND_API_CONTRACT.md`、`REFUND_ENTITLEMENT_REVOCATION_DESIGN.md`、`MIGRATION_0025_CHANGE_PROPOSAL.md`、`MIGRATION_0023_0024_REGISTRATION_STATUS.md`、`REFUND_PG16_TEST_MATRIX.md`、`DECISION_REQUESTS.md`、`SHA256_MANIFEST.txt`、`FINAL_ACCEPTANCE_REPORT.md`。

`SHA256_MANIFEST.txt` 覆盖全部 9 份内容文档 + 本最终报告 + 清单自校验说明，校验结果见文件末尾。

## 5. 待创始人裁定（13 项 OPEN Decision Request）

`DECISION_REQUESTS.md` 列出 DR-REF-001…013，涵盖：审批权限主体、部分退款权限语义、PAY-SM 是否解禁、真实 Provider 通道、DR-M1A2-002 费用政策影响、UNKNOWN SLA/证据、已下载文件处理政策、权威台账是否升版、撤销后反向冲回、冻结 P0 契约 PAY-008 是否启用，以及三项账务信任根前置裁定：DR-REF-011（累计退款额来源无证据）、DR-REF-012（v1 policy 闸门未覆盖退款）、DR-REF-013（幂等键不含 digest / observation 金额语义）。
**优先级建议：001/003/004/010 → 011/012/013（技术前置，未决不得实施）→ 002/005 → 006/007/008/009。**

额外基线发现已纳入：冻结 P0 契约 `docs/07_OPENAPI_P0.yaml:326-341` 已定义 PAY-008 退款申请端点与 `RefundRequest` schema（reason+amount），`REFUND_NOT_ALLOWED` 属冻结错误码词表；`postRefundSucceeded()` / `RefundReversalService` 无生产调用方，仅单测与 E2E harness 直接驱动；`cumulativeRefundMinor` 等账务输入完全由调用方传入、无可信来源核验；v1 posting policy 仅覆盖支付路径。这些均已反映在基线、业务规则与 DR-REF-010…013。

## 6. 结论与下一步

`REFUND LIFECYCLE DESIGN: PASS`。
本任务交付设计与变更提案，等待创始人就 DR-REF-001…013 裁定并给出下一阶段实施授权。裁定前不得实施退款 HTTP API、Migration 0025、entitlement revoke 联动或任何真实资金动作。

**本任务通过不代表退款业务已经实现，也不代表商业发布就绪。**
