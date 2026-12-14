# Phase 6 Workstream C — D-7 restricted 商品政策实施与验收

**任务编号：** `GCOS-PHASE6-COMMERCIAL-DECISION-IMPLEMENTATION-001`
**Work ID：** `W-P5-007` (D-7)
**状态：** `RESTRICTED_POLICY: PASS`
**日期：** 2026-12-06

## 1. 结论摘要

D-7 推荐政策已在 `CategoryPolicyService` 统一实现：allowed 正常交易；restricted 禁新发布、存量有条件展示/交易；prohibited / review_required / 未知类别 / 策略读取异常 fail-closed。引入显式复审日期与 kill switch 配置；已支付订单在 kill switch 或策略升级下仍保留履约能力。四类状态在隔离 PG16 真实类别表上的决策矩阵全部 PASS。

## 2. 修改文件

| 文件 | 变更 |
|---|---|
| `apps/api/src/product/category-policy.service.ts` | 重写为 D-7 策略服务。新增 `CategoryOperation = publish\|public\|quote\|checkout\|fulfill`；`CategoryAdmission` 含 `decisionId='D-7'` / `restrictedAllowed` / `reviewBy` / `killSwitch`；`RESTRICTED_REVIEW_BY`（YYYY-MM-DD）与 `RESTRICTED_KILL_SWITCH`（0/1）显式配置，非法值 fail-closed；策略读取异常 → `ServiceUnavailableException` fail-closed；fulfill + 服务端 paidAt + policyVersionAtOrder 时保留历史履约。 |
| `apps/api/src/quote/quote.service.ts` | Quote 闸门由 `checkout` 改为 `quote` 操作语义。 |
| `apps/api/src/product/category-gate-wiring.test.ts` | 更新 quote 操作断言。 |
| `apps/api/src/product/restricted-policy-phase6.test.ts` | 新增 4 tests：配置读取、kill switch + 已支付订单履约、复审过期阻断 quote/public、无期限无 kill switch 的存量 restricted 放行。 |

未修改退款、争议、订单、权益、支付冻结语义。

## 3. 决策边界

| 状态 | publish | public | quote | checkout | fulfill（已支付） |
|---|---|---|---|---|---|
| allowed | 允许 | 允许 | 允许 | 允许 | 允许 |
| restricted（默认） | 拒绝 | 允许 | 允许 | 允许 | 允许 |
| restricted（kill switch / 复审过期） | 拒绝 | 拒绝 | 拒绝 | 拒绝 | 允许（历史订单保护） |
| review_required | 拒绝 | 拒绝 | 拒绝 | 拒绝 | 允许（历史订单保护） |
| prohibited | 拒绝 | 拒绝 | 拒绝 | 拒绝 | 允许（历史订单保护） |
| 缺失 / 未知 / 读取异常 | 拒绝 | 拒绝 | 拒绝 | 拒绝 | 拒绝 |

复审期限来自 `RESTRICTED_REVIEW_BY` 配置，不由系统发明法定期限；kill switch 来自 `RESTRICTED_KILL_SWITCH=1`。

## 4. 隔离 PG16 运行态证据

脚本：`docs/commercial-readiness/phase6/runtime/P6_C_RESTRICTED_POLICY_PG16.py`
证据：`docs/commercial-readiness/phase6/runtime/P6_C_RESTRICTED_POLICY_PG16_evidence.json`
目标库：`gcos_phase6_c_restricted_pg16_rt_001`（隔离，非生产）

9 步 PASS，关键结果：

- 模板库中四类真实类别状态存在：`phase3-allowed=allowed`、`phase3-restricted=restricted`、`phase3-review=review_required`、`phase3-prohibited=prohibited`；
- 正常策略矩阵：allowed publish/checkout 放行；restricted publish 拒绝、public/quote/checkout 放行；review_required 与 prohibited 全部拒绝；
- 缺失类别 fail-closed；
- kill switch：restricted quote/public/checkout 拒绝，但已支付订单 fulfill 仍放行；
- 复审过期：restricted quote/public 拒绝；
- 已支付历史订单：在任何策略状态下 fulfill 均保留；
- `product_category_policy` 无 `tenant_id` 列（全局参考数据，不伪造租户上下文）。

## 5. 纵深防御说明

- 发布路径：`product.service.ts` publish 前调用 `categoryPolicy.check(category, 'publish', ...)`；
- Quote 路径：`quote.service.ts` 调用 `check(category, 'quote', ...)`；
- 公开目录与 Checkout 的类别 JOIN 防绕过沿用 Phase 4 P0-C 的 `PUBLIC_CATEGORY_JOIN` 与 fail-closed 结论，本阶段未重复执行 HTTP/浏览器绕过测试（任务允许复用已通过证据，未修改这些路径）。
- 多租户隔离：类别策略是全局参考表，不含租户列；商品层面的租户隔离由 Phase 3/4 既有 RLS 与 withTenant 证据覆盖。

## 6. 测试与验收

- `restricted-policy-phase6.test.ts`：4/4 PASS
- `category-gate-wiring.test.ts`：5/5 PASS（含 quote 语义更新）
- `category-policy.service.test.ts`：9/9 PASS（Phase 4 既有）
- PG16 决策矩阵：9 步 PASS
- typecheck / lint / build：PASS

## 7. 边界与未决

- 本阶段的决策审计信息体现在 `CategoryAdmission`（含 decisionId、policyVersion、reviewBy、killSwitch）与返回给调用方的策略版本；没有新增独立的策略变更审计表（登记为后续工作）。
- 未连接生产数据库、未连接真实 Provider、未做真实资金或履约操作。
