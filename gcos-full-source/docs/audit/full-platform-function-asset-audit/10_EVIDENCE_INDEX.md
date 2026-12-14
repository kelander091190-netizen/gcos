# 10 证据索引

## 1. 审计方法与边界

- 审计方式：只读文件系统扫描、源码静态解析、既有报告复核、冻结文件 SHA-256 重新计算。
- 未执行：源码修改、配置修改、数据库 Up/Down、数据库数据修改、真实 Provider 连接、真实通知发送、生产环境操作、任何可能改变业务状态的命令。
- 未创建新的运行测试；所有测试数字均引用阶段报告，不把 skipped 计为 passed。
- 证据路径均相对权威工作区 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`。

## 2. 本审计生成的数据底表

| 文件 | 内容 |
|---|---|
| `docs/audit/full-platform-function-asset-audit/data/inventory_raw.json` | 源码/页面/模块/报告/mode 命中原始扫描 |
| `docs/audit/full-platform-function-asset-audit/data/api_inventory_raw.json` | 256 条 API 路由、Controller、Guard、装饰器、前端路径字面量 |
| `docs/audit/full-platform-function-asset-audit/data/database_raw.json` | 44 Up/44 Down、113 表、120 函数、74 policy/RLS |
| `docs/audit/full-platform-function-asset-audit/data/adapters_raw.json` | 76 个 Repository/Adapter/Port 相关源码文件 |
| `docs/audit/full-platform-function-asset-audit/data/function_status.json` | 136 条最终需求状态与缺口、依赖、证据 |
| `docs/audit/full-platform-function-asset-audit/03_FUNCTION_STATUS_MATRIX.csv` | 正式功能状态矩阵 CSV；`Frontend` 为真实页面路径，`Frontend URL` 为可点击的 `http://localhost:3000` 链接 |
| `docs/audit/full-platform-function-asset-audit/00_ONE_CLICK_NAVIGATION.html` | 一键跳转导航页：按三批打开交付物，并可搜索 136 条需求直接跳到对应页面 |

## 3. 权威需求与历史矩阵

| 结论 | 证据路径 | 说明 |
|---|---|---|
| PRD v2.2 与 136 条 Requirement ID | `docs/prd-audit/prd_requirements.json`；`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.{docx,md}` | 本审计逐行读取 136 条 ID |
| Phase 18 最新历史状态 | `docs/internal-readiness/phase18/P18_REQUIREMENT_TRACEABILITY_MATRIX.json` | 51 DONE / 53 PARTIAL / 15 NOT_IMPLEMENTED / 9 BLOCKED_AUTHORIZATION / 8 BLOCKED_EXTERNAL；仅作为复核基线，未照搬 |
| 早期追踪细目 | `docs/prd-traceability-rebaseline/data/current_traceability.json` | 提供 code_path、test、remaining_gap、external_dependency 细目 |
| 历史矩阵 | `docs/prd-audit/matrix_136.json` | 旧版状态 A–G，不用于直接判定 |

## 4. 源码与运行事实证据

| 结论 | 证据路径/行号 | 说明 |
|---|---|---|
| API 路由 256 条，244 条带 Guard | `data/api_inventory_raw.json`；`apps/api/src/**/*.controller.ts` | 装饰器静态解析；12 条无 Nest Guard 已单列 |
| 75 个前端页面路由 | `apps/web/src/app/**/page.tsx`；`data/inventory_raw.json` | 商户 25 / 平台 24 / 其他 11 / 买家交易 6 / 官网支持 5 / W1/W2/W3 2 / 品牌店 2（分组口径见 02） |
| 44 Up/44 Down Migration | `infrastructure/db/[0-9][0-9][0-9][0-9]_*.sql` | 含 0013 patch、0014a |
| 113 表、120 函数、74 RLS policy | `infrastructure/db/*.sql`；`data/database_raw.json` | 静态正则提取 |
| Ops 通知投递为 NOOP | `apps/api/src/ops/ops.notification.ts:30,149,210,237` | 注释与实现均声明 NOOP sink，不外发 |
| Health ready 不检查真实依赖 | `apps/api/src/health/health.service.ts:28` | `database/redis: skipped` |
| 身份导出为受限实现 | `apps/api/src/identity/identity.service.ts:921,981` | `NOT_SUPPORTED_IN_SOURCE_IMPL`、`NON_PERSISTENT_MOCK` |
| 报表事实口径为 MOCK/NOOP | `apps/api/src/reporting/reporting.service.ts:70-146,321-386` | `factMode: MOCK_ONLY`、`externalDelivery: NOOP_NO_EXTERNAL_IO` |
| Provider 能力待确认 | `apps/api/src/providers/adapters/airwallex.capability-matrix.ts`；`docs/internal-readiness/phase11/` | 十项 `PENDING_PROVIDER_CONFIRMATION` |
| 默认 memory 模式 | `apps/api/src/ops/persistence/ops-persistence-mode.ts`；`apps/api/src/identity/lifecycle-persistence-mode.ts`；`.env.example` | 在线 cutover 需新授权 |
| 冻结哈希未变 | `apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts`、`packages/contracts/src/payment-state-machine.ts` | 本审计 SHA-256 见 07 |

## 5. 阶段报告证据

| 结论 | 证据路径 | 说明 |
|---|---|---|
| 1368 passed / 171 skipped / 0 failed | `docs/internal-readiness/phase19/PHASE19_FINAL_ACCEPTANCE_REPORT.md` §3；`docs/internal-readiness/phase19a/PHASE19A_FINAL_ACCEPTANCE_REPORT.md` §4 | 继承证据，本审计未重跑 |
| 三端 E2E 41/41、响应式 18/18 | `docs/internal-readiness/phase19/runtime/PHASE19_E2E_ALL.log`、`PHASE19_RESPONSIVE.log` | 0 console error |
| 全站视觉 69 张截图，61/61 PASS | `docs/internal-readiness/phase19a/PHASE19A_FINAL_ACCEPTANCE_REPORT.md` §5；`screenshots/FINAL/` | 9 动态页无 fixture，1 redirect |
| Step-up 7/7 真 handler、4 无真 handler | `docs/internal-readiness/phase18/evidence/P18_STEP_UP_SECURITY_REPORT.md`；`P18_FINAL_REPORT.md` | Phase 18 |
| 136 ID 状态变化 0（Phase 18 口径） | `docs/internal-readiness/phase18/P18_PRD_STATUS_DIFF.md` | 本审计按当前源码调整 6 项并留痕 |
| COMMERCIAL_RELEASE NOT_READY | `PHASE19_FINAL_ACCEPTANCE_REPORT.md` §7；`PHASE19A_FINAL_ACCEPTANCE_REPORT.md` §7；`P18_FINAL_REPORT.md` §6 | 一致结论 |
| 备份/恢复 | `PHASE19_FINAL_ACCEPTANCE_REPORT.md` §9；`PHASE19A_FINAL_ACCEPTANCE_REPORT.md` §8 | CRC PASS、12/12 恢复样本、NON_DESTRUCTIVE |

## 6. 审计内部一致性检查

| 检查项 | 结果 |
|---|---|
| 136 Requirement ID 唯一 | PASS |
| 与 Phase 18 基线 ID 集合一致 | PASS |
| 所有状态在允许枚举内 | PASS |
| 无空 Feature 行 | PASS |
| DONE_VERIFIED 不含真实外部依赖未闭合项 | PASS |
| 状态变化逐项留痕 | PASS（6 项：ONB-004、CAT-008、PAY-002、PAY-010、NOT-001、OPS-004） |
| 模块遗漏/重复计数 | 未发现；38 scope 模块 + 24 源码模块交叉覆盖 |
| 敏感信息输出 | 无密码、Token、密钥、证书 |

## 7. 结论索引

- 总体统计：`01_EXECUTIVE_SUMMARY.md`
- 模块清单：`02_MODULE_INVENTORY.md`
- 逐项状态：`03_FUNCTION_STATUS_MATRIX.csv`
- API 全量：`04_API_INVENTORY.md`
- 数据库：`05_DATABASE_PERSISTENCE_AUDIT.md`
- 八链路：`06_BUSINESS_FLOW_GAP_AUDIT.md`
- 安全：`07_SECURITY_AND_GOVERNANCE_AUDIT.md`
- 阻塞：`08_EXTERNAL_AND_AUTHORIZATION_BLOCKERS.md`
- 待办：`09_REMAINING_DEVELOPMENT_BACKLOG.md`
