# TEST_EXECUTION_SUMMARY — GCOS-NEXT §12 独立测试汇总（qa-lead，终态）

- 日期：2026-12-16；权威工作区 E 盘；隔离容器 `gcos-phaseE-remediation-pg16`（PG 16.6）；纪律：只读+测试，未改业务源码/Migration/配置/依赖，未做 Git，未写 I 盘，未连生产。
- 原始证据目录：`evidence/qa/`。**SKIP / NOT_RUN / BLOCKED 一律不计 PASS；历史 FAIL 保留不覆盖。**

## 1. 当前终态计数（均来自独立真实执行）

| 项 | 结果 | 证据 |
|---|---|---|
| 0056–0060 + 0061–0064（当前磁盘，独立库 `gcos_qa_f2_133604`） | **PASS=192 / FAIL=0**（含 Down/ReUp；Down 后对象残留 0、CHECK 回 8/4 值、ACL 与 0060 diff=0） | `ev_db_verify_0061_0064_final.log`、`run_snapshot_0061_0064_final.sh` |
| 0065（`platform:ops:media:read`） | **PASS=24 / FAIL=0**；矩阵 `20/19/12/7/6 → 21/20/13/8/7`，ACL diff=0 | `ev_db_verify_0065.log` |
| 0056–0060 逐对象审计（db-lead 口径） | db-lead **65/0**（非 qa 独立计数，仅引用）；qa 独立目录查询：17 表 RLS+FORCE=t、definer search_path/owner/PUBLIC 已查 | `ev_qa_db_catalog_audit.log` |
| B `file_id` 守卫 | 未知 file_id → `MEDIA_ASSET_VERSION_FILE_MISSING`；跨租户 file_id → 同样拒绝；同租户合法 → 插入成功；`missing_file_v`（security_invoker=true）tenant A=1 行、tenant B=0 行 | `ev_qa_deep_tests.log`、`ev_qa_deep2.log` |
| C `destination_path` | 0063 后 `'/'`、`'/a/b'` 成功；`'//evil.com'`、`'/a/../b'`、`'javascript:alert(1)'`、`'https://x.com'` 被 `media_tracking_link_destination_path_check` 拒绝；0060-only 库插 `media_tracking_link` 抛 `ERROR: invalid regular expression: invalid repetition count(s)`（证实 0060 `{0,298}` 缺陷），0063 修复后恢复 | `ev_qa_deep_tests.log`、`ev_qa_deep2.log` |
| D retention | `enabled=false`、`decision_status=PENDING_BUSINESS_DECISION`；`pg_proc` retention/purge 函数=**0** → 无清理函数/无自动删除入口，以“无作业可执行”结案，**不计 PASS**；`media_lead` 当前 0 行 | `ev_qa_db_catalog_audit.log`、`ev_qa_deep_tests.log` |
| D-001 伪造平台 GUC（高危） | **`VERDICT=D001_BYPASS_CONFIRMED`**：gcos_app 仅 `SET LOCAL app.platform_ops_scope='1'` 即见 `ops_sla_rule` 7 行（补：db-lead 测的是租户表 rows=0，qa 测的是平台表 `ops_sla_rule` 7 行，两者表不同，不合并）；scope+伪造 actor 仍 7 行；会话级 SET 跨事务仍可见（`SESSION_LEVEL_GUC_SURVIVES` 确认）；`gcos_ops_outbox_replay_v3(fake_id)` 带伪造 GUC 不报 42501 而报 `OPS_OUTBOX_NOT_FOUND`，不带 GUC 才报 `OPS_OUTBOX_REPLAY_FORBIDDEN`；COMMIT 后 GUC 为空 | `ev_qa_deep_tests.log` |
| 依赖审计（终态独立复验，E 盘） | exit 1：**critical 0 / high 0 / moderate 4 / low 0 / info 0**（终态 lock `e40e58a5…`；此前升级前 3/18/31/6，中间态 0/1/8/1 已被终态覆盖）；残留 4 条 moderate：`file-type`×2（advisory 1114301、1114726）、`@nestjs/core`（1117063）、`glob`（1251594）；未见删依赖/关扫描 | `ev_pnpm_audit_final_independent.json`、`ev_pnpm_audit_post_upgrade_independent.json`（中间态）、`ev_pnpm_audit.json`（升级前） |
| 2 个 PUBLIC EXECUTE definer | `gcos_sync_public_store_index()`（最早 0006）、`gcos_sync_public_website_index()`（最早 0011）：owner=`migadmin`、`search_path=public`、`RETURNS trigger`、0056 前历史函数，低风险加固建议，不计 PASS | `ev_qa_public_definer_audit.log` |

## 2. 已修复/已澄清的历史条目

- **0063 Down 4 项 FAIL**（对象残留 `1|1|1|9`、CHECK 10/6、ACL diff=61、tracking link 断言）：已由 db-lead 修复（恢复 0060 原定义加 `NOT VALID`、收紧 0063 CHECK）；qa 用当前磁盘独立复跑 **192/0** 通过。历史记录保留于 `ev_db_verify_0061_0064.log`（旧快照，187/5）。
- **枚举冲突已澄清**：当前磁盘 `0063...sql:149-150` 为 6 值且不含 `PUBLISHING`（sha256 `934d0fb4…`、mtime 2026-12-16 13:14:42）；qa 早前 187/5 快照早于该时刻；以当前磁盘为准。
- 历史 `ev_db_verify_0061_0064_final.log` 中曾出现的 85/107 等异常是并发同名 scratch 库被另一进程清理所致，非产品结果，已由当前 192/0 复验替代。

## 3. NOT_RUN / 未执行（不计 PASS）

| 项 | 状态 | 原因/前置 |
|---|---|---|
| HTTP E2E：五角色 Outbox/SLA 权限矩阵、平台 Media 只读、`/t/:slug`、文件下载 9 类拒绝 | **NOT_RUN** | 前置：本地 API 未能启动。qa 本轮**未实际启动 API**（未重建 `dist`、未起服务），因此无启动报错原文；`dist/main.js` 为 05:41 旧构建，API 全量/服务启动需另行执行。 |
| 浏览器 E2E（平台 Outbox/Media、`/t/[slug]`、商户 Media 页面） | **NOT_RUN** | 同上，Web/API 服务未启动；无截图。 |
| 交易闭环 A–M | **NOT_RUN** | 前置：API/Web 未启动且缺少本轮可执行定义输入；不以历史 E2E 代替。 |
| Outbox 8 个 fencing 场景 / Media 9 个 Mock 场景 / 文件下载 9 类拒绝 | **NOT_RUN** | 前置：需启动 API + worker 或真实 PG16 驱动 0061 函数族夹具；本轮未执行。 |
| 0056–0060 逐对象 ACL 明细表 | **NOT_RUN** | 已实测 RLS/FORCE/策略/DEFINER 属性（`ev_qa_db_catalog_audit.log`），逐对象 `role_table_grants/has_*_privilege` 全表未展开。 |
| 依赖剩余 high（vite/launch-editor） | **未修复** | 升级后仍剩 1 个 high；需 security-lead 继续升级 vite 或记录风险评估。 |

### 单测/集成层等价证据（**单测不等于 HTTP E2E，不计作 HTTP/浏览器/A–M PASS**）

- team-lead/backend-lead 报告：`distribution.worker.test.ts`、`distribution.worker.reliability.test.ts`（33+41 用例）、`file-authorization.test.ts`（18 用例）；API 全量 vitest 约 1804 passed（仅为他人报告数字，qa 本轮未复跑）。这些只证明单测/模块行为，不证明真实 HTTP 路由、鉴权中间件、浏览器渲染与 DB 真实写入。

## 4. 交付文件

- `INDEPENDENT_AUDIT_RESPONSE.md`、`COMMERCE_E2E_REPORT.md`、`HTTP_E2E_REPORT.md`、`BROWSER_E2E_REPORT.md`、`TEST_EXECUTION_SUMMARY.md`
- `evidence/qa/`：`ev_db_verify_0061_0064.log`（历史 187/5）、`ev_db_verify_0061_0064_final.log`（192/0）、`ev_db_verify_0065.log`（24/0）、`ev_qa_db_catalog_audit.log`、`ev_qa_public_definer_audit.log`、`ev_qa_deep_tests.log`、`ev_qa_deep2.log`、`ev_pnpm_audit.json`（升级前 3/18/31/6）、`ev_pnpm_audit_post_upgrade_independent.json`（独立复验 0/1/8/1）、`run_*.sh`、`run_snapshot_*.sh`。

## 5. 终态独立复验追加（2026-12-16T06:44–06:50Z，安全负责人终态依赖后）

- 依赖：E 盘独立执行 `pnpm audit --json`，exit 1，实测 **critical 0 / high 0 / moderate 4 / low 0 / info 0**（`evidence/qa/ev_pnpm_audit_final_independent.json`）；终态 `pnpm-lock.yaml` SHA-256 `e40e58a562592747d1df3fd8bba253005023cde98a7169efcc6a2700ecb6bb8f`；残留 4 条 moderate：`file-type`（1114301、1114726）、`@nestjs/core`（1117063）、`glob`（1251594）。与 security-lead 报的 0/0/4/0 一致（独立实测，不是引用）。
- 工具链实测：`apps/api/node_modules/.bin/vitest --version` 与 `apps/web/node_modules/.bin/vitest --version` 均为 `vitest/4.1.12 win32-x64 node-v22.23.4`。
- API 全量（`./node_modules/.bin/vitest run`）：**201 passed files / 20 skipped files；1811 passed / 215 skipped / 2026 total；EXIT=0**（`evidence/qa/ev_final_api_vitest.log`）。
- Web 全量（`./node_modules/.bin/vitest run`）：**20 files / 303 passed / 0 failed / 0 skipped；EXIT=0**（`evidence/qa/ev_final_web_vitest.log`）。
- 以上仍为单测/模块层证据，**不等于 HTTP E2E/浏览器 E2E/交易 A–M**；这些项保持 NOT_RUN，不计 PASS。
