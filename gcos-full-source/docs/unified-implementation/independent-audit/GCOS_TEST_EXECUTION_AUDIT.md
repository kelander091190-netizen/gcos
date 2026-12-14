# GCOS 测试执行真实性审计

GENERATED_AT: 2026-12-10T00:25:27+08:00
PRIMARY_LOG: docs/unified-implementation/final/GCOS_UNIFIED_FINAL_GATES.log

```text
pnpm test -> 1,444 tests passed / 171 skipped / 0 failed
shared 53; contracts 76; web 269; worker 22; api 1024 passed + 171 skipped; scan-core no tests
typecheck/lint/format EXIT_CODE=0; baseline 21/21; ledger 54/54; BUILD_EXIT=0 after .next rename
independent targeted rerun: unified-domain.test.ts 1 file / 15 tests passed
```

## 171 项 Skip 明细

| 测试文件 | 总测试数 | Skip 数 |
|---|---:|---:|
| platform.service.test.ts | 31 | 31 |
| order.service.test.ts | 32 | 32 |
| platform-owner-bootstrap.test.ts | 11 | 11 |
| file.service.test.ts | 15 | 15 |
| public-website.service.test.ts | 15 | 15 |
| website.service.test.ts | 13 | 13 |
| cart.postgres.integration.test.ts | 12 | 12 |
| buyer-checkout.runtime.integration.test.ts | 4 | 4 |
| website-w2.service.test.ts | 5 | 5 |
| clamav-timeout.test.ts | 2 | 2 |
| mfa-real-flow.runtime.integration.test.ts | 7 | 7 |
| auth.service.test.ts | 7 | 7 |
| product.service.test.ts | 4 | 4 |
| store.service.test.ts | 5 | 5 |
| merchant.service.test.ts | 15 | 8 |

明细合计 171；日志汇总行 API 171 skipped，以汇总行为准。

有通过测试：金额/费用、支付状态机、Webhook、OpenAPI、Web API wrapper、订单取消、Buyer 订单页、W2/W3 静态/渲染、Worker outbox/notification、统一领域模块。

跳过/未覆盖：platform.service、order.service、auth.service、product.service、store.service、file.service、buyer-checkout.runtime.integration、cart.postgres.integration、clamav-timeout、mfa-real-flow.runtime.integration、website-w2.service 等；merchant.service 另有 8 skipped。

Mock/Memory：统一领域内存对象与 INTERNAL_SIMULATION；Mock 支付隔离流程；团队邀请 token 模拟投递；ClamAV 无真实环境。

真实 PG16：gcos-mvp05-s2-pg16-test + gcos-rt-redis；E2E 34 项，2xx=31，非 2xx=3；重启 6 类数据读回 200。隔离虚构数据环境不等同生产 DB 或商业 LTP。

```text
AGGREGATE_ENGINEERING_REGRESSION: PASS
PER_REQUIREMENT_TEST_MAPPING: PARTIAL
SKIPPED_TEST_TRANSPARENCY: PARTIAL
ISOLATED_PG16_RUNTIME: PASS_WITH_BLOCKED_ITEMS
RESTART_PERSISTENCE: PASS_ISOLATED
PRODUCTION_EVIDENCE: NOT_AVAILABLE
```
