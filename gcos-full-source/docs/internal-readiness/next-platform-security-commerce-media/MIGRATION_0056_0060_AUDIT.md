# MIGRATION 0056–0060 审计报告（只读，不修改冻结文件）

- 任务：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001`（A 组 / Database Architect）
- 审计对象：`infrastructure/db/0056_phase_unified_tenant_isolation`、`0057_phase_unified_platform_permission_restore`、`0058_phase_automation_outbox_sla`、`0059_phase_file_security`、`0060_phase_media_native_core` 及各自 `.down.sql`
- 审计方式：**未修改任何 0001–0060 文件**（只读）。全部结论来自隔离 PG16 容器 `gcos-phaseE-remediation-pg16`（PostgreSQL 16.6）上的 scratch 库 `gcos_next_audit_001_<pid>`，脚本 `scripts/next_0056_0060_audit.sh`，原始日志 `evidence/db/next_0056_0060_audit.log`
- 证据等级：L1 = 隔离库实测原始输出；L2 = 源码/文件行号
- 审计脚本结论：**最终 PASS=65 / FAIL=0（exit 0）**；首轮 PASS=64 / FAIL=1，唯一 FAIL 为审计脚本自身把计数期望写成 1、实测 2（`complete_v2` 与 `fail_v2` 两个函数都不含 generation），修正期望后重跑通过

---

## 1. 审计脚本与结果

| 阶段 | 脚本 | 结论 | 原始日志 |
|---|---|---|---|
| 0001–0055 基线 → 逐 Migration Up / Up×2 / Down / ACL diff / ReUp | `scripts/next_0056_0060_audit.sh` | **PASS=65 / FAIL=0（exit 0）**；基线 62 个 UP 文件 FAIL=0；每个 0056–0060：Up rc=0、二次 Up rc=0 且 ACL diff=0、Down rc=0 且 ACL 快照与 Up 前 **diff=0**、ReUp rc=0 且快照与首次 Up **diff=0** | `evidence/db/next_0056_0060_audit.log` |
| 同上的首轮（计数期望缺陷留档） | 同上 | PASS=64 / FAIL=1 | `evidence/db/next_0056_0060_audit_RUN1_HARNESS_COUNT_DEFECT.log` |

ACL 快照口径：`pg_class.relacl` / `pg_proc.proacl` / `pg_namespace.nspacl` 经 `aclexplode` 展开为 `obj|grantor|grantee|privilege|grantable` 行集，外加 `gcos*` 角色属性行。

---

## 2. 逐 Migration 结论总表

| # | Up | Up×2 幂等 | Down | Down 后 ACL diff | ReUp | RLS / FORCE RLS | SECURITY DEFINER（owner / search_path / PUBLIC / gcos_app） | gcos_app 表权限 | 结论 |
|---|---|---|---|---|---|---|---|---|---|
| 0056 | rc=0 | rc=0，diff=0 | rc=0 | **0** | rc=0，diff=0 | `order_access` / `ops_dispute` / `ops_dispute_evidence` 三表均 `rls=true\|force=true`，各 1 条策略 | `gcos_order_access_resolve(text,char(26))`：owner=`gcos_platform_definer_rls`（BYPASSRLS，NOLOGIN，NOSUPERUSER）；`search_path=pg_catalog, public, pg_temp`；PUBLIC **无** EXECUTE；gcos_app 有 EXECUTE | order_access `S/I`（**UPDATE/DELETE 已回收**）；ops_dispute `S/I/U`；ops_dispute_evidence `S/I`；三表均**无 DELETE** | 通过 |
| 0057 | rc=0 | rc=0，diff=0 | rc=0 | **0** | rc=0，diff=0 | 不涉及表 | 仅 `CREATE OR REPLACE gcos_platform_role_permissions`：LANGUAGE sql IMMUTABLE `search_path=public`（PUBLIC 可 EXECUTE，与 0007 起的既有约定一致；函数为纯 CASE，无表访问） | — | 通过；矩阵 16/15/10/7/2（实测） |
| 0058 | rc=0 | rc=0，diff=0 | rc=0 | **0** | rc=0，diff=0 | `ops_sla_rule`(2 策略) / `ops_sla_instance`(1) / `ops_sla_event`(2) 三表均 `rls=true\|force=true` | 4 个 v2 出箱函数：owner=`migadmin`（超级用户），`search_path=pg_catalog, public`，PUBLIC 无 EXECUTE，gcos_app 有 EXECUTE | ops_sla_rule `S/I/U`；ops_sla_instance `S/I/U`；ops_sla_event `S/I`（append-only）；三表均无 DELETE | 通过（结构/ACL）；**存在已知功能缺陷，见 §4.2** |
| 0059 | rc=0 | rc=0，diff=0 | rc=0 | **0** | rc=0，diff=0 | `file_security_event`：`rls=true\|force=true`，2 条策略（SELECT / INSERT 均含租户或平台双 GUC 分支） | `gcos_file_scan_claim(text,int)`：owner=`migadmin`，`search_path=pg_catalog, public`，PUBLIC 无 EXECUTE，gcos_app 有 EXECUTE | file_security_event `S/I` only（无 UPDATE/DELETE） | 通过 |
| 0060 | rc=0 | rc=0，diff=0 | rc=0 | **0** | rc=0，diff=0 | 新建 15 表（1 全局 provider 表 + 14 租户表）；15/15 均 `ENABLE + FORCE RLS` | 不创建任何 SECURITY DEFINER 函数（实测 `gcos_media%` 函数数 = 0） | `media_channel_provider` 仅 `S`；其余 14 表 `S/I/U`（其中 `media_traffic_event` / `media_lead_activity` / `media_attribution_touch` 仅 `S/I`）；**全部 `media_%` 表 gcos_app 无 DELETE** | 通过（结构/ACL）；**存在 P0 缺陷，见 §4.1** |

---

## 3. 逐 Migration 明细

### 3.1 0056_phase_unified_tenant_isolation（L2 文件行号 + L1 实测）

- 文件：`infrastructure/db/0056_phase_unified_tenant_isolation.sql`（210 行，9436B）
- 前置守卫 `:33-58`：要求 `gcos_app` 存在且 **NOSUPERUSER NOBYPASSRLS**、`gcos_platform_definer_rls` 存在且 `rolbypassrls`、三张目标表与 `gcos_tenant_id()` 存在；否则 RAISE 55000。
- `order_access` `:63-79`：ENABLE+FORCE RLS；策略 `order_access_tenant_isolation` = `tenant_id = gcos_tenant_id()` OR 平台双 GUC（`app.platform_ops_scope='1'` AND 非空 `app.platform_actor_id`）。
- 买家凭据解析：`gcos_order_access_resolve(p_order_no TEXT, p_token_hash CHAR(64))` `:85-117`：SECURITY DEFINER，owner `gcos_platform_definer_rls`（BYPASSRLS），`SET search_path = pg_catalog, public, pg_temp`，入参强校验（token_hash 必须 `^[0-9a-f]{64}$`），只返回 `(tenant_id, order_id)`，不返回 token_hash/order_no。
- 权限收敛 `:121-122`：`REVOKE UPDATE, DELETE ON order_access FROM gcos_app`；`GRANT SELECT, INSERT`。
- `ops_dispute` `:127-153`：三分支（商户租户 / 买家自持：`tenant_id IS NULL AND app.tenant_id 为空 AND buyer_ref = app.user_id` / 平台双 GUC）。
- `ops_dispute_evidence` `:161-205`：读随父争议可见；写限定 `author_scope`（BUYER/MERCHANT 走租户或买家分支；PLATFORM/SYSTEM 需平台双 GUC）。
- 实测：`gcos_order_access_resolve|owner=gcos_platform_definer_rls|secdef=true|cfg=search_path=pg_catalog, public, pg_temp|public_exec=false|app_exec=true`；三表 `rls=true|force=true`。
- Down：`0056…down.sql` 恢复三表无 RLS、恢复 `GRANT UPDATE, DELETE ON order_access TO gcos_app`、删除 resolver；实测 ACL diff=0。
- 备注（信任边界，见 D-001 证据）：resolver 的 owner 为 BYPASSRLS 角色，函数体内跨租户可见但只回传两个标识列，属受控（definer-only）路径。

### 3.2 0057_phase_unified_platform_permission_restore

- 文件 75 行 / 3703B。前置守卫 `:23-37`：函数存在 + 枚举含 `PLATFORM_SRE`。
- `:39-70`：`CREATE OR REPLACE gcos_platform_role_permissions(platform_role_name) RETURNS TEXT[] LANGUAGE sql IMMUTABLE SET search_path = public`，恢复 0033 矩阵 + 0050 的 SRE 分支：OWNER 16 / ADMIN 15 / SUPPORT 10 / VIEWER 7 / SRE 2，其它值空数组。
- 实测矩阵计数 `16|15|10|7|2`。Down 逐字恢复 0050 函数体（0007 四角色 + SRE 分支）——即 0057 Down 会回到 **0050 的权限回归状态**，这是 Down 的设计语义（详见 `MIGRATION_0061_0065_DESIGN_NOTES.md` §5）。
- 该函数为纯 CASE 表达式、不访问任何表；PUBLIC EXECUTE 是 0007 起的既有约定，未在 0057 中变更。

### 3.3 0058_phase_automation_outbox_sla

- 文件 292 行 / 13860B。
- 结构：`ops_outbox_entry` 加列 `next_attempt_at_ms` + 索引 `ops_outbox_due_v2_idx`（`:11-15`）；新表 `ops_sla_rule` `:171-188`、`ops_sla_instance` `:190-215`、`ops_sla_event` `:217-227`；种子 7 条规则（`:280-290`，全部 `enabled=false`、`decision_status='PENDING_BUSINESS_DECISION'`、`duration_seconds IS NULL`——不臆造时限，实测 `7|7`）。
- RLS：`ops_sla_rule` `:236-249`（读 `USING(true)` + 平台双 GUC 写）；`ops_sla_instance` `:251-262`（租户 OR 平台双 GUC）；`ops_sla_event` `:264-277`（SELECT 与 INSERT 各一条，同双分支）——全部 ENABLE+FORCE。实测：`ops_sla_rule|rls=true|force=true|policies=2` 等。
- 权限：rule `S/I/U`；instance `S/I/U`；event `S/I`；均无 DELETE `:249,262,277`。
- 函数（全部 SECURITY DEFINER、`search_path=pg_catalog, public`、PUBLIC revoked、gcos_app granted）：`gcos_ops_outbox_claim_v2` `:20-54`、`complete_v2` `:57-89`、`fail_v2` `:93-136`、`replay(CHAR(26))` `:139-167`。实测 4 个全部 `secdef=true|cfg=search_path=pg_catalog, public|public_exec=false|app_exec=true`。
- **缺陷（未改，交 0061 处理）**：`complete_v2` / `fail_v2` 仅以 `lease_owner` 做栅栏 `:70-72`、`:111-113`，不校验 `generation` 与 `lease_until_ms`；`replay` `:139-164` 没有任何平台授权校验且 gcos_app 可直接 EXECUTE。审计脚本断言 `complete_v2` 与 `fail_v2` 的 `prosrc` 均不含 `generation`（实测 2 个）。0061 已对三者回收 gcos_app EXECUTE 并提供 v3。

### 3.4 0059_phase_file_security

- 文件 88 行 / 4234B。`file_object` 加 4 列 `:13-16`（detected_mime / extension / scan_attempts / quarantine_reason）；新表 `file_security_event` `:18-28`（append-only；event_type CHECK 含 `DOWNLOAD_DENIED`）；2 个索引 `:29-32`。
- RLS `:37-50`：ENABLE+FORCE；SELECT 与 INSERT 策略均为 `tenant_id = gcos_tenant_id()` OR 平台双 GUC；`GRANT SELECT, INSERT` only。实测 `file_security_event|true|true|false|false`。
- 函数 `gcos_file_scan_claim(p_owner TEXT, p_limit INT)` `:54-86`：SECURITY DEFINER，owner `migadmin`（超级用户），`search_path=pg_catalog, public`，PUBLIC revoked，gcos_app granted；`FOR UPDATE SKIP LOCKED` 批量领取待扫描文件。实测与预期一致。
- 备注：owner 为超级用户是 0058/0059/0061/0063 这批 `migadmin` 执行迁移所建函数的共同事实（D-001 证据中如实列出：`owner=migadmin|count=16`），与 0015 起的专用 definer 角色风格不同，建议在 D-001 中统一收口。

### 3.5 0060_phase_media_native_core

- 文件 617 行 / 31661B。15 张新表（`media_channel_provider` 全局只读种子 3 行 `:111-118`；14 张租户表）；无函数、无触发器、无 SECURITY DEFINER `:49`（实测函数数 0）。
- RLS `:518-556`：对 14 张租户表循环 `ENABLE + FORCE ROW LEVEL SECURITY` 并建 `<table>_tenant_platform_isolation`（`tenant_id = gcos_tenant_id()` OR 平台双 GUC）；provider 表 `:120-127` 为 `FOR SELECT USING (true)`。实测 15/15 FORCE。
- 权限 `:558-615`：provider 仅 `SELECT`；可变表 `S/I/U`；`media_traffic_event`、`media_lead_activity`、`media_attribution_touch` 仅 `S/I`；防御性 `REVOKE DELETE, TRUNCATE`；实测「任何 `media_%` 表 gcos_app 有 DELETE 的个数 = 0」。
- 逻辑引用：`media_asset_version.file_id` 无 FK（`:50-55, 214-215`）；`media_asset.cover_file_id` 无 FK；订单归因 `order_no` 无 FK。
- **P0 缺陷（未改文件，见 §4.1）**：`:246` 的 `destination_path` CHECK。

---

## 4. 缺陷清单（冻结文件中的既有缺陷——只登记，不改 0001–0060）

### 4.1 【P0·真实缺陷·已由 0063 修复】`0060:246` `media_tracking_link.destination_path` CHECK 正则超出 ARE 重复上限

- 位置：`infrastructure/db/0060_phase_media_native_core.sql:246`
  ```sql
  destination_path  TEXT NOT NULL CHECK (destination_path ~ '^/[^/].{0,298}$' OR destination_path = '/'),
  ```
- 根因：PostgreSQL 正则（ARE）的重复计数上限为 255（DUPMAX），`{0,298}` 中的 298 超限。**该约束在求值时报错**，而不是「不匹配」。
- 报错原文（隔离库 L1 实测，gcos_app/超级用户均相同）：
  ```
  ERROR:  invalid regular expression: invalid repetition count(s)
  ```
- 影响面：在 0060 状态下，**对 `media_tracking_link` 的任何 INSERT 都会失败**（约束对每行求值即报错），追踪链接创建功能完全不可用；UPDATE 已存在行同样受影响（本次审计时表为空，故 INSERT 即触发）。不是安全放宽，而是功能完全阻断。
- 修复位置：`infrastructure/db/0063_phase_media_distribution_reliability.sql:158-196`（同约束名 `media_tracking_link_destination_path_check`）：
  ```sql
  CHECK (destination_path = '/' OR (
    destination_path ~ '^/[A-Za-z0-9._~/%+-]*$' AND destination_path !~ '^//' AND destination_path !~ '\.\.'))
  ```
  与 `apps/api/src/media/media.dto.ts:80` 的 `DESTINATION_PATH_RE`（`^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$`）等价：站点相对路径、禁 scheme、禁前导 `//`、禁 `..`、`'/'` 自身放行。实测：`/p/1` 通过；`//evil.example`、`/a/../b`、`https://evil.example/x` 均被拒绝（`next_0061_0064_db_verify.log`）。
- **0063 Down 的说明（必须显式声明）**：`0063…down.sql` 为保持 Down 保真，会把该约束逐字恢复为 0060 原定义，并加 `NOT VALID`（因为原表达式无法被求值，`ADD CONSTRAINT` 扫描既有行必然报错）。**0063 Down 恢复出来的 0060 原定义本身是坏的，真实回滚目标不应重新启用它**；如需回滚到 0060 之后的可用状态，必须保留 0063 的修复约束（或单独出一个只含该修复的迁移）。
- 同类扫描（任务要求）：对 `infrastructure/db/0001..0060` 全部 `~ '…'` 正则做 `{m}` / `{m,n}` 解析扫描 + `SIMILAR TO` 检索：
  - 超出 255 的：**仅 `0060:246` 一处**；
  - 合法上限内的：`0050_phase32_feature_flag.sql:78` `^[a-z0-9_.:-]{1,128}$`；
  - `SIMILAR TO`：无命中；
  - 其余命中只在 0063（修复定义与 Down 保真恢复）。

### 4.2 【P1·已由 0061 处理】0058 v2 出箱函数的栅栏与授权缺口

- `complete_v2`/`fail_v2` 只校验 `lease_owner`（`0058:70-72`、`:111-113`），不校验 `generation` 与 `lease_until_ms`；`replay(CHAR(26))`（`0058:139-164`）无平台授权校验且 gcos_app 直接可执行。
- 0061 处置：新增 v3 函数（claim/renew/complete/fail/dead_letter/replay，完整 CAS + 在函数内校验平台双 GUC），并从 gcos_app 回收 `complete_v2` / `fail_v2` / `replay` 的 EXECUTE（`0061:…`，实测 `gcos_app=false`）；`claim_v2` 与 0031 的 `claim`/`mark` 保持原授权未动。0058 文件本身未改。

### 4.3 【P2·设计事实，非缺陷】0057 Down 回到 0050 权限回归态

- 0057 Down 逐字恢复 0050 函数体（0007 四角色 + SRE），因此 0057 Down 之后平台角色重新丢失 refund/ledger/risk/legal-hold 等 8 位。属 Down 设计语义，需在回滚手册中注明（见 DESIGN_NOTES §5）。

---

## 5. 共享对象 / 外键 / 索引观察

- 0056 的 `gcos_order_access_resolve` 是本批唯一 owner 非 migadmin 的 definer 函数（`gcos_platform_definer_rls`，BYPASSRLS）；0058/0059 新函数 owner 均为 `migadmin`（超级用户）。
- 0058/0059/0060 新建表主键均为 `id`；0058 的 SLA 三表彼此外键（`ops_sla_instance.rule_id → ops_sla_rule(id)`、`ops_sla_event.instance_id → ops_sla_instance(id)`）；0060 的 14 张租户表多数外键 `tenant_id → tenant(id)`，`media_asset_version.asset_id → media_asset(id)`、`media_distribution.asset_id/channel_account_id/campaign_id` 外键，`media_distribution_attempt.distribution_id → media_distribution(id)` 并有 `UNIQUE(distribution_id, attempt_no)`；`file_id` / `order_no` / `cover_file_id` 为文档化的逻辑引用。
- 索引：0058 新增 `ops_outbox_due_v2_idx`；0059 新增 2 个 `file_security_event_*_idx`；0060 共 25 个 `media_*_idx`（含唯一部分索引 `media_channel_account_external_uq`、`media_growth_insight_live_uq`、`media_attribution_touch_first_uq`）。
- Down 清理实测：每个 Migration Down 后 ACL 快照 diff=0，且 ReUp 快照与首次 Up diff=0；无跨 Migration 残留对象。

---

## 6. 结论

- 0056–0060 的 **Up / 幂等二次 Up / Down / ACL 精确恢复 / ReUp** 在隔离 PG16 上全部通过（ACL diff 均为 0），RLS/FORCE RLS 与最小权限授予与文件声明一致。
- 发现 1 个 **P0 真实缺陷**（0060:246 正则超限导致 `media_tracking_link` 完全不可写）→ 由 0063 同名修复；1 个 **P1 缺陷**（0058 v2 栅栏/授权）→ 由 0061 取代并回收授权；1 个 **P2 回滚语义**（0057 Down 回权限回归态）。
- 本审计未修改任何 0001–0060 文件，未修改权威 Ledger，未执行生产 Migration。
