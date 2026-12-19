# FINAL_ACCEPTANCE_MATRIX — 验收矩阵（A–E）

- 任务书：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001` §18
- 判定口径：`PASS` / `PASS_WITH_GAPS` / `FAIL` / `NOT_RUN`。**SKIP / NOT_RUN / BLOCKED 一律不计为 PASS**；`PASS_WITH_GAPS` 必须逐项解释缺口。
- A–E 为本轮实际交付维度的归并（与任务书章节对应关系在各行"依据"列注明）。
- **总判定：PASS_WITH_GAPS**（其中 A 维 P0 未闭合；D 维 HTTP/浏览器/交易未执行）
- 商业发布：**NOT READY**

---

## A. 平台数据库信任边界 · 权限与 RBAC（§2、§5、§11）

| 项 | 状态 | 依据 / 证据 | 缺口解释 |
|---|---|---|---|
| A-1 三种架构方案（A/B/C）的威胁模型、攻击路径、最小权限、GRANT/REVOKE、RLS、连接池、NestJS 改造、Worker 调用链、故障恢复、测试、迁移回滚、API 影响 | **PASS** | `D001_PLATFORM_DB_TRUST_BOUNDARY_DECISION_PACKAGE.md`（§3 A / §4 B / §5 C / §6 对比 / §8 六项决策） | — |
| A-2 平台 DB 信任边界实际闭合 | **FAIL（P0 未闭合）** | db：`evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log`（`FORGEABLE_BY_gcos_app`、`SESSION_LEVEL_GUC_SURVIVES`）；qa：`evidence/qa/ev_qa_deep_tests.log`（`D001_BYPASS_CONFIRMED`） | `gcos_app` 仅 `SET LOCAL app.platform_ops_scope='1'` 即见 `ops_sla_rule` 7 行；带伪造 GUC 可直接进入 `gcos_ops_outbox_replay_v3` 函数体。根因：RLS 平台分支与函数授权均读可伪造 GUC。**需 D-001 决策（推荐 C）→ 新迁移 0066** |
| A-3 独立平台池模块化准备 + Worker DI + GUC 生命周期/越权/连接池测试 | **PASS_WITH_GAPS** | `apps/api/src/db/platform-database.module.ts`（拒绝 postgres/superuser/bypassrls 角色、health 标注回落）；`platform-database.module.test.ts` 13 用例；OutboxWorker/SlaService/SlaWorker/FileScanWorker 已注入 `PLATFORM_DATABASE_POOL` | `PLATFORM_DATABASE_URL` 未设时**回落共享池**且角色仍是 `gcos_app` → 只是"壳"，对 P0 零闭合；真实 PG16 多 Worker 端到端未跑（单测为 fake pool） |
| A-4 不得把 `gcos_app` 升权为 superuser / BYPASSRLS | **PASS** | db-lead 盘点 `pg_roles`：`gcos_app` 仍 NOSUPERUSER NOBYPASSRLS | — |
| A-5 独立权限位 `platform:ops:outbox:read|manage`、`platform:ops:sla:read|manage`、`platform:ops:media:read` | **PASS** | 0062 + 0065；`ops.constants.ts:22-25,31`；`platform-permissions.ts`；`RBAC_PERMISSION_MATRIX.md` | 0065 因 0062 已定稿而**单独新增**（未改 0062） |
| A-6 五角色矩阵（OWNER/ADMIN/SUPPORT/VIEWER/SRE）在 DB/迁移/Guard/Controller/前端一致 | **PASS_WITH_GAPS** | 实测终态 **21/20/13/8/7**；R-1（影子矩阵）已闭合、R-3 已闭合（8 条平台 Media 路由带 `@RequirePlatform('platform:ops:media:read')`）；`RBAC_PERMISSION_MATRIX.md` | 五角色 **DB 层**矩阵已验证；**HTTP 层**五角色请求矩阵 NOT_RUN（API 未启动）。R-3′（前端 `/platform/media` 旧占位）已由 frontend-lead 按真实路由改接（13:43 落盘，旧文案 grep 0） |
| A-7 SLA 7 条规则保持 disabled、未自行填时限 | **PASS** | 0060/0065 与 Worker health；7 条规则 `PENDING_BUSINESS_DECISION` | 属设计意图，非缺口；D-003 待业务决策 |
| A-8 SLA Worker / 版本 / 状态机 / 暂停恢复 / WARNED→BREACHED → 升级 / 幂等 / 多 Worker / 审计 / API / 前端 | **PASS_WITH_GAPS** | `SLA_ENGINE_REPORT.md`、`sla-worker.service.ts`（平台池 + 同事务审计 + 真实 bug 修复）、`SlaAutomation.tsx`（接新位） | 7 条规则未启用 → 升级/暂停路径只能在单测与脚本层验证，无真实业务规则跑过 |

## B. Outbox generation fencing 与投递一致性 · Media 外部发布可靠性（§3、§4）

| 项 | 状态 | 依据 / 证据 | 缺口解释 |
|---|---|---|---|
| B-1 0061 Outbox v3 函数族（claim/renew/complete/fail/dead_letter/replay/expired lease recovery） | **PASS_WITH_GAPS** | `0061…sql`；`next_0061_0064_db_verify.sh` **192/0**（db + qa 双方） | 原子 CAS 校验 status+lease_owner+generation+lease_until 由脚本断言覆盖；**qa 独立执行"8 场景"清单 NOT_RUN** |
| B-2 旧 Worker 更新必须失败（fencing 40001） | **PASS_WITH_GAPS** | 0061 脚本内含 attempt 期望 `40001` 断言（192 项内）；`outbox-worker.service.test.ts` v3 33 用例 | HTTP 层未验证；db 脚本项与 qa 独立场景清单口径不同，已如实标注 |
| B-3 投递记录表 / 稳定幂等键 / 重试指数退避 / 最大重试 / DEAD_LETTER / 人工重放 / 重放审计 / 租约过期恢复 / 多实例竞争 | **PASS_WITH_GAPS** | `ops_outbox_delivery_attempt`（UNIQUE(entry_id, attempt_no)、终态守卫触发器、DELETE 42501）；Worker 重写 | 多实例真实竞争与 6 个故障窗口仅在单测层（fake pool） |
| B-4 审计语义：result 不固定 success；审计失败不得吞 | **PASS** | Worker 审计真实 result 枚举；`OUTBOX_AUDIT_WRITE_FAILED` + `health.audit_failures++` | — |
| B-5 `gcos_ops_outbox_replay()` DB 授权边界 | **FAIL（与 A-2 同源）** | qa：带伪造 GUC 进入函数体报 `OPS_OUTBOX_NOT_FOUND`；不带 GUC 报 `OPS_OUTBOX_REPLAY_FORBIDDEN` | 授权依赖可伪造 GUC；Guard 403 与 DB 42501→403 双层已做，但 DB 层边界可绕 |
| B-6 Media 外部副作用移出 DB 长事务 + 完整状态机（10 值） | **PASS_WITH_GAPS** | 0063；`distribution.worker.ts` 重构；`MEDIA_DISTRIBUTION_RELIABILITY_REPORT.md` | 状态命名沿用既有：`CLAIMED-PROCESSING`→`PROCESSING`、`PUBLISHED`→`SUCCEEDED`；真正新增 `PUBLISHING`/`UNKNOWN_RESULT` |
| B-7 attempt 状态 6 值 + 超时不得当失败 | **PASS_WITH_GAPS** | 0063:149-150 `PROCESSING/SUCCEEDED/FAILED/TIMEOUT/UNKNOWN/FENCED`；worker 常量 `PROCESSING` | `TIMEOUT`（本次调用超时）与 `UNKNOWN`（结果待核对）语义区分；`distribution.worker.test.ts` 41 用例覆盖 Mock 场景，**qa 独立 9 场景 NOT_RUN** |
| B-8 幂等键 / generation+owner fencing / 状态 CAS / 租约续期 / 迟到结果拒绝 / 结果持久化 / 超时后查询核对 / 崩溃恢复 / 人工对账 | **PASS_WITH_GAPS** | `reconcileOne`、`reconciled_at`、`POST /:id/reconcile`（note 必填 3–500、仅 UNKNOWN_RESULT、fencing 409 `MEDIA_FENCING_REJECTED` + `details.pg_code=40001`） | 真实 PG16 端到端未跑；`reconcile` HTTP 未验证 |
| B-9 人工对账 + 重放审计 | **PASS_WITH_GAPS** | 对账写 `ops_audit_entry(MERCHANT, MEDIA_DISTRIBUTION_RECONCILE)` | 同上 |

## C. 文件安全与下载授权 · Media 八子域 · 公开入口 · 平台只读监控（§6、§7）

| 项 | 状态 | 依据 / 证据 | 缺口解释 |
|---|---|---|---|
| C-1 上传检查 / 扫描状态机（UPLOADED→PENDING_SCAN→SCANNING→CLEAN/INFECTED/SCAN_FAILED） | **PASS_WITH_GAPS** | 0059 既有 + 0064；`FILE_SECURITY_REPORT.md` | 真实 MinIO/ClamAV 仍 **BLOCKED_EXTERNAL**（`file.service.test.ts` 门控跳过） |
| C-2 仅 CLEAN 可下载 + `fileId != download authorization` + 9 类拒绝审计 | **PASS_WITH_GAPS** | `file-authorization.ts`（9 类 reason）；`file.service.ts` 每次重查 + 统一 403 `FILE_ACCESS_DENIED` + 写 `file_security_event(DOWNLOAD_DENIED)`；`file-authorization.test.ts` 18 用例；0064 列 + append-only 触发器 | 真实 HTTP 下载路径 NOT_RUN；真实对象存储未验证；0064 未强制 `reason_code` CHECK（G-5） |
| C-3 Media 八子域补齐（Home/Channel/Asset/Distribution/Analytics 去重/Growth 漏斗/Leads 重复检测+留存默认禁用/Attribution） | **PASS_WITH_GAPS** | 商户路由齐全；`analytics` from/to + window + `raw_events`/`deduplicated_events`/`dedup_key`；`growth/funnel` 4 段 + `lead-sources`；`duplicate_of_lead_id`/`duplicate_count`；retention 默认 `enabled=false` | `attribution_rule_version` 未落库（G-1）；`media_traffic_event` 无专用幂等列/唯一索引（G-2）；无清理函数（G-4） |
| C-4 Media file_id 完整性（外键或 DB 级等价 + 技术证据） | **PASS** | 0063 触发器守卫；qa 实测：未知 file_id → `MEDIA_ASSET_VERSION_FILE_MISSING`；跨租户 file_id → 同错误；`missing_file_v`（`security_invoker=true`）tenant A=1 / tenant B=0 | — |
| C-5 0060 `destination_path` 坏 CHECK 修复 | **PASS** | qa 在 0060-only 库复现 `ERROR: invalid regular expression: invalid repetition count(s)`；0063 后 `'/'`、`/a/b` 成功；`//evil.com`、`/a/../b`、`javascript:alert(1)`、`https://x.com` 全部拒绝 | 0063 Down 恢复 0060 原定义用 `NOT VALID`（该定义本身是坏的，G-6） |
| C-6 公开匿名 `/t/:slug`（不可预测标识 / 限流防刷 / 失效 / 审计 / 最小公开信息） | **PASS_WITH_GAPS** | `media-public.controller.ts` + `media-public-tracking.service.ts`；前端 `app/t/[slug]/page.tsx` 纯服务端、不读 cookie、仅相对目标 fail-closed；`next build` 中该路由仅共享底座 chunk | 跨租户 slug 查找走平台双 GUC（G-3）；限流为进程内（多实例需网关/Redis）；**HTTP 实际响应 NOT_RUN** |
| C-7 平台只读跨租户 Media 监控 API | **PASS_WITH_GAPS** | `platform-media.controller.ts` 8 条 GET + `@RequirePlatform('platform:ops:media:read')`；带 `tenant_id`；空数据 `not_implemented=true`；写 `ops_audit_entry(PLATFORM)` | HTTP 未实际调用（NOT_RUN） |
| C-8 禁 AI 内容生产 / 不假设 `merchant_id=tenant_id` | **PASS** | 全模块无 AI 生成路径；tenant 由会话/RLS 派生；`MEDIA_DOMAIN_COMPLETION_REPORT.md` | — |
| C-9 06xx 权限位与路由一致性（R-3′） | **PASS_WITH_GAPS** | frontend-lead 已按 `platform-media.controller.ts` 真接 8 条 GET（13:43），旧占位文案 grep 0；`next build` 早前 exit 0 | 该次改动之后的最终 `tsc/vitest/next build` 复跑结果以其回报为准 |

## D. 交易闭环 · 依赖漏洞 · 测试执行（§8、§9、§12）

| 项 | 状态 | 依据 / 证据 | 缺口解释 |
|---|---|---|---|
| D-1 交易闭环 A–M 真实验证 | **NOT_RUN** | `COMMERCE_E2E_REPORT.md` | 本地 API/Web 未启动；上一阶段已跑过的结果不能充作本轮 |
| D-2 依赖 Critical 3 / High 18 修复 | **PASS_WITH_GAPS** | pre：`evidence/qa/ev_pnpm_audit.json` = **critical 3 / high 18 / moderate 31 / low 6**；post：`evidence/security/pnpm_audit_post_upgrade.json` 与 qa 独立复验 `evidence/qa/ev_pnpm_audit_final_independent.json` 均为 **critical 0 / high 0 / moderate 4 / low 0**；lock `e40e58a5…` → 终态 `21fe3d13…` | **Critical 3 与 High 18 全部清零**；残留 4 条 moderate 逐条说明：`file-type`×2（`FileTypeValidator` 全仓 grep=0，不触达运行路径）、`@nestjs/core` 10.4.22（唯一完整修复需 NestJS 11；试装 NestJS 11 导致 `security-wiring.test.ts` 1 failed，按"回归即回退"回退 10.x，阻塞点为一行 `design:paramtypes` 元数据，归 backend/qa 后续排期）、`glob` 7.2.3（dev-only lint 路径）。手段为 17 条 overrides + vitest 2.1.9→4.1.12 + vite 5.4.21→6.4.6（6 workspace 显式声明）+ `@gcos/contracts` 补 `@types/node`。**未删依赖、未关扫描、未改 audit 配置** |
| D-3 单元/集成测试 | **PASS** | API：`tsc` 0；vitest **200 files passed / 20 skipped，1804 tests passed / 215 skipped**；Web：tsc 0、vitest **20 files / 299 passed**、`next build` exit 0 | 单测数增加未放宽既有断言（`distribution.worker.test.ts` 23→41、media-helpers 34→50、新增 18/13/12/24 等） |
| D-4 隔离 PG16 | **PASS_WITH_GAPS** | 0061–0064 **192/0**、0065 **24/0**、0056–0060 审计 **65/0**、`PLATFORM_TRUST_BOUNDARY_RAW.log`；B/C/D 实测通过；`ev_qa_database_catalog_audit.log` | 逐对象 ACL 明细表 NOT_RUN（qa 已完成 RLS/FORCE/DEFINER 目录查询与 2 个 PUBLIC definer 列名） |
| D-5 HTTP E2E / 浏览器 E2E | **NOT_RUN** | `HTTP_E2E_REPORT.md`、`BROWSER_E2E_REPORT.md` | qa 本轮未启动 API/Web（未重建 dist、未起服务，无启动报错原文）；已标注"单测不等于 HTTP E2E" |
| D-6 依赖审计独立复验 | **PASS_WITH_GAPS** | qa 独立 `pnpm audit --json` 0/1/8/1，与 security-lead 一致 | 仍残留 1 high |

## E. 迁移审计 / 冻结边界 / 备份 / Git / 交付物（§10、§13、§14、§15、§17）

| 项 | 状态 | 依据 / 证据 | 缺口解释 |
|---|---|---|---|
| E-1 0056–0060 全面审计 + Ledger 差异（D-002） | **PASS** | `MIGRATION_0056_0060_AUDIT.md`、`MIGRATION_LEDGER_ALIGNMENT_REPORT.md`、`scripts/next_0056_0060_audit.sh` **65/0** | 未注册 43 对 UP/DOWN（0023–0065）；**未改权威 Ledger**（control `a1ee16ca…`、V2 视图 `d2f17b9d…`、AUTHORITY_STATUS `f25ae1ed…`） |
| E-2 不修改权威 Ledger / 不授权生产 Migration | **PASS** | 同上；`PHASE B: NOT AUTHORIZED`；仅 scratch 库验证 | — |
| E-3 外部冻结边界（真实 Provider/资金/生产库） | **PASS** | 本轮无任何生产/真实 Provider/资金操作；MinIO/ClamAV 仍 BLOCKED_EXTERNAL | 真实环境验证未做（外部阻塞） |
| E-4 唯一滚动备份 `<BACKUP_ROOT>\CURRENT`（禁新建/禁删除目标/无变化不写） | **PASS**（见 `ROLLING_BACKUP_REPORT.md`） | 增量同步 + `verify` 结果 | 仅做增量；不新建备份目录 |
| E-5 Git 只推 `delivery/full-source-20261214`（不改 main/不强推/不重写历史） | **PASS**（见 `GIT_DELIVERY_REPORT.md`） | 提交哈希、远端 HEAD 核对、main 未变 | 提交前排除 `apps/web/tsconfig.json` 与 `__pycache__/*.pyc` |
| E-6 交付文档 ≥29 份（含 SBOM、SHA256SUMS、FINAL_ACCEPTANCE_MATRIX） | **PASS**（本目录） | `SHA256SUMS.txt` | 见 `GIT_DELIVERY_REPORT.md` 计数 |
| E-7 平台迁移 0061–0065 设计/回滚说明 | **PASS** | `MIGRATION_0061_0065_DESIGN_NOTES.md` | 0063 Down 需先迁数据；0060 坏约束不复用 |

---

## 缺口汇总（PASS_WITH_GAPS 逐项解释的索引）
1. **P0-1 D-001 平台信任边界未闭合**（`gcos_app` 可伪造平台 GUC）→ 需 D-001 决策 + 0066 迁移；证据 `D001_BYPASS_CONFIRMED`。
2. **D-2 依赖已清零 critical/high**，残留 4 条 moderate（逐条见上表 D-2）；NestJS 11 升级因 1 个测试元数据问题暂缓，后续需给 `RateLimitGuard` 补 `@Inject(Reflector)` 或测试补 `design:paramtypes`。
3. **D-5 HTTP/浏览器/交易 A–M NOT_RUN**（API 未启动）。
4. **B-1/B-2/B-3/B-8 与 D-4 的"独立 8 场景/逐对象 ACL 明细" NOT_RUN**（单测与 db 脚本覆盖不替代）。
5. **A-3 平台池是壳**（默认回落共享池、角色仍 `gcos_app`）。
6. **C-1 真实 MinIO/ClamAV BLOCKED_EXTERNAL**；C-6 限流进程内；C-3 的 G-1/G-2/G-4；C-2 的 G-5；C-5 的 G-6。
7. **G-7 两个历史触发器 definer 仍 PUBLIC EXECUTE / `search_path=public`**（低风险加固建议，不计 PASS）。
8. **G-8 敏感扫描 hit_count=21**（历史 docs/示例，经分诊；**不是 0**）。
9. **0063 状态命名沿用既有值**（`PROCESSING`/`SUCCEEDED`），未引入 `CLAIMED-PROCESSING`/`PUBLISHED`；两套 attempt 枚举不得混用（G-9/G-10）。
