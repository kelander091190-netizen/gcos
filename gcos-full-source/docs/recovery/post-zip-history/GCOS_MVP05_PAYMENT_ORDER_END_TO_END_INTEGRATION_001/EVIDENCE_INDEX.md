# 证据索引 — GCOS-MVP05-PAYMENT-ORDER-END-TO-END-INTEGRATION-001

本索引列出本轮实际产生或复核的证据。所有路径均相对于本目录，除“源码文件”一节使用工作区相对路径。

## 1. 数据库只读探查

| 文件 | 内容 | 结论 |
|---|---|---|
| `SCHEMA_PROBE.js` | 只读连接隔离 PG16 并查询指定表列结构 | 脚本保留原始探查逻辑 |
| `SCHEMA_PROBE.log` | 数据库身份与 11 张表列结构输出 | 3 张端到端必需表不存在 |
| `LEDGER_STATE_PROBE.js` | 只读查询 V2 registry/current/applied/attempts 与表存在性 | 脚本保留 |
| `LEDGER_STATE_PROBE.log` | registry 50、current 17、applied 52、attempts 38、0 blocking | 0016–0022 NOT CURRENT |

数据库身份在两份日志中均为：

```text
db=gcos_mvp05_rt_down_test
usr=gcos_test_admin
version=16.6 (Debian 16.6-1.pgdg120+1)
```

## 2. 离线验证

| 文件 | 内容 | 结论 |
|---|---|---|
| `TYPECHECK.log` | 全仓 `pnpm typecheck` | exit 0 |
| `BUILD.log` | 全仓 `pnpm build` | exit 0 |
| `API_TEST_FINAL.log` | API 全量 `vitest run` | 40 files passed / 12 skipped；398 tests passed / 159 skipped |

关键测试文件：

| 测试 | 结果 |
|---|---|
| `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts` | 15 PASS |
| `apps/api/src/payment-intake/payment-intake.service.test.ts` | 10 PASS |
| `apps/api/src/payment-intake/alert-outbox-worker.test.ts` | 5 PASS |
| `apps/api/src/payment-intake/payment-event-intake-migrations.static.test.ts` | 7 PASS |
| `apps/api/src/order/checkout-attempt.test.ts` | 12 PASS |
| `apps/api/src/payment-intake/integration/order-settlement.adapter.test.ts` | 5 PASS |
| `apps/api/src/payment-intake/integration/order-expected-evidence.provider.test.ts` | 3 PASS |
| `apps/api/src/payment-intake/payment-internal.controller.test.ts` | 3 PASS |
| `apps/api/src/buyer/buyer-checkout.runtime.integration.test.ts` | 4 SKIPPED |

## 3. 冻结边界

| 文件 | 内容 | 结论 |
|---|---|---|
| `FROZEN_SHA_COMPARE.js` | 计算 9 个冻结文件并比对既有权威 SHA；比对 DB registry 50 行与本地文件 | 只读脚本 |
| `FROZEN_SHA_COMPARE.log` | 冻结文件 9/9 MATCH；迁移注册 50/50 MATCH | 未发生未批准变化 |

## 4. 决策与报告

| 文件 | 内容 |
|---|---|
| `DECISION_REQUEST_RUNTIME_SCHEMA_BASELINE_001.md` | 运行态缺表阻断的最小决策请求，含 A/B/C 选项 |
| `FINAL_ACCEPTANCE_REPORT.md` | 最终验收报告与七项状态 |
| `EVIDENCE_INDEX.md` | 本索引 |
| `BACKUP_RESULT.md` | P0 非破坏性备份结果（备份后生成） |
| `SHA256_MANIFEST.txt` | 本目录交付文件 SHA-256 清单（最后生成） |

## 5. 源码文件

### 修改

- `apps/api/src/order/checkout-attempt.ts`
- `apps/api/src/buyer/buyer-checkout.service.ts`
- `apps/api/src/order/checkout-attempt.test.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/payment-intake/index.ts`

### 新增

- `apps/api/src/payment-intake/payment-intake.tokens.ts`
- `apps/api/src/payment-intake/payment-intake.module.ts`
- `apps/api/src/payment-intake/payment-internal.controller.ts`
- `apps/api/src/payment-intake/integration/runtime-dependencies.ts`
- `apps/api/src/payment-intake/integration/order-expected-evidence.provider.ts`
- `apps/api/src/payment-intake/integration/order-settlement.adapter.ts`
- `apps/api/src/payment-intake/integration/order-settlement.adapter.test.ts`
- `apps/api/src/payment-intake/integration/order-expected-evidence.provider.test.ts`
- `apps/api/src/payment-intake/payment-internal.controller.test.ts`

## 6. 明确未验证项

- 真实 PG16 端到端交易（缺 0016–0022 结构基线）；
- 财务 ledger 一致性（无实现）；
- 真实 Provider webhook 验签与事件接入；
- 真实资金、退款、结算；
- 生产数据库、生产权限、云部署；
- S6–S8；
- 商业发布就绪。
