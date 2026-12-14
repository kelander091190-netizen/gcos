# Phase33 C 组报告 — 资金观察、费用、退款与对账

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
组: C（Financial Operations Lead）
日期: 2026-12-13
状态: **实现完成 / 定向测试全部通过 / 待总负责人集成接线**

## 1. 交付概览

| 目标 | 结果 |
|---|---|
| 版本化费用规则引擎 | 完成。PERCENT / FIXED / FIXED_PLUS_PERCENT，整数 minor + BigInt，HALF_UP，无任何硬编码费率 |
| 费用快照 PG adapter | 完成。repo port + InMemory + Postgres（仅 SELECT/INSERT，fail-closed）+ DI 测试 |
| 迁移 0052 | 仅建文件，未执行；FORCE RLS + 双 GUC + gcos_app 无 BYPASSRLS + NUMERIC(20,0) + 显式币种 + 幂等键 + 审计字段 |
| buyer 退款列表端点 | 完成。`GET /buyer/refunds`（BuyerSessionGuard，buyerRef 来自 guard） |
| 三方对账差异只读服务 | 完成。复用 `reconcileThreeWay` + 0024 reconciliation read adapter，列表/详情/按需三方比对 |
| 冻结边界 | 未触碰；三个冻结哈希实测与基线一致 |

纪律：所有金额整数 minor + 显式币种；标注 `INTERNAL_SIMULATION` / `OBSERVATION_ONLY` / `MOCK_ONLY`；费用是观察/计算，不代表 GCOS 已收款。

## 2. 改动文件清单

### 新建（费用领域，全部在归属目录内）
- `apps/api/src/fees/fee-policy.types.ts` — FeePolicy、FeeBasis、FeeSnapshot、结果联合类型、`INTERNAL_SIMULATION_OBSERVATION_ONLY` 标签。
- `apps/api/src/fees/fee-policy.ts` — `computeFee(policy, input)`、`computeBpsFeeMinor`、`toMinorBigInt`、`resolveActivePolicy`、`feeSnapshotKey`。2% 必须由调用方以 `feeBps=200` 注入，模块内无默认值；快照 `Object.freeze`（含 basis），历史不可变。
- `apps/api/src/fees/fee-snapshot.port.ts` — `FEE_SNAPSHOT_REPOSITORY_PORT`、repo port（save/getBySnapshotKey/list）。
- `apps/api/src/fees/in-memory-fee-snapshot.adapter.ts` — 幂等追加，按 snapshotKey 去重。
- `apps/api/src/fees/postgres-fee-snapshot.adapter.ts` — 0052 表 adapter；`ON CONFLICT DO NOTHING`，无 UPDATE/DELETE；tenant 由服务端传入，读取保留 NUMERIC 字符串。
- `apps/api/src/fees/fee-snapshot.service.ts` — computeAndRecord / getBySnapshotKey / list（失败模拟不落库）。
- `apps/api/src/fees/fee-policy.test.ts` — 14 个测试。
- `apps/api/src/fees/fee-snapshot.adapter.test.ts` — 6 个测试（含 Nest DI 真实解析）。
- `apps/api/src/fees/buyer-refund-list.contract.test.ts` — 3 个契约测试。

### 增量扩展（保留向后兼容导出）
- `apps/api/src/unified/fee-simulation.ts` — `simulateFee` 全部原有导出与结果结构不变；唯一变化是把 `Math.round((amount*bps)/10000)` 替换为共享整数实现 `computeBpsFeeMinor`；末尾仅新增 re-export（computeFee / resolveActivePolicy / FeePolicy 等），未删改任何旧名称。
- `apps/api/src/unified/reconciliation.ts` — 原 `reconcileThreeWay` 零改动；新增 `classifyCaseDifference`（同一 ReconciliationCode 词汇 + 精确 bigint 差额）。
- `apps/api/src/refund/refund-buyer.controller.ts` — 按任务 3 明确要求新增 `listRefunds`（`GET buyer/refunds`）。复用既有 `RefundService.listForBuyer`，**未修改 refund.service.ts / refund.ports.ts**；响应为 `factMode: MOCK_ONLY, monetaryEffect: NONE, refunds: RefundView[]`。注意：该文件不在最初"唯一可写"清单，但任务 3 明确指定，特此披露供总负责人确认。

### 新建（观察目录，归属内）
- `apps/api/src/financial-ledger/observation/reconciliation-difference.types.ts`
- `apps/api/src/financial-ledger/observation/reconciliation-difference.service.ts` — `listDifferences` / `getDifference` / `reconcileThreeWayObservation`；无任何写/复核/修正方法。
- `apps/api/src/financial-ledger/observation/reconciliation-difference.test.ts` — 5 个测试。

### 迁移（仅建文件，未执行）
- `infrastructure/db/0052_phase33_fee_rules.sql`
- `infrastructure/db/0052_phase33_fee_rules.down.sql`（本组已建；总负责人已将 down 文件转派 F 组补/复核，本组不再处理，文件保留供 F 组参考）

### 报告
- `docs/internal-readiness/phase33/reports/C_FINOPS.md`（本文件）

## 3. 真实测试记录（全部实际执行，未改断言制造 PASS）

命令均在权威工作区执行：

1. `cd E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127 && pnpm --filter @gcos/api exec vitest run src/fees`
   → 3 files passed, **23 tests passed**（fee-policy 14 / fee-snapshot.adapter 6 / buyer-refund-list.contract 3），exit 0。
2. `pnpm --filter @gcos/api exec vitest run src/financial-ledger/observation/reconciliation-difference.test.ts`
   → 1 file passed, **5 tests passed**，exit 0。
3. 兼容性回归：`pnpm --filter @gcos/api exec vitest run src/unified/unified-domain.test.ts src/refund/tests/refund-controller.test.ts src/financial-ledger/observation`
   → 7 files passed, **41 tests passed**（含 15 个 unified 域测试、4 个退款 controller 测试、22 个 observation 测试），exit 0。
4. 定向类型检查（临时 tsconfig，仅覆盖改动文件 + 全局 Request 声明；检查后已删除临时文件）：
   `apps/api/node_modules/.bin/tsc --noEmit -p src/fees/tsconfig.targeted.json` → **0 error**，exit 0。
5. 总负责人集成预检要求的全量类型检查（实际执行）：
   `cd E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127 && pnpm --filter @gcos/api exec tsc --noEmit -p tsconfig.json`
   → C 组归属文件 **0 error**（预检报出的 `fee-policy.ts(125,28) TS2352` 已修复：`scopeMatches` 第二参数放宽为 `Pick<FeeComputationInput,'region'|'businessType'|'planId'>`，`input as FeeComputationInput` 强转已移除，`fee-policy.ts:81-84` / `:128`）。
   首轮全量退出码非 0，唯一错误为 `src/providers/providers.module.ts(15,8): error TS6133: 'ProviderWebhookAuditStore' is declared but its value is never read.`（B 组归属，已通知 p33-provider，本组未越界修改）。p33-provider 修复后用同一命令复核：`pnpm --filter @gcos/api exec tsc --noEmit -p tsconfig.json` → **exit 0、0 输出、全量 0 error**。`pnpm build` 未运行。

说明：中间曾出现 15 个失败（capMinor 缺省被误判为非法、Postgres INSERT 丢失 order_id 占位、resolveActivePolicy 平局未 fail-closed）；均修复实现后重跑至全绿，未修改任何断言以制造通过。

## 4. 接口需求（交总负责人集成，本组未擅自接线）

1. **新增 controller 路由**：`GET /platform/reconciliation/differences`（列表，query: `caseId?`、`limit`；支持详情 `?caseId=<id>`），由 `ReconciliationDifferenceService` 提供数据，挂 `PlatformGuard` + `RequirePlatform('platform:ledger:read')`，返回 `ok()` 信封。服务已实现并通过测试，但**未新增 controller/修改 app.module.ts**，请总负责人按 `docs/.../00_API_CONTRACT_AND_DEPENDENCY.md` 第 69 行契约接线。
2. **费用模块 DI 接线**：在 `app.module.ts` 注册 `{ provide: FEE_SNAPSHOT_REPOSITORY_PORT, useClass: InMemoryFeeSnapshotAdapter }`（默认 memory 模式），或按 `DATABASE_POOL` 工厂切到 `PostgresFeeSnapshotAdapter`（仅在线 cutover 新授权后）；并注册 `FeeSnapshotService`。未改 `app.module.ts` / `database.module.ts`。
3. `buyer/refunds` 端点已由本组直接写入 controller（见 §2 披露）；请确认路由注册顺序与 OpenAPI 生成即可，无需改 service。

## 5. BLOCKED / 遗留

- 0052 迁移：**未在权威库执行**（生产/权威账本仍 BLOCKED_EXTERNAL）；但 p33-qa 已在隔离 PG16 完成 Up→Down→Re-Up→final Down 全链验证通过（含 55 迁移全量 Up 0 失败），确认 `.down.sql` 存在且严格 reverse，`REVOKE FROM gcos_test_app` 因集群级引导该角色（NOLOGIN/NOBYPASSRLS）不会失败。本组未改动 0052 本体与 down 文件。
- `BLOCKED_AUTH`：权威迁移账本 V2 Phase B 未授权，未登记/伪造 APPLIED；gcos_app 的 BYPASSRLS 属性仅由迁移内 DO 块 fail-closed 校验，实际角色状态需 F 组隔离库确认。
- 在线 cutover（Postgres adapter 替换 InMemory、平台路由公开）需新授权，本阶段保持 memory / 不暴露。
- 费率业务值未定：`feeBps` 由审批策略注入，本组不提供任何默认生产费率；2% 仅测试参数。
- 全量 typecheck 已按总负责人要求执行并复核：C 组文件 0 error；B 组 `providers.module.ts(15,8) TS6133` 由 p33-provider 修复后，全量 `tsc --noEmit -p tsconfig.json` exit 0、全量 0 error。`pnpm build` / lint / E2E 留待集成后统一跑。

## 6. 回滚方案

- 代码：删除 `apps/api/src/fees/**` 全部新增文件；删除 observation 目录三个 `reconciliation-difference.*` 文件；将 `unified/fee-simulation.ts` 恢复为 `computeBpsFeeMinor` 调用前的 `Math.round` 单行（其余 re-export 删除）；从 `unified/reconciliation.ts` 删除 `classifyCaseDifference` 段；从 `refund-buyer.controller.ts` 删除 `listRefunds` 方法。所有改动为纯增量，无历史文件改写。
- 数据库：执行 `infrastructure/db/0052_phase33_fee_rules.down.sql`（仅隔离库，DROP POLICY → REVOKE → DROP TABLE）。未执行则无需回滚。
- 集成接线：总负责人移除 app.module 中的费用 provider 与 reconciliation differences controller 即可，不影响既有 payment/refund/subscription 路径。
- 数据影响：无。费用快照为 append-only 观察数据，回滚不产生资金或权限变更。
