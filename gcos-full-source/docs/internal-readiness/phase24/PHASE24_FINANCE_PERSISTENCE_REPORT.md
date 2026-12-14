# Phase 24 财务审批与账期锁定持久化报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 工作流 C4/C5

## 结果

`FINANCE_PERSISTENCE: PASS_WITH_GAPS`

## 新增真实路径

新增目录 `apps/api/src/financial-ledger/governance/`：

- `finance-governance.service.ts`：把 Phase21B+22 的纯领域函数 `evaluateApproval()`、`transitionPeriod()` 接入真实 Repository / HTTP 路径。
- `finance-governance.controller.ts`：暴露 5 条路由。
- `finance-governance.dto.ts`：class-validator 校验 `applicationId`、`period`、`action`、`reason`、`target`。
- `finance-governance.module.ts`：注册服务与控制器，显式提供 `MerchantRoleGuard`、`PlatformGuard`、`CommercialPlatformGuard`。
- `finance-governance.service.test.ts`：覆盖创建、自审批拒绝、不同审批人 APPROVE、状态读取、账期 LOCKED、锁定后审批拒绝。
- `apps/api/src/app.module.ts` 注册 `FinanceGovernanceModule`。

路由：

```text
POST /merchant/finance/approval-requests
POST /platform/finance/approvals/:applicationId/decide
GET  /platform/finance/approvals/:applicationId
POST /platform/finance/periods/:period/lock
GET  /platform/finance/periods/:period
```

## 持久化设计

- 复用 `public.ops_idempotency_request` 作为 append-only 事件存储；scope 为 `PLATFORM`。
- 事件带 SHA-256 payload hash，读取时校验，防止篡改后误判。
- 审批决策要求 reviewer 与 requester 不同；账期 OPEN 才可审批；账期状态按 `transitionPeriod()` 单调推进。
- **不写 Ledger、不移动资金、不改变支付/退款冻结语义。**

## 运行证据

```text
E2E_13_approval_create   201
E2E_13_approval_decide   200
E2E_13_approval_read     200
E2E_14_period_lock       200
E2E_14_period_read       200
```

重启后读取：

```text
approval      200  status=APPROVED
period_state  200  state=LOCKED  period=2027-03
```

修复过程：首次审批 E2E 遇到 `PERIOD_NOT_OPEN`，原因是历史 E2E 已锁定其他期间；改用新期间 `2027-03` 和唯一 `application_id`，未放宽领域规则。

## GAPS

- 并发审批/并发锁定未做压力或冲突注入测试。
- 解锁权限与解锁审计未形成独立 E2E。
- “锁定后写入限制”只在领域规则层验证，未接入所有商户写入口做负向运行态验证。
- 使用通用 `ops_idempotency_request` 而非专用财务治理表；这是本阶段不新增 Migration 的约束下选择，长期治理仍需独立设计。

## 证据

- `runtime/P24_E2E_RESULTS.json`
- `runtime/P24_RESTART_PERSISTENCE.json`
- `docs/internal-readiness/phase23/runtime/P23_E2E_33_audit_unauth.json`（平台权限继承证据）
