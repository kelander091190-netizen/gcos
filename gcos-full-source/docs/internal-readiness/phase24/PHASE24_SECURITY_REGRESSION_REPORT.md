# Phase 24 安全回归报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第十节

## 结果

`SECURITY_REGRESSION: PASS_WITH_GAPS`

## 工程安全门禁（最终重跑）

`PHASE24_FINAL_GATES.log`：

```text
apps/api test:      138 passed | 14 skipped files; 1009 passed | 171 skipped tests
apps/web test:      47 files, 269 passed
packages/contracts: 76 passed
packages/shared:    53 passed
apps/worker:        22 passed
TEST_EXIT=0
TYPECHECK_EXIT=0
LINT_EXIT=0
FORMAT_EXIT=0
BASELINE_EXIT=0   (21/21)
LEDGER_EXIT=0     (54/54)
BUILD_EXIT=0
```

首次门禁运行曾出现 3 个 lint 未使用变量错误、脚本工作目录错误导致的 baseline/ledger MISSING，以及 Next.js 旧 `.next` 触发的 safe-delete 批量确认；已分别修复、在正确工作目录重跑、重命名旧 `.next` 后重新构建。详见 `PHASE24_GATE_REMEDIATION.log` 与 `PHASE24_FINAL_GATES.log`。

## 权限与隔离证据

- 未授权团队路由 401；未授权平台审计 401（Phase23/24 继承）。
- 虚构商户读取其他租户/不存在商品 404；错误订单访问 token 403。
- B-02 非法订单号 422；session 无邮箱 fail-closed。
- B-03 不信任客户端 `buyerId`、`tenantId`、内部订单 ID；全部读取在 `withTenant()` 中完成。
- 财务审批要求 reviewer ≠ requester，且账期 OPEN；自审批被领域测试拒绝。
- 团队邀请 resend/cancel 仍 OWNER-only；SUPPORT / VIEWER 权限未扩大。
- `gcos_app` 无 superuser、无 bypass RLS。

## 冻结与敏感扫描

`PHASE24_FROZEN_AND_SCAN.log`：

- 三项冻结文件哈希未变。
- PRD 矩阵哈希未变。
- 0043 Migration 文件哈希未变且未执行。
- 最终扫描 840 个源码/报告文件：`HIT_COUNT 0`、`RESULT PASS`。
- 规则：私钥、AWS key、真实 Provider 生产 URL 检查全部文件；虚构邮箱/测试 token 只在生产文件检查，允许 `example.*` 与 `gcos.local` 占位。

## 边界

- 隔离 API 使用 `NODE_ENV=development`、`MOCK_PAYMENT_ENABLED=true`、`MFA_ENFORCEMENT_MODE=shadow`，不代表生产配置。
- `AUTH_TOKEN_SIMULATION_DELIVERY=true` 仅为隔离模拟，不是真实邮件送达。
- 未接真实 Provider、真实资金、真实身份资料、生产 Webhook、生产邮件或云部署。

## GAPS

- B-02 退款因冻结权威证据规则返回 422，未放宽。
- Buyer Master ID 身份绑定 401，全链未验证。
- 生产 MFA enforce、真实邮件、Provider Sandbox/合同、ready 真探针未验证。
- Ops/Dispute/Risk 完整状态机与安全审计未全量运行。
