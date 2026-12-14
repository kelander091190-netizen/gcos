# Phase 14 报表数据完整性报告

任务：GCOS Phase 14 P1-C（报表 400/200 行限制治理 + 0040 全量聚合）
基线：`docs/internal-readiness/phase13/PLATFORM_REPORTING_COMPLETION_REPORT.md`
适用：内部平台（Mock / 隔离 PG16）；无真实 Provider 资金、无真实支付、无生产部署。

## 1. 问题与治理

问题（IN-03）：0007 平台 dashboard DEFINER 行列表存在 `PLATFORM_ORDER_LIMIT=400` / `PLATFORM_MERCHANT_LIMIT=200` 上限。旧实现用该截断列表计算订单状态分布、币种金额与日趋势，超过上限时统计不完整且不会告警。

治理（本阶段实施）：
- 新增 `infrastructure/db/0040_phase14_ops_mutation_idempotency.sql`，定义 `public.gcos_platform_report_aggregates(p_token_hash, p_from, p_to, p_currency)` SECURITY DEFINER 函数，在权限门禁 `gcos_platform_require(token, 'platform:dashboard:read')` 通过后，对时间窗内**全部** `customer_order` 行聚合：
  - `status_distribution`：按状态全量 count。
  - `amount_by_currency`：按币种 count + `sum(amount_minor)`（返回文本，BigInt 安全）。
  - `daily_series`：按 `utc_day + currency` 分组 count + `sum(amount_minor)`，不再按状态拆分，避免同日同币种重复点。
  - 元数据：`bounded_read=false`、`source=DEFINER(0040)`、`fact_mode=MOCK_ONLY`。
- 权限：`REVOKE ALL ... FROM PUBLIC` + `GRANT EXECUTE TO gcos_app`。
- API 层新增 `PLATFORM_AGGREGATE_SQL`（`reporting-sql.ts`）；`platformOverview()` 并行查询 0007 dashboard（明细预览）、0040 聚合（权威统计）、Ops 只读快照。
- 状态分布、币种金额、日趋势改由 0040 聚合提供；0007 列表仅作 bounded 明细预览。
- `boundedRead` 显式新增 `aggregateComplete: true`、`aggregateSource`、`note`，向调用方声明“聚合完整、明细受限”。
- 清理因改造产生的死代码：`aggregateOrderAmounts`、`platformTrends`、`utcDay`、`isInPeriod` 及未使用 `orders` 局部变量；`noUnusedLocals` 严格模式下 typecheck 通过。

## 2. 完整性口径

- 时间窗：半开 `[from, to)`；0040 用 `created_at >= p_from AND created_at < p_to`，边界不重复计入。
- 币种：按 `pricing_currency` 分列，金额 minor unit 文本，不跨币种相加。
- 时区：`to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD')`，趋势按 UTC 日。
- factMode：`MOCK_ONLY`；refunds / providerStatus / tasks 无可用 DEFINER 路径时保持 `NOT_AVAILABLE` + 原因，不填 0。
- 去重：`dedupe.rule` 不变；幂等冲突不静默归零。

## 3. 验证证据

| 检查 | 结果 | 证据 |
|---|---|---|
| Typecheck（含 `noUnusedLocals`） | PASS | 全量 `pnpm typecheck` exit 0 |
| Migration 账本（52 文件） | PASS | `verify-migration-ledger.mjs` 52/52 |
| 0040/0041 Up→Down→Up | PASS | `runtime/P14_MIGRATION_40_41_LIFECYCLE.evidence.json`：`before=after_down=false\|0\|0\|false\|falsefalse`，`after_up1=after_up2=true\|1\|1\|true\|truetrue` |
| 0040 函数权限 | PASS | `gcos_app` EXECUTE=true，`PUBLIC` EXECUTE=false |
| 聚合金额字段 | PASS | 0040 SQL `daily_series`/`amount_by_currency` 均含 `sum(amount_minor)` |
| 隔离库订单量 | 210 | `customer_order` 全量 210 行（低于 400 上限，本环境未触发截断场景；完整性由 DEFINER 全量聚合从结构上保证） |

## 4. 保留缺口与边界

- 隔离库 V2 控制表仅登记至 0026（Phase 11–13 的 0027–0039 及本阶段 0040/0041 未登记），为 Phase 13 已知的保留缺口，本阶段不擅自回填；0040/0041 的迁移生命周期通过隔离库直接 DDL 验证。
- 平台趋势金额来自 DEFINER 全量聚合，但 Provider 真实资金事实仍 `PENDING_PROVIDER_CONFIRMATION`；`amount_by_currency` 是内部订单金额观察，不等于可结算或可提现金额。
- 本环境订单量未超过 400，未做“超限截断前后对比”运行态演示；治理从结构上以全量聚合替代截断行列表，不依赖数据量触发。

## 5. 判定
`PHASE14_REPORTING_DATA_INTEGRITY: PASS`（内部报表完整性口径与 0040 全量聚合已实施并验证）。
`COMMERCIAL_RELEASE: NOT_READY`。
