# E2E TEST REPORT

状态：**PASS_WITH_GAPS（API 单测/集成 1351 通过；隔离 PG16 数据库矩阵 86/86 通过；浏览器 E2E 未运行）**

## 1. 本轮实际执行的测试

| 套件 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| API TypeScript 类型检查 | `cd apps/api && npx tsc --noEmit -p tsconfig.json` | exit 0，无错误 | `evidence/api_typecheck.log` |
| API 全量 Vitest | `cd apps/api && npx vitest run` | **181 test files passed, 20 skipped (201)；1351 tests passed, 215 skipped (1566)；exit 0**；耗时 112.8s | `evidence/api_vitest_full.log` |
| 其中任务中心单测 | `npx vitest run src/ops/ops-task.service.test.ts` | 20 passed | 同上 |
| 其中分页 DTO 单测 | `npx vitest run src/ops/dto/ops-task.dto.test.ts` | 39 passed | 同上 |
| 其中任务权限矩阵单测 | `npx vitest run src/ops/ops-task.permissions.test.ts` | 6 passed | 同上 |
| 其中订单取消单测（resolver 适配） | `npx vitest run src/order/order-cancel.unit.test.ts` | 3 passed | 同上 |
| 隔离 PG16 迁移 + RLS/权限矩阵 | `bash scripts/unified_0056_0057_db_verify.sh` | **PASS=86 FAIL=0**（PostgreSQL 16.6，scratch 库执行后 DROP，残留 0） | `evidence/db/unified_0056_0057_verify.log` |

## 2. 测试覆盖要点

- 迁移：全新建库按 0001..0057 顺序 apply 0 失败；0056/0057 幂等重放；Down 恢复基线（RLS 关、resolver 删、授权恢复、权限矩阵回 0050）；ReUp 再次生效；目录态与 ACL 断言。
- 租户隔离：T01–T44 共 44 项行为断言（无 GUC fail-closed、租户 A/B 对称、跨租户 UPDATE 0 行、伪造 tenant_id INSERT 拒绝、跨租户/越权 author_scope 证据拒绝、买家自有分支、平台双 GUC、单 GUC/旧 `app.platform_context` 拒绝、resolver 边界、事务本地 GUC 切换与提交后清理、直接 UPDATE/DELETE 权限拒绝）。
- 权限回归：0057 五位角色位数 `16,15,10,7,2`、逐角色 9 项成员断言、Down 回 `8,6,2`、ReUp 回 `16`。
- 任务中心：严格分页 39+11 项、审计同事务顺序/回滚/COMMIT 失败/并发守卫、权限装饰器与 SQL 矩阵一致性。

## 3. 未执行项（缺口）

1. **浏览器/HTTP E2E 未运行**：API（3103）与 Web（3104）起始为停止状态；本轮未启动完整 NestJS 应用 + PostgreSQL/Redis 做真实 HTTP 登录/会话/路由级 E2E（`scripts/aftersales_task_browser.cjs` 等既有浏览器脚本未在本轮执行）。
2. `OPS_PERSISTENCE_MODE=postgres` 下的真实数据库端到端（dispute/ticket 原子写 + 新 RLS 上下文）仅有 fake-pool 单测；未在隔离库启动 API 进程验证。
3. Outbox Worker / SLA / Media 未实现，故无对应 E2E。
4. 前端 `apps/web` 未运行 build/lint（本轮未修改 web 文件）。

## 4. 结论

已执行测试全部通过且可复现（日志与脚本入库）；因缺少真实 HTTP/浏览器 E2E 与 postgres 模式实库联调，`TEST_STATUS = PASS_WITH_GAPS`。
