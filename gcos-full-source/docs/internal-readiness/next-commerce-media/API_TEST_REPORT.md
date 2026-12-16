# API_TEST_REPORT — 后端测试（任务书 15.1 / 15.2）

执行环境：E 工作区 `apps/api`，Node v22.23.4，vitest（本地 `./node_modules/.bin/vitest`）。本轮全部为真实重跑，日志已入库。

| 轮次 | 范围 | 结果 | 证据 |
| --- | --- | --- | --- |
| 基线（本阶段开始，改动前） | 全量 | 201 files：181 passed / 20 skipped；1566 tests：1351 passed / 215 skipped；exit 0；tsc exit 0 | `evidence/api/vitest_baseline.log` |
| 本阶段新增/相关模块 | `src/ops` + `src/files`（含新增 outbox-worker、sla、magic、mock-scanner 测试） | 35 files：33 passed / 2 skipped；268 tests：251 passed / 17 skipped | 本轮执行输出（33 files passed/2 skipped，251 passed/17 skipped） |
| Media 后端 | `src/media`（11 个测试文件） | 284 passed / 0 failed | 本轮执行输出；Media 后端代理同样报告 284/0 |
| 最终全量 | 全量（含 Media 后端 + 自动化 + 文件安全） | **216 files：196 passed / 20 skipped；1897 tests：1682 passed / 215 skipped / 0 failed；VITEST_EXIT=0** | `evidence/api/vitest_final.log` |
| 最终类型检查 | `tsc --noEmit -p tsconfig.json` | `TSC_EXIT=0` | `evidence/api/typecheck_final.log` |

## 新增测试覆盖（本阶段）

- `src/ops/outbox-worker.service.test.ts`（19）：退避公式/上限/非法输入、配置解析与钳制、领取→SENT、sink 抛错→失败退避参数、DEAD_LETTER 计数、并发 inFlight 仅一次 claim、无池降级、claim 异常→health.last_error、重放成功/缺失报错、health 积压计数与 DB 错误降级。
- `src/ops/sla.service.test.ts`（12）：due/warnAt/暂停顺延（含时钟回拨不倒流）、状态分类（OK/WARN_DUE/OVERDUE/PAUSED/CLOSED）、配置解析。
- `src/files/magic.test.ts`（18）：PNG/JPEG/GIF/WebP/PDF/ZIP/MP4 魔数、别名归一、扩展名提取、文本判定、类型不允许/魔数不符/扩展名不符/大小不符与超限/封面更严上限/二进制伪装 txt。
- `src/files/mock-scanner.test.ts`（5）：clean、EICAR infected、嵌套 EICAR、名称标注 mock、工厂默认 mock 且显式 clamav。
- `src/media/*.test.ts`（284）：DTO 校验、Mock Adapter 25 项（连接/过期/权限不足/暂停/超时/限流/失败/成功/normalizeError）、分发状态机与退避 32 项、Worker 23 项（Fake Pool 驱动真实 runOnce）、增长规则 25 项、归因模型 17 项（first/last/linear+余数）、线索脱敏/转换 20 项、分析聚合 24 项、通用逻辑 25 项、错误映射 64 项、迁移静态检查 12 项。

## 未覆盖 / 边界

- 依赖真实 PG/Redis/MinIO/ClamAV/平台会话的集成测试在基线中为 skipped（215 项），本阶段未将它们改为启用；数据库/RLS 行为由隔离 PG16 脚本真实验证（见 `PG16_MIGRATION_VERIFICATION_REPORT.md`）。
- HTTP 端到端与浏览器端到端见 `HTTP_E2E_REPORT.md` / `BROWSER_E2E_REPORT.md`（本阶段未执行，如实标注）。
