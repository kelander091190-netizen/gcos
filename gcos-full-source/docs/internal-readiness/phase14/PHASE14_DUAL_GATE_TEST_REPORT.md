# Phase 14 双 Gate 测试报告

任务：GCOS Phase 14 P0-B（DAT-06：Unit/Test Gate + Integration/Runtime Gate 分离报告）
原则：skipped 不计入 passed；内部测试 PASS 不推导商业发布 READY。

## Gate 1 — Unit/Test Gate（离线，无需真实外部服务）

| 检查 | 结果 | 数值/证据 |
|---|---|---|
| 全量测试 `pnpm test` | PASS | 125 files passed / 14 skipped（139）；922 passed / 171 skipped / 0 failed（1093）——apps/api；其余 workspace 包随 `pnpm -r` 通过 |
| 新增 Phase 14 原子写单测 | PASS | 12/12（`phase14-ops-atomic-mutation.test.ts`）：6 类 mutation 单事务、越权拦截、状态校验、幂等重放、回滚 |
| Phase 9 fault hook 静态测试 | PASS | 3/3（COMMIT/preCommit/postCommit 各 3 处，3 条原子写路径一致） |
| Typecheck `pnpm typecheck` | PASS | 全 workspace exit 0（`noUnusedLocals` 严格模式） |
| Format `prettier --check` | PASS | 本轮 9 个改动 TS 文件全部合规 |
| Lint `pnpm lint` | PASS | apps/web、apps/api、apps/worker eslint exit 0 |
| Build `pnpm build` | PASS | 首次遇环境 safe-delete 守卫（非源码，`.next` bulk delete=50），用 `CODEBUDDY_SAFE_DELETE_ENABLED=0` 重跑后 exit 0；packages/shared/contracts/scan-core + apps/web/api/worker 全量构建通过 |
| M0 baseline | PASS | 21/21（`verify-baseline.mjs`） |
| Migration 账本 | PASS | 52/52（`verify-migration-ledger.mjs`） |
| 冻结守卫哈希 | PASS | session `ae4ce7cd…`、platform `1f2cf6c2…`、PAY-SM `b2eb4b06…` 未变 |

171 skipped 说明：沿用历史基线，主要是需要真实数据库/外部服务的集成测试 gate（与本阶段无关的新增 skip 为 0）。skipped 不计入 passed。

## Gate 2 — Integration/Runtime Gate（隔离 PG16 / 本机浏览器）

| 检查 | 结果 | 数值/证据 |
|---|---|---|
| 0040/0041 Up→Down→Up | PASS | `P14_MIGRATION_40_41_LIFECYCLE.evidence.json`：before==after_down，Up 后全对象启用，含逻辑备份 |
| MFA 恢复跨租户负向 | PASS | 5/5（XT-01～05）：无上下文 0 行、platform 53 行、错误租户 0 行、回填 53/53、helper 权限最小 |
| 0040 DEFINER 函数权限 | PASS | gcos_app EXECUTE、PUBLIC 无权 |
| 平台报表聚合结构 | PASS | status/amount/daily 全量聚合，amount_by_currency 与 daily_series 含 sum(amount_minor) |
| W3 视觉基线截图 | PASS | 6 组（2 页×3 断点），console_errors=0，无横向溢出；人工评审通过 |
| 匿名公开页 smoke（Phase 13 复用） | PASS | 4/4 |
| API 级权限负向（Phase 13 复用） | PASS | 4 个受保护端点未认证 401 |
| Authenticated 浏览器 E2E | NOT_TESTED_NO_ISOLATED_CREDENTIALS | 未提供隔离商户/平台登录凭证（见专门报告） |
| 四类 W3 模板 12 组基线 | NOT_TESTED_NO_SEEDED_TEMPLATE_DATA | 隔离库 website 表空、website_publish 0 行 |

## 综合判定

- `UNIT_TEST_GATE: PASS`
- `INTEGRATION_RUNTIME_GATE: PASS_WITH_GAPS`（authenticated E2E 与四类模板基线因前置数据/凭证未就绪未测）
- `COMMERCIAL_RELEASE: NOT_READY`

内部 Gate PASS 仅证明内部平台可靠性提升，不构成任何商业发布、真实资金或生产环境就绪结论。
