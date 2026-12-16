# INDEPENDENT_AUDIT_RESPONSE — 0056–0065 隔离 PG16 独立复验（qa-lead）

- 任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 §12；负责人 qa-lead（独立测试与审计，不改业务源码/Migration/配置/依赖，不做 Git，不写 I 盘，不连生产）。
- 时间：2026-12-16T05:15–05:25Z；隔离容器 `gcos-phaseE-remediation-pg16`（PG 16.6），使用独立 scratch 库 `gcos_qa_independent_0061` / `gcos_qa_independent_0065`（避开 db-lead 并发验证库名冲突）。
- **性质声明：SKIP / NOT_RUN / BLOCKED 不计 PASS；以下仅列真实执行输出。**

## 1. 已执行结果（真实）

| 项 | 命令/脚本（快照于 evidence/qa） | 真实结果 | 日志 |
|---|---|---|---|
| 0061–0064 + 基础链（0001..0060 Up、0061..0064 Up、Down、ReUp×2） | `run_snapshot_0061_0064.sh`（db-lead 脚本快照；`VERIFY_DB=gcos_qa_independent_0061`） | **PASS=187 / FAIL=5**，EXIT 0（脚本 END_UTC 05:23:08Z） | `evidence/qa/ev_db_verify_0061_0064.log` |
| 0065（platform:ops:media:read 权限位，Up/Down/ReUp） | `run_snapshot_0065.sh`（`VERIFY_DB=gcos_qa_independent_0065`） | **PASS=24 / FAIL=0**，EXIT 0 | `evidence/qa/ev_db_verify_0065.log` |
| 依赖审计 | `timeout 90 pnpm audit --json`（E 盘真实联网） | exit 1；**critical 3 / high 18 / moderate 31 / low 6 / info 0，advisories 57**——Critical/High **尚未修复**，未通过 | `evidence/qa/ev_pnpm_audit.json`、`ev_pnpm_audit.stderr.log` |

- 0061–0064 脚本中 0001..0060 全部应用成功（62 files），0061/0062/0063/0064 Up 均 rc=0；ReUp 两轮均 rc=0。
- 0065：pre-0065 权限矩阵实测 `20/19/12/7/6`；0065 Up 后 `21/20/13/8/7`（OWNER/ADMIN/SUPPORT/VIEWER/SRE 各 +1 `platform:ops:media:read`），0065 changes no ACL（diff=0），Down/ReUp 通过。
- 枚举口径实测（写入脚本断言并 PASS 的项）：0063 `media_distribution_attempt.status` 按磁盘实际 CHECK 为含 `PUBLISHING` 的集合（脚本期望 6 值 vs db-lead 口径冲突，见 §2-4）；0063 Up 后 `media_distribution.status` CHECK 为 **10 值**、attempt 为 **6 值**（0061–0064 日志）。

## 2. 缺陷/异常清单（按严重度）

1. **[高] 0063 Down 不可逆/不完整（4 项 FAIL）**：`ev_db_verify_0061_0064.log:201,245-247`
   - `0063 objects gone (table/view/trigger/cols)` 实际 `1|1|1|9`，期望 `0|0|0|0`（Down 后对象/列仍在）；
   - `media_distribution status CHECK back to 8 values` 实际 10；`media_distribution_attempt status CHECK back to 4 values` 实际 6；
   - `ACL snapshot after Down equals 0060 state (diff=0)` 实际 diff=**61**（Down 后 ACL 未回到 0060 状态）。
   - 影响：0063 Down/ReUp 可重复执行但 Down 未恢复到 0060 结构；需 db-lead 修复 `.down.sql`（或明确设计为不可逆且更新验收脚本/账本口径——但当前脚本声明要求可逆）。
2. **[中] 依赖漏洞仍未修复**：critical 3 / high 18（`ev_pnpm_audit.json`），与 security-lead 报告口径一致；未发现删除依赖或关闭扫描，但“已修复”不成立。
3. **[待确认/低] tracking link 断言疑似脚本解析问题**：`ev_db_verify_0061_0064.log:161-162` got `'1
UPDATE 1'` expected `'1'`；两条 UPDATE 实际均返回 `UPDATE 1`，可能产品行为正确而断言拼接多语句输出导致 FAIL，请 db-lead 确认后再定级。
4. **[口径冲突] 0063 attempt 状态枚举**：lead 定稿 6 值 `PROCESSING/SUCCEEDED/FAILED/TIMEOUT/UNKNOWN/FENCED`，但磁盘 0063 CHECK 实际为 6 值含 `PUBLISHING`（脚本日志显示 Down 后 attempt CHECK 仍有 6 个值）；以磁盘为准，需统一文档/测试口径。
5. **[未执行] 0056–0060 逐项 ACL/RLS/DEFINER 独立审计表、双租户 gcos_app 实测、GUC 生命周期/连接复用、file_security_event append-only 触发器、0012 file_id 守卫、retention 默认禁用清理实测**：本轮 **NOT_RUN**。原因：验证脚本 0061 段虽成功应用 0001..0060，但本轮时间用于跑通 0061–0065 三段与依赖审计；独立 catalog/RLS 查询尚未执行（脚本断言覆盖不等于我的独立查询）。前置：可在隔离库只读查询；待补测。不得记为 PASS。
6. **[未执行] WP-2 Outbox v3 8 个 fencing 场景、WP-3 Media 9 Mock 场景、WP-4 下载 9 类拒绝、WP-5 五角色 HTTP 矩阵/浏览器/A–M**：**NOT_RUN**，前置为 backend-lead/media-backend 实现回报（按 lead 指示先登记，不等待、不写成 PASS）。

## 3. 结论

- 0065 独立验证 **PASS（24/0）**；0061–0064 除 5 项 FAIL 外其余 187 项断言通过；0063 Down 可逆性存在真实缺口；依赖 Critical/High 未修复；0056–0060 深度审计与 WP-2..5 **NOT_RUN**。整体 **不构成通过结论**。

## 4. 补测：0056–0065 目录/RLS/DEFINER/GUC 独立审计（`evidence/qa/ev_qa_db_catalog_audit.log`）

- 独立库 `gcos_qa_audit` 应用 0001..0065（脚本 `run_qa_db_audit.sh`）；UP_TOTAL=67，UP_FAIL=3（`0013_quote_access_write.patch.sql`、`0014a_cart_guard_fix.sql`、`0015_security_definer_owner_hardening.sql` 为特殊 patch/依赖文件，不能按普通顺序直放；0056–0065 全部成功应用，随后已 DROP 临时库）。
- RLS/FORCE：0056–0060 相关 17 张表实测 **relrowsecurity=t、relforcerowsecurity=t**，策略存在（order_access/ops_dispute/ops_dispute_evidence/ops_sla_*/file_security_event/media_* 等，逐表见日志）。
- SECURITY DEFINER：0056–0060 相关函数 `gcos_order_access_resolve`、`gcos_file_scan_claim`、`gcos_ops_outbox_claim/complete/fail/replay(_v2)` 等实测 owner=`migadmin`（或 `gcos_platform_definer_rls`）、`search_path=pg_catalog, public[, pg_temp]`、`has_function_privilege('public',oid,'EXECUTE')=f`、gcos_app 可执行受控函数。
- **待确认发现**：全库 115 个 `gcos_*` SECURITY DEFINER 函数中 **2 个仍对 PUBLIC 可执行**（日志 `115|2`）；本脚本未列出具体函数名（库已清理），需后续查询确认是否属于设计允许的公共入口；不计 PASS。
- GUC 事务本地性（gcos_app 实测）：事务内 `set_config(...,true)` 读到 `1`；COMMIT 后 `current_setting(...,true)` 为空；ROLLBACK 后为空 → 事务本地 GUC 不跨事务残留。
- `file_security_event`：存在 append-only 触发器 `file_security_event_append_only_trg BEFORE DELETE OR UPDATE`（脚本 0061–0064 断言亦验证 gcos_app/superuser UPDATE/DELETE 被拒）；RLS+FORCE=t，策略 `file_security_event_insert_isolation`、`file_security_event_tenant_platform_isolation`。
- `media_lead_retention_policy`：列默认实测 `enabled=false`、`decision_status='PENDING_BUSINESS_DECISION'`、`purge_mode='MARK_EXPIRED'`；当前行数 0（无默认启用策略）。
- 仍未完成（NOT_RUN）：双租户 gcos_app 读取负向与伪造平台 GUC 调用平台函数的 D-001 实测；0063 `media_asset_version.file_id` 守卫正/负向插入；0060 `destination_path` 与 0063 修复后的等价性 INSERT 实测；retention 清理作业删除行实测。原因：需构造跨表租户/资产夹具，本次时间窗口未执行，不计 PASS。

## 5. 当前磁盘复核（2026-12-16T05:36–05:38Z，独立库 `gcos_qa_f2_133604` / `gcos_qa_audit2`）

- **0061–0064（当前磁盘快照 `run_snapshot_0061_0064_final.sh`）独立复验：PASS=192 / FAIL=0（EXIT 0）**，日志 `evidence/qa/ev_db_verify_0061_0064_final.log`。先前 FAIL 的 0063 Down 不完整问题在本次独立复验中已通过（Down 后对象残留 0、CHECK 回 8/4 值、ACL 与 0060 diff=0）。0065 之前独立复验 24/0（`ev_db_verify_0065.log`）。
- **2 个 PUBLIC 可执行 SECURITY DEFINER 函数已查清**（`ev_qa_public_definer_audit.log`）：
  1. `public.gcos_sync_public_store_index()` — owner `migadmin`，`search_path=public`，`RETURNS trigger`，最早出现 `0006_orders_delivery.sql`；
  2. `public.gcos_sync_public_website_index()` — owner `migadmin`，`search_path=public`，`RETURNS trigger`，最早出现 `0011_website_builder.sql`（`0012`/`0015` 亦重定义）。
  两者均为触发器函数（不能直接以 SQL 调用，只能由触发器执行），属 0056 之前历史对象，**非本轮新增**；但 `search_path=public` 未固定 `pg_catalog`，且显式 PUBLIC EXECUTE 仍在，列为**低风险加固建议**（由 security-lead/db-lead 决定；不计 PASS 也不判高危）。
- **仍未执行（NOT_RUN，不计 PASS）**：①gcos_app 双租户跨读负向 + 伪造平台 GUC 调用平台函数（D-001）实测；②0063 `media_asset_version.file_id` 守卫正/负向 INSERT；③0060 `destination_path {0,298}` 故障与 0063 修复等价性 INSERT；④retention 禁用状态清理不删行；以及 HTTP E2E/五角色矩阵/浏览器 E2E/交易 A–M/WP-2 8 场景/WP-3 9 场景/WP-4 9 类拒绝——本轮时间窗未执行，保持 NOT_RUN。前置：需构造跨表租户/资产夹具及启动 API/Web 服务；待 lead 通知或后续批次补测。

## 6. 深度 DB 实测（`evidence/qa/run_qa_deep_tests.sh` / `ev_qa_deep_tests.log`，独立库 `gcos_qa_deep`）
- **D-001 高危结论 `VERDICT=D001_BYPASS_CONFIRMED`**：gcos_app 仅自设 `SET LOCAL app.platform_ops_scope='1'` 即可读 `ops_sla_rule` 7 行；加伪造 actor 仍 7 行；会话级 `SET`（非 LOCAL）后续语句仍可见 7 行（`SESSION_LEVEL_GUC_SURVIVES`）；`gcos_ops_outbox_replay_v3(fake_id,'QA-FORGED')` 带伪造 GUC 时不报 42501 而进入函数体报 `OPS_OUTBOX_NOT_FOUND`（不带 GUC 才报 `OPS_OUTBOX_REPLAY_FORBIDDEN`）——授权边界可被伪造 GUC 绕过。COMMIT 后 GUC 为空（事务本地性成立）。
- **B file_id 守卫**：未知 file_id → `ERROR: MEDIA_ASSET_VERSION_FILE_MISSING`；同租户合法 file_id 插入成功（POS_COUNT=1）；跨租户与 missing_file_v 视图未单独跑。
- **C destination_path**：0063 后非法值 `//evil.com`、`/a/../b`、`javascript:alert(1)`、`https://x.com` 均被 `media_tracking_link_destination_path_check` 拒绝；合法 `'/'`、`/a/b` 因本测试夹具 slug 违规触发 `media_tracking_link_slug_check` 未验证；0060-only 库 `{0,298}` 故障复现未执行。
- **D retention**：`enabled=f`、`PENDING_BUSINESS_DECISION`、`media_lead` 0 行；`pg_proc` 中 retention/purge 函数数=0（无清理入口），无法执行清理不删行断言。
- 仍未执行：跨租户 file_id、0060 故障复现、HTTP 五角色矩阵、平台 Media 只读、`/t/:slug`、下载 9 类拒绝、浏览器 E2E、交易 A–M、Outbox 8 场景、Media 9 场景；均未计 PASS。
