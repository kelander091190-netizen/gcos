# MIGRATION 0061–0065 设计与落地说明（DESIGN NOTES）

- 任务：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001`（A 组 / Database Architect）
- 范围：`infrastructure/db/0061…0065` 及其 `.down.sql`（均为追加文件；未修改 0001–0060，未修改权威 Ledger，未改 `apps/**`）
- 验证：隔离 PG16 `gcos-phaseE-remediation-pg16`，scratch 库结束已 DROP；结果见 §6 与 `evidence/db/next_0061_0064_db_verify.log`、`next_0065_db_verify.log`

---

## 1. 0061 `phase_outbox_fencing_v3`：为什么回收 0058 v2 的 EXECUTE，影响面是什么

### 1.1 做了什么
- 新表 `ops_outbox_delivery_attempt`（14 列 + `UNIQUE(entry_id, attempt_no)` + FK → `ops_outbox_entry(id)`；gcos_app `SELECT/INSERT/UPDATE`、**无 DELETE**；无 RLS——沿用 `ops_outbox_entry` 的 documented 平台意图例外）。
- `BEFORE UPDATE OR DELETE` 触发器 `ops_outbox_delivery_attempt_guard_trg` → 函数 `gcos_ops_outbox_delivery_attempt_guard()`（SECURITY INVOKER、`search_path=pg_catalog, public`）：
  - DELETE → `OPS_OUTBOX_ATTEMPT_DELETE_FORBIDDEN`（42501），**对超级用户同样生效**（实测 `DELETE` as migadmin 被拒）；
  - UPDATE 仅允许 `OLD.status='IN_PROGRESS'` 且 `NEW.status ∈ {SUCCEEDED, FAILED, UNKNOWN, FENCED}`，仅允许改 `status, finished_at, external_ref, error_code, error_message`，**终态必须写 `finished_at`**（缺则 22023）；其余列一经变更即拒。
  - 与后端现有 SQL 契约核对：`apps/api/src/ops/outbox/outbox-v3.ts` 的 `OPEN_ATTEMPT_SQL`（`INSERT … ON CONFLICT (entry_id, attempt_no) DO NOTHING`）与 `FINALIZE_ATTEMPT_SQL`（`SET status=$3, external_ref=$4, error_code=$5, error_message=$6, finished_at=now() WHERE id=$1 AND status='IN_PROGRESS' AND generation=$2 AND worker_owner=$7`）**完全落在允许集合内**。
- 6 个 v3 函数（全部 SECURITY DEFINER、`SET search_path = pg_catalog, public`、`REVOKE ALL FROM PUBLIC`、`GRANT EXECUTE TO gcos_app`；ERRCODE：22023 参数、40001 栅栏冲突、42501 授权）：
  | 函数 | 返回 | 关键语义 |
  |---|---|---|
  | `gcos_ops_outbox_claim_v3(p_owner,p_limit,p_now_ms,p_lease_ms)` | `SETOF ops_outbox_entry` | 同 v2：`PENDING` + 租约过期 + `next_attempt_at_ms<=now`，`FOR UPDATE SKIP LOCKED`，`generation+1` |
  | `gcos_ops_outbox_renew_v3(p_id,p_owner,p_generation,p_now_ms,p_lease_ms)` | BOOLEAN | CAS：`id+lease_owner+generation+status='PENDING'` 且租约**未**过期；不满足返回 FALSE（不抛错） |
  | `gcos_ops_outbox_complete_v3(p_id,p_owner,p_generation,p_now_ms)` | TEXT | CAS 同上；任何不满足（含行不存在）→ `OPS_OUTBOX_FENCED` 40001；成功 → `SENT`、`attempts+1`、清租约/退避，返回 `'SENT'` |
  | `gcos_ops_outbox_fail_v3(p_id,p_owner,p_generation,p_error,p_backoff_ms,p_max_attempts,p_now_ms)` | TEXT | 同 CAS；`attempts+1 >= max` → `DEAD_LETTER`，否则 `PENDING` 且 `next_attempt_at_ms = p_now_ms + p_backoff_ms`（用调用方时钟，可测） |
  | `gcos_ops_outbox_dead_letter_v3(p_id,p_owner,p_generation,p_error,p_now_ms)` | TEXT | 同 CAS 强制死信；**attempts 不变**（强制死信不算一次投递尝试，`last_error` 记录 p_error） |
  | `gcos_ops_outbox_replay_v3(p_id,p_reason)` | `SETOF ops_outbox_entry` | 函数内校验 `current_setting('app.platform_ops_scope',true)='1'` **且** `NULLIF(current_setting('app.platform_actor_id',true),'') IS NOT NULL`，否则 `OPS_OUTBOX_REPLAY_FORBIDDEN` 42501；仅 `DEAD_LETTER` 可重放；重置 `PENDING/attempts=0/清租约与退避`；**同一事务内**写 `ops_audit_entry`（`actor_scope='PLATFORM'`, `actor_id`=GUC, `action='OUTBOX_REPLAY'`, `target=p_id`, `reason=p_reason`, `result='REPLAY'`, `request_id`=可选 `app.request_id`） |
- 索引：`ops_outbox_pending_due_v3_idx (lease_until_ms, next_attempt_at_ms, created_at) WHERE status='PENDING'`、`ops_outbox_fencing_v3_idx (id, lease_owner, generation)`，以及 attempt 表 3 个索引（`entry_started`、`in_progress` 部分索引、`worker_started`）。

### 1.2 回收的三个 EXECUTE（核心变更）
```sql
REVOKE EXECUTE ON FUNCTION public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT) FROM gcos_app;
REVOKE EXECUTE ON FUNCTION public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER) FROM gcos_app;
REVOKE EXECUTE ON FUNCTION public.gcos_ops_outbox_replay(CHAR(26)) FROM gcos_app;
```
**未动**：`gcos_ops_outbox_claim_v2`（保留 gcos_app EXECUTE）、0031 的 `gcos_ops_outbox_claim`/`gcos_ops_outbox_mark`、以及 0058 的任何文件内容；三者的 PUBLIC 授权维持 0058 的 revoked 状态。Down 精确恢复三条 `GRANT EXECUTE … TO gcos_app`（实测 Down 后 ACL 快照与 0060 状态 **diff=0**）。

**为什么回收**：v2 的 `complete_v2/fail_v2` 只比 `lease_owner`（不校验 `generation` 与 `lease_until_ms`），v2 `replay` 没有任何平台授权校验；只要它们还对 gcos_app 可执行，0061 的栅栏就可被绕过（迟到 worker 仍能直接调 v2 覆盖状态；任意租户路径可直接调 replay 复活死信）。仅「新增 v3」而不回收 v2 等于没有修复。

**影响面（实际代码核对）**：
- `apps/api/src/ops/outbox-worker.service.ts` 已全部改用 v3（`OUTBOX_V3_FUNCTIONS`：claim :218、complete :326、fail :347、renew :390、replay :451），签名与实现逐个吻合（claim 4 参、renew 5 参、complete 4 参、fail 7 参、replay 2 参）；
- `apps/api/src/ops/outbox-worker.service.test.ts` 为 SQL mock 单测（按字符串包含断言），**不断言 v2**；仓库内未发现其他调用 v2 的生产代码；`apps/api/src/ops/tests/phase2-outbox-migration.static.test.ts` 仅静态检查 0031 迁移文件；
- **残余风险**：任何尚未切换的旧进程/脚本（或仓库外工具）若仍调用 `complete_v2`/`fail_v2`/`replay`，将得到 `permission denied for function`。回滚方式：执行 0061 Down（恢复三条 GRANT 并删除 v3 对象）。
- 单测层不受影响；**真正跑 DB 的门控测试**只有在应用 0061 的库上才可能暴露 v2 调用（本任务未在任何共享库/QA 库应用 0061，只在自己的 scratch 库验证后 DROP）。

### 1.3 信任边界的诚实说明
`replay_v3` 的函数内双 GUC 校验比 0058 严格（0058 无校验），但 **GUC 可被任何 SQL 会话自行设置**（D-001 证据 T1c/T3：gcos_app 伪造双 GUC 可跨租户）。因此它是「防误用 / 提高门槛」，不是权限边界；真正的边界需要独立的数据库角色/独立连接（D-001 待决）。

---

## 2. 0062 / 0065 权限矩阵（最终口径）

| 角色 | 0057 | +0062（outbox/sla 四字） | +0065（`platform:ops:media:read`） |
|---|---:|---:|---:|
| PLATFORM_OWNER | 16 | 20 | **21** |
| PLATFORM_ADMIN | 15 | 19 | **20** |
| PLATFORM_SUPPORT | 10 | 12（仅两个 `:read`） | **13** |
| PLATFORM_VIEWER | 7 | 7 | **8** |
| PLATFORM_SRE | 2 | 6 | **7** |
| 其它/ NULL | 0 | 0 | **0** |

- 函数属性全程保持 `LANGUAGE sql IMMUTABLE SET search_path = public`；`0062` Down 逐字恢复 0057 正文，`0065` Down 逐字恢复 0062 正文（含 `COMMENT ON FUNCTION`）。
- **0065 的由来**：任务规格里 0062 只含 outbox/sla 两组；team-lead 随后定稿 `platform:ops:media:read`（平台侧只读跨租户 Media 监控，§7.10）。因 0062 已落盘并已被 `apps/api/src/ops/ops.constants.ts:22-25`、`apps/web/src/lib/platform-permissions.ts:18-22` 引用，按 team-lead 的方案 2 **不改 0062**，新增 0065 只追加这一只读位；**未引入任何 media:manage/media:write 位**（实测断言：`no media write bit introduced = 0`）。五个角色均有该只读位（VIEWER/SRE 亦为只读监控位）。
- 0062 的位名与后端 `OPS_PERMISSIONS`（outbox:read / outbox:manage / sla:read / sla:manage）逐一对应。

---

## 3. 0063 Down 需先迁数据 + 0060 坏约束的保真冲突

### 3.1 为什么 Down 之前必须迁数据
0063 把两个 status CHECK 从旧词表扩为：
- `media_distribution.status`：8 → **10** 值（新增 `PUBLISHING`、`UNKNOWN_RESULT`）；
- `media_distribution_attempt.status`：4 → **6** 值（新增 `UNKNOWN`、`FENCED`）。

Down 要收回旧 CHECK（`ADD CONSTRAINT … CHECK (status IN (…旧列表…))`），PostgreSQL 会**校验既有行**。如果库里已经存在只属于 0063 的状态行，`ADD CONSTRAINT` 直接失败（23514），整个 Down 事务回滚——**0063 Down 不是无条件可用**。

**必需的 Down 前置数据迁移**（验证脚本 `[6.5]` 已实际演练）：
```sql
-- 二选一或按业务规则改写为新旧都合法的值：
UPDATE public.media_distribution
   SET status = 'PROCESSING'   -- 或 'QUEUED'/'FAILED'/'CANCELLED'，按业务含义选定
 WHERE status IN ('PUBLISHING','UNKNOWN_RESULT');
UPDATE public.media_distribution_attempt
   SET status = 'PROCESSING'
 WHERE status IN ('UNKNOWN','FENCED');
```
不迁数据直接 Down 的后果：Down 报错、0063 对象全部残留（**qa-lead 独立复验曾观察到该现象**，根因即此，详见 §3.2）。

### 3.2 0063 Down 曾经失败的第二个根因（已修）：恢复 0060 坏约束
0060 的 `media_tracking_link.destination_path` CHECK 使用 `{0,298}`，超过 PostgreSQL ARE 重复上限 255，**求值即报** `invalid regular expression: invalid repetition count(s)`（P0 缺陷，见 `MIGRATION_0056_0060_AUDIT.md` §4.1）。
0063 Up 用同名约束换成了有效定义；Down 为保真按规则逐字恢复 0060 原定义时，`ADD CONSTRAINT` 会扫描既有行并求值该正则 → 必然报错 → 整个 Down 事务回滚（复现于 `evidence/db/next_0061_0064_db_verify_RUN3_DOWN0063_VALIDATION_DEFECT.log`：`0063 objects gone = 1|1|1|9`、`CHECK back to 10 values`、`ACL diff = 61`）。

**修复**：`0063…down.sql` 恢复 0060 原定义时加 `NOT VALID`（不扫描旧行；新行仍按 0060 原语义被拒绝，行为与 0060 一致）。修复后 Down 实测：对象全部清除、CHECK 收回 8/4 值、ACL 与 0060 快照 **diff=0**（`next_0061_0064_db_verify.log` RUN4：192 PASS / 0 FAIL）。

**明确的保真冲突声明**：0063 Down 恢复出来的 0060 原约束**本身是坏的**；「Down 保真」与「回滚到可用状态」在此冲突。真实回滚目标不应重新启用 0060 的 `destination_path` 定义——若必须回到 0060 之后仍可用的状态，应保留 0063 的修复约束（或另出一个只含该约束修复的迁移）。这一点已同时写入 0056–0060 审计报告与 Ledger 对齐报告（D-002-E）。

### 3.3 0063 其余设计点
- `media_distribution` 9 列、`media_distribution_attempt` 6 列、`media_tracking_link` 4 列、`media_lead` 3 列（`expired_at, anonymized_at, retention_policy_id`；`retention_policy_id` 为逻辑引用无 FK）。
- 新表 `media_lead_retention_policy`：`ENABLE + FORCE RLS`，策略 `<表>_tenant_platform_isolation`（租户 OR 平台双 GUC）；gcos_app `S/I/U` 无 DELETE；`decision_status` 按任务书为自由文本（无 CHECK），默认 `PENDING_BUSINESS_DECISION`——**未臆造保留期**（`retention_days` 可空）。
- 恢复 `media_distribution` 的 `reconciliation_required` 部分索引 `media_distribution_reconcile_idx (reconciliation_required, updated_at) WHERE reconciliation_required`，并加 `media_distribution_generation_idx (id, generation)` 与 `media_tracking_link_active_idx (tenant_id, is_active, expires_at)`。
- `media_distribution_attempt` 最终 CHECK **6 值**：`PROCESSING / SUCCEEDED / FAILED / TIMEOUT / UNKNOWN / FENCED`（**不含 PUBLISHING**，team-lead 最终定稿；`0063:149-150`；mtime 2026-12-16 13:14:42 +0800）。与 0061 的 `ops_outbox_delivery_attempt.status`（`IN_PROGRESS / SUCCEEDED / FAILED / UNKNOWN / FENCED`）严格区分，两套词表不混用。
  - 需后端配合：`apps/api/src/media/distribution.worker.ts:80` 的 `ATTEMPT_STATUS_PUBLISHING='PUBLISHING'` 与 `:569` 的 attempt UPDATE 必须改为 `'PROCESSING'`（或删去该 UPDATE），否则命中 `media_distribution_attempt_status_check`（23514）。已直接通知 media-backend 与 team-lead。

---

## 4. 0064 文件完整性守卫：fallback 逻辑与缺失视图

### 4.1 任务书条件与核对结果
任务书要求：`media_asset_version.file_id` 必须存在于 `file_object`，**否则仅当对应 `media_asset` 处于允许的「待导入」状态**时放行；请核对 `media_asset.status` 取值，「若不存在则改为要求 file_object 存在并把历史缺失行登记到缺失视图」。

核对 `0060:173`：`media_asset.status CHECK IN ('DRAFT','ACTIVE','ARCHIVED','DELETED')`——**不存在 `IMPORT_PENDING` / `PENDING` 之类状态**（`source_type` 有 `IMPORT`、版本 `scan_status` 有 `PENDING_SCAN`，但 `status` 没有）。按任务书 fallback 执行**严格版**。

### 4.2 落地实现
- 函数 `gcos_media_asset_version_file_guard()`（`0063`）：**SECURITY INVOKER**（关键：函数内的 `file_object` 查询以调用者的 RLS 身份执行，租户 GUC 下只能看到本租户文件；无 GUC 则 fail-closed），`SET search_path = pg_catalog, public`，`REVOKE ALL … FROM PUBLIC`（触发器调用不需要 gcos_app 的 EXECUTE 授权）。
- 触发器 `media_asset_version_file_guard_trg BEFORE INSERT OR UPDATE ON media_asset_version FOR EACH ROW`：
  - INSERT：必须存在 `file_object f WHERE f.id = NEW.file_id AND f.tenant_id = NEW.tenant_id`，否则 `RAISE 'MEDIA_ASSET_VERSION_FILE_MISSING' ERRCODE '23503'`；
  - UPDATE：仅当 `NEW.file_id` 或 `NEW.tenant_id` 发生变化时才校验；**历史缺失行只改非引用列（如 file_name）仍可更新**（已实测）。
  - 实测：未知 file_id 被拒；**跨租户** file_id（租户 B 的 file_object 挂到租户 A 的版本）被拒；同租户真实 file_object 通过；把 file_id 改成未知被拒。
- 视图 `media_asset_version_missing_file_v`（`security_invoker = true`，`REVOKE ALL FROM PUBLIC`，`GRANT SELECT TO gcos_app`）：列出 `file_id` 在同租户 `file_object` 中不存在的 `media_asset_version` 行。**`security_invoker=true` 是强制的**：视图 owner 是迁移角色（超级用户），若用默认 definer 语义会绕过 RLS 把全部租户的缺失行泄漏给 gcos_app。实测：租户 A 只看到本租户缺失行、租户 B 看不到 A 的行、无 GUC 时为 0。
- **兼容性影响（需后端/产品知悉）**：0060 注释明确 Media 导入可能「尚无 file_object 行」先登记 `media_asset_version`；严格版守卫会拒绝这种顺序。需要 media-backend 把导入流程改为**先有 file_object 行再写版本**（0060 的 `file_object.purpose` CHECK 仅允许 product_cover/digital_delivery 是既有约束，需由文件模块/后端决定导入文件如何落 `file_object`）。已直接通知 media-backend；这是意图内的收紧，不是回归。
- 0064 的 `file_security_event`：补齐 `reason_code, actor_role, resource_type, resource_id, request_id`（`actor_id` 已在 0059 存在），加 `BEFORE UPDATE OR DELETE` 触发器 `file_security_event_append_only_trg`（`gcos_file_security_event_append_only()`，任何角色 42501；实测超级用户 UPDATE/DELETE 也被拒），加 3 个索引（`(tenant_id, created_at DESC) WHERE event_type='DOWNLOAD_DENIED'`、`(file_id, created_at DESC) WHERE event_type='DOWNLOAD_DENIED'`、`(request_id) WHERE request_id IS NOT NULL`），并防御性重申 `SELECT/INSERT` only。既有后端写入（`files/file.service.ts:241`、`files/file-scan.worker.ts:174`）只做 INSERT，不受影响；**未加** `DOWNLOAD_DENIED 必须带 reason_code` 的 CHECK（任务书未要求，避免打断新代码落地；建议后端在写入时强制填充这 5 列）。

---

## 5. Down / ReUp 语义汇总（设计层面需记住的三条）

1. **0061 Down**：恢复 `complete_v2/fail_v2/replay` 对 gcos_app 的 EXECUTE，删除 6 个 v3 函数、attempt 表（含触发器与函数）与 2 个索引；ACL 精确回到 0060 状态（diff=0）。
2. **0062/0065 Down**：分别逐字恢复上一版函数体（0057 / 0062）。注意 0057 Down 自身会回到 0050 的权限回归态（0007 四角色），因此「0062 Down + 0057 Down」之后平台角色只剩 0007 基线；回滚手册应按顺序只回滚到目标版本。
3. **0063 Down**：需先做 §3.1 数据迁移；`destination_path` 约束以 `NOT VALID` 恢复 0060 坏定义（§3.2）。**0064 Down**：删除 5 列、3 索引、触发器与函数，重申 0059 授权。

---

## 6. 验证结果（隔离 PG16，scratch 库结束 DROP）

| 脚本 | 最终结果 | 退出码 | 日志 |
|---|---|---|---|
| `scripts/next_0061_0064_db_verify.sh` | **PASS=192 / FAIL=0** | 0 | `evidence/db/next_0061_0064_db_verify.log` |
| `scripts/next_0065_db_verify.sh` | **PASS=24 / FAIL=0** | 0 | `evidence/db/next_0065_db_verify.log` |
| `scripts/next_0056_0060_audit.sh` | 见 `MIGRATION_0056_0060_AUDIT.md` §1 | — | `evidence/db/next_0056_0060_audit.log` |
| `scripts/next_trust_boundary_evidence.sh` | 探针 T1–T4 全部有原始输出 | 0 | `evidence/db/PLATFORM_TRUST_BOUNDARY_RAW.log` |

迭代留档（全部保留在 `evidence/db/`，便于对照归因）：
- `next_0061_0064_db_verify_RUN1_PREFIX_HARNESS_DEFECTS.log`：PASS=157 / FAIL=27。27 项归因：**25 项为验证脚本自身缺陷**（布尔文本 `true/false` vs `t/f` 9 项、`UPDATE…RETURNING` 多行解析 5 项、`"char" \|\| unknown` 类型歧义 1 项、`re-claim` 期望值 1 项及其级联 2 项、跨租户 UPDATE 断言期望写反 1 项、无 UPDATE 权限应先报 `permission denied` 1 项、ACL 基线把 0061–0064 计入了「0060 快照」1 项、`'true\|true\|true'` vs `'t\|t\|t'` 1 项、preflight 顺序 1 项、`server_version` 1 项）+ **2 项为真实缺陷**（`0060:246` 坏 CHECK 导致 tracking link INSERT 报错，及其级联 `UPDATE 0`）；
- `next_0061_0064_db_verify_RUN2_CONCURRENT_SCRATCH_CLOBBER.log`：PASS=128 / FAIL=64。同名的 scratch 库被并发第二实例（qa-lead 在同一容器复跑同一脚本）重建所致；已改为 `gcos_next_verify_002_<pid>`；
- `next_0061_0064_db_verify_RUN3_DOWN0063_VALIDATION_DEFECT.log`：PASS=187 / FAIL=5。0063 Down 恢复 0060 坏约束时校验既有行失败 → 整事务回滚；改为 `NOT VALID` 后消失；
- `next_0065_db_verify_RUN1_HARNESS_COUNT_DEFECT.log`：PASS=23 / FAIL=1（脚本把 OWNER 的 `platform:ops:*` 位计数期望写成 4，实际 4+1=5）；
- `next_0056_0060_audit_RUN1_HARNESS_COUNT_DEFECT.log`：PASS=64 / FAIL=1（脚本把 `complete_v2/fail_v2` 的计数期望写成 1，实际 2）；
- `PLATFORM_TRUST_BOUNDARY_RAW_RUN1_SEED_ID_LENGTH_DEFECT.log`：夹具 ID 写成 27 位（列 `CHAR(26)`）导致 T0 种子失败；已改 26 位并重跑得到 T1–T4 真实结论。

验证覆盖点（`next_0061_0064_db_verify.sh` 摘要）：0001→0060→0061→0064 顺序 Up；列/约束/函数签名/授权/RLS/触发器目录断言；Outbox v3 行为（claim→renew→complete；旧 generation/wrong owner/过期租约的 complete 与 fail 均 40001 `OPS_OUTBOX_FENCED`；租约过期后重新 claim 成功；replay 无 GUC / 仅 scope 均 42501，双 GUC 成功并写 1 条审计，空 reason 22023，非 DEAD_LETTER 22023）；attempt 状态机（IN_PROGRESS→SUCCEEDED/FENCED 允许，终态再改拒、改 worker_owner 拒、终态不写 finished_at 拒、DELETE 拒、UNIQUE 拒、attempts 不因强制死信自增）；权限矩阵 21/20/13/8/7 与 0065 Down 后 20/19/12/7/6；Media 状态扩展与新列、tracking link 新列与 destination_path 约束修复（`//evil`、`/a/../b`、`https://…` 均拒）、Lead 保留策略 RLS（双租户 + 平台双 GUC + 无 GUC/单 GUC 0 行 + 跨租户 UPDATE 0 行）、file guard 与缺失视图；file_security_event 新列、append-only、拒绝审计索引；Down 0064→0061 后与 0060 的 ACL 快照 diff=0；ReUp 连续两遍幂等且 ACL 与首次 Up diff=0。

---

## 7. 留给后续的开放项

1. media-backend：`distribution.worker.ts:80/:569` 去掉 attempt 级 `PUBLISHING`；导入流程改为先 `file_object` 后 `media_asset_version`；`file_security_event` 的拒绝审计填充 5 个新列。
2. 可考虑为 `media_lead_retention_policy.decision_status` 增加 CHECK（当前按任务书为自由文本），由业务决策后追加。
3. 0061 的 `replay_v3` / 其余 GUC 依赖的平台路径不是硬权限边界（见 D-001 证据）；如 D-001 选择独立角色/独立池，需要新迁移调整函数 owner 与授权。
4. 0063 Down 的「保真 vs 可用」冲突需在回滚手册中显式说明；如需要，可单独追加一个只修复 `destination_path` 约束的迁移（编号需按 Ledger 决策）。
