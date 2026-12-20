# 09 商业与历史安全回归

## 最终全仓测试

原始日志：`evidence/09c_root_full_test_final.log`

最终命令：`pnpm test`，`EXIT_CODE=0`。

| 包 | PASS | FAIL | SKIP |
|---|---:|---:|---:|
| packages/shared | 81 | 0 | 0 |
| packages/contracts | 76 | 0 | 0 |
| apps/web | 344 | 0 | 0 |
| apps/worker | 22 | 0 | 0 |
| apps/api | 2323 | 0 | 273 |
| **合计** | **2846** | **0** | **273** |

SKIP 未计入 PASS。API 中的 skip 为环境依赖或条件性用例，未用于替代本轮任何必需 Gate。

## 修复过程中发现并处理的夹具问题

首次全仓测试出现 14 个失败，原因均为既有测试夹具未跟上 R1.3.3/0076 的 membership 校验，或测试自身 HMAC 变异不稳定：

1. `phase38-r1-3-1-merchant-quota.integration.test.ts`：tenant 未配 membership，导致 `quota_reservation` RLS `WITH CHECK` 拒绝。已补 membership seed 与清理，13 项恢复通过。
2. `phase38-r1-3-3-global-rls-attack.integration.test.ts` SEC-013：同一 token 被调用两次，第二次随机 nonce 影响末位判断，可能生成“未变异”的 token。已改为只生成一次并显式断言 `bad !== valid`。

复跑证据：`evidence/09b_full_test_fixes_recheck.log`，40/40 通过。最终全仓复跑 2846 PASS、0 FAIL。

## 覆盖的商业能力

- 订单、支付、退款、争议、财务隔离。
- 配额预留、确认、释放、过期。
- 媒体发布计量、文件处理配额。
- Buyer checkout、Buyer Assertion、Tenant Assertion。
- 平台治理与 MFA step-up。

## 结论

商业与历史安全回归通过，且没有通过放宽 RLS/RBAC/MFA 策略换取通过。
