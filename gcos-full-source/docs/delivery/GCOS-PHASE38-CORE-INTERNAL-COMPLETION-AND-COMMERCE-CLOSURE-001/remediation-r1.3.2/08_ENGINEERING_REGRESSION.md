# 08 — 工程质量回归

## 1. 静态检查

| 检查 | 结果 | 日志 |
|---|---|---|
| TypeScript typecheck（全仓 6 项目） | PASS | `engineering_typecheck.log` |
| API build (nest build) | PASS | `build_api.log` |
| Worker build (tsc) | PASS | `build_worker.log` |
| Lint（全仓） | PASS（0 errors，9 warnings） | `engineering_lint.log` |

- 9 个 warning 均为 R1.3.1 之前就存在的 apps/web 端 `@typescript-eslint/no-unused-vars`，与本轮无关，不阻塞。
- typecheck 过程中修复了本轮新增隔离测试的一处未使用变量（TS6133），修复后全仓 PASS。

## 2. 全量测试

- 命令：`pnpm test`（含 `pnpm build:packages` + `pnpm -r --if-present test`）
- 日志：`evidence/engineering_tests.log`
- 结果：**PASS**

```text
packages/contracts: 76 passed
packages/shared:    81 passed
apps/web:           344 passed
apps/worker:        22 passed
apps/api:           2290 passed | 220 skipped (2510)
```

apps/api 较 R1.3.1 基线（2268）多出的 22 项即本轮新增的跨租户攻击 16 项 + 上下文隔离 6 项。

## 3. 敏感信息扫描

- 日志：`evidence/secret_scan_r1_3_2.log`
- 范围：本轮所有新增/修改源码文件（tenant-assertion.ts、database.module.ts、tenant-context-boundary.ts、两组 R1.3.2 测试、权限攻击测试、商户配额测试、0075 Up/Down、迁移演练脚本）。
- 结果：无 API key、无私钥、无云凭证匹配。
- 说明：测试与演练脚本中的数据库密码（如 `lead_e2e_pw_2026`）、tenant assertion 测试 secret 均为隔离 PG16 容器专用值，非生产密钥，与 R1.3.1 沿用同一套测试凭据。

## 3.1 全量测试中的 mock 测试适配

`withTenant()` / `withVerifiedTenant()` 新增 assertion set_config 调用后，4 个 mock 单元测试的严格调用序列/队列断言需适配（非安全退化）：

- `src/db/database.tenant-context.test.ts`：断言中新增 `app.tenant_assertion` 事务级 set_config，并保留 tenant_id/user_id 绑定断言。
- `src/db/tenant-context-boundary.test.ts`：验证 0067 seal 后签发 assertion，再执行业务 SQL；保留"无 raw app.tenant_id set_config"的 0067 不变量。
- `src/fees/fee-snapshot.adapter.test.ts`、`src/buyer/phase20-buyer-services.test.ts`：这些 mock 测试用严格调用序列/返回值队列，通过 `vi.stubEnv(TENANT_ASSERTION_SECRET_ENV, '')` 使其自包含地不签发 assertion（assertion 行为由 R1.3.2 专项集成测试覆盖），保持原测试意图。

适配后 4 个文件 25/25 PASS，全仓 `pnpm test` 通过。

## 4. SKIP / NOT_RUN 说明

- 全仓 `pnpm test` 中 apps/api 的 `220 skipped` 为既有 SKIP（需特定环境变量/外部依赖的测试），R1.3.1 已记录，本轮未新增 SKIP。
- 所有本轮新增/修改的测试均为实际执行（PASS），无 SKIP、无 NOT_RUN。
