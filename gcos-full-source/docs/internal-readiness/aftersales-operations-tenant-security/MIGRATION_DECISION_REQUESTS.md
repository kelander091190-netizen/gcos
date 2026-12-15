# MIGRATION_DECISION_REQUESTS — DB-ISO-01 新 Migration 授权决策请求
## GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001（P0）

- 性质：**只提请求**。所有 DR 状态 `PENDING / NOT APPROVED / NOT EXECUTED`；不得写成已批准或已执行。
- 前置权威核查（本轮实测 L2 + SHA L1）：
  - `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:5/12-14/81`：SUCCESSOR_V2_AUTHORITATIVE；控制源 `postgres_migration_ledger_control_v2.sql` SHA `a1ee16ca…09c62c2`；**PHASE B: NOT AUTHORIZED**。
  - `docs/MIGRATION_EXECUTION_LEDGER_V2.md`：seed 仅 0001–0022（24 行）。
  - 本轮 `grep '005[4-9]'` 命中仅为 SHA 串内数字（`…0054…`），非 migration_id；0054/0055 物理文件存在但**未注册账本**。
- **硬约束**：0054 以后不得按文件名推定编号可用；新增账号需显式 DR + 授权 + expected_sha256 固定 + 账本注册裁决；本轮不执行任何 Migration Up/Down/ReUp，不改冻结 `infrastructure/db/*.sql`，不改权威账本，不连生产。

---

## DR-MIG-01 — order_access RLS 修复 Migration（含 definer 解析函数）

- 状态：`PENDING / NOT APPROVED`
- 请求内容：新增一条追加 Migration（编号由账本权威流程裁定，候选 0056+，**未授权前不占用**），对 `public.order_access` 启用 ENABLE+FORCE RLS，租户策略 `tenant_id=gcos_tenant_id()`；新增 `SECURITY DEFINER gcos_order_access_resolve(p_order_no,p_token_hash)` 供未认证买家按 token_hash 解析（仅返回 tenant_id/order_id）；`REVOKE UPDATE,DELETE ON order_access FROM gcos_app`。
- 现状证据：`order_access` rls=f/f、gcos_app S/I/U/D=t/t/t/t、跨租户读 2 行 + UPDATE 1 行实测（`evidence/db/probe_01_tenant_isolation.out`）；`order.service.ts:586` 无 GUC 直查；`order.service.ts:118-124` 信任模型依赖 non-RLS。
- 影响范围：买家未认证订单查询路径、payment-intake mock bridge、buyer-order service、所有 order_access 写点。
- 前置条件：DR-MIG-04（编号/账本裁决）先决；应用侧解析入口改造方案批准；冻结三文件哈希不变。
- 若批准的验证计划：Up/Down/ReUp 隔离 PG16；NEG-01/01b 归零；definer 解析自身订单成功、跨租户 token 失败；无 GUC fail-closed 0 行；token_hash 哈希/PK 不变。
- 若未批准（当前行为）：order_access 保持无 RLS + 应用层 WHERE；跨租户泄漏仍存在（已实测），如实标注未修复，不计 PASS。

## DR-MIG-02 — ops_dispute / ops_dispute_evidence RLS 修复 Migration

- 状态：`PENDING / NOT APPROVED`
- 请求内容：追加 Migration 对 `ops_dispute`（ENABLE+FORCE，tenant 分支 + platform NULL 分支 + no-GUC fail-closed）、`ops_dispute_evidence`（ENABLE+FORCE，经父争议或新增 tenant_id + author_scope 分支）启用 RLS；权限收敛为 gcos_app 仅 SELECT/INSERT（dispute 保留 UPDATE）。
- 现状证据：两表 rls=f/f、gcos_app 广泛权限、跨租户读各 1 行实测（`probe_01...out`）；0032:182 COMMENT（buyer NULL tenant / merchant tenant）；`postgres-ops-repositories.ts:163/179-239`、`postgres-ops-read.store.ts:190-220/314`、`postgres-ops-store.ts:209-266` 应用层 WHERE。
- 影响范围：buyer/platform dispute controller、结算中心争议读、ops atomic 同事务路径、平台快照。
- 前置条件：DR-MIG-04 先决；归属判定（§2 设计文档）经业务确认；buyer 分支 principal 口径确认。
- 若批准的验证计划：Up/Down/ReUp；tenant A 读 B dispute/evidence=0；platform 双 GUC 可见 buyer 行；no-GUC=0；appendEvidence 同事务回滚无残留；平台快照带 GUC 正常。
- 若未批准（当前行为）：保持无 RLS + 应用层过滤；跨租户泄漏仍存在（已实测），不计 PASS。

## DR-MIG-03 — gcos_app 权限 REVOKE 与 definer 函数新增

- 状态：`PENDING / NOT APPROVED`
- 请求内容：随 DR-MIG-01/02 一并 `REVOKE UPDATE,DELETE ON order_access FROM gcos_app`；新增 1 个 SECURITY DEFINER 解析函数（order_access）；评估是否为 ops_dispute 增补 definer 受控写入通道。
- 现状证据：gcos_app order_access D/I/S/U 全开（L1），实测跨租户 UPDATE 1 行成功。
- 影响范围：所有以 gcos_app 直连写 order_access 的代码路径（order.service / buyer-checkout / buyer-order / mock-payment-bridge）。
- 前置条件：DR-MIG-01/02；冻结 owner hardening（0015）口径一致。
- 若未批准（当前行为）：保留现状权限；泄漏面不收敛。

## DR-MIG-04 — 迁移编号与权威账本注册裁决（** blocking 前置**）

- 状态：`PENDING / NOT APPROVED`
- 请求内容：由权威流程裁定 DR-MIG-01/02/03 所需新 Migration 的**正式编号**（不得按 0056 推定）、expected_sha256、是否纳入 V2 registry、`Phase B` 是否授权、生产执行窗口。
- 现状证据：V2 seed 仅 0001–0022；Phase B NOT AUTHORIZED；0054/0055 文件存在但未注册（grep 命中为 SHA 数字非 ID）。
- 影响范围：Ledger 权威状态、上述全部 DR 的可实施性。
- 前置条件：创始人书面批准；冻结边界哈希复核。
- 若批准：先隔离 Up/Down/ReUp + 负向全绿，再注册账本，生产执行另案审批。
- 若未批准（当前行为）：三表保持现状（无 RLS、泄漏已实测）；所有 RLS 修复停在 BLOCKED_AUTH。

## DR-MIG-05 — 生产执行与切默认（不在本轮范围）

- 状态：`PENDING / NOT APPROVED`
- 请求内容：任何生产 Migration 执行、默认持久化模式切换（OPS/Fulfillment/postgres）、真实资金/Provider 接线。
- 当前行为：全部停止；本轮仅隔离 synthetic 探针，未连生产、未切默认。

## DR-MIG-06 — 0050 权限回归：`gcos_platform_role_permissions` 恢复 0026/0033 end-state（新增）

- 状态：`PENDING / NOT APPROVED / BLOCKED_AUTH`
- 触发：QA 隔离 PG16 实测发现新迁移回归。本条为**只读静态根因确认 + 决策请求**；未改任何 SQL（尤其未改 0050）、未执行任何 Migration、未改账本。
- 现状证据（L1 隔离库 + L2 源码，本轮实测）：
  - 涉及该函数的冻结文件共 9 个：`0007(.down)`、`0015`、`0026(.down)`、`0033(.down)`、`0050(.down)`、`postgres_security_acceptance.sql`；`0051–0055` **无**恢复语句（grep 仅上述文件命中）。
  - `0026_commercial_v1_operations.sql:353-380`：在 0007 四角色基础上扩展 6 个权限位——`platform:refund:read/decide/submit/resolve`、`platform:ledger:read`、`platform:risk:read`（OWNER/ADMIN 全 6；SUPPORT 得 refund:read/decide/submit + risk:read；VIEWER 得 refund:read + risk:read）；注释明确 refund:resolve = OWNER/ADMIN ONLY。
  - **`0033_phase9_legal_hold_permission.sql:13-42` 再次重定义该函数（静态复核结论：是）**：保留 0026 全部 6 位，并额外为 OWNER/ADMIN 增加 `platform:account:legal-hold`、`platform:account:recovery-approve` 两位（`:44` COMMENT）。Down（`:6-35`）恢复 0026 矩阵。
  - `0050_phase32_feature_flag.sql:47-70`：仅新增 enum 值 `PLATFORM_SRE` 与其分支（`platform:dashboard:read`+`platform:role:manage`）；但其 CASE 用 0007 四角色基线覆盖函数体，**丢弃 0026 的 6 位及 0033 的 2 位**。注释（`:43-45`）自述"Preserve 0007's four frozen role branches byte-for-byte"即根因——把 0007 当权威基线，而真正权威 end-state 是 0033（叠加 0050 的 SRE 分支）。`0050.down.sql:33-53` 恢复的同样是 0007 基线。
  - 隔离 `gcos_test`（57/57 UP）以 migadmin 只读查询 `gcos_platform_role_permissions` 实测：OWNER={dashboard,merchant,store,product,order,suspend,audit,role:manage}、ADMIN 同但无 role:manage、SUPPORT=5 位、VIEWER=4 位、SRE=2 位——**8 个权限位全部缺失**，与 0050 覆盖后状态一致。
- 影响范围：所有依赖 `platform:refund:resolve/decide/read/submit`、`platform:ledger:read`、`platform:risk:read`、`platform:account:legal-hold/recovery-approve` 的平台守卫——任务中心 assign/start/complete/cancel、平台退款 submit/决策、incident write、法律保留与 MFA 恢复审批——对任何真实平台角色均 403（QA 实测）。
- 可选方案：
  - A（保守，当前）：不改冻结 0050，保持现状（上述守卫 403），如实标注为迁移回归、不计 PASS。
  - B（本请求）：新增一条追加 Migration（编号由 DR-MIG-04 权威流程裁定，**不得按 0056 推定、不得改 0050 文件、不得改权威账本**），重定义该函数为 **0033 end-state（8+6+2 位全量）+ 0050 的 PLATFORM_SRE 分支**，并配 Down 恢复当前 0050 覆盖态。
- 前置条件：DR-MIG-04（编号/账本 Phase B 授权）先决；冻结三文件与 119 SQL 聚合哈希复核 MATCH（见 `FROZEN_SQL_HASH_CHECK.txt`）；不得用改 0050 历史文件的方式"修复"。
- 若批准的验证计划（隔离 PG16，非生产）：
  1) 新增 Migration Up/Down/ReUp；对 5 个角色逐一断言权限数组与"0033 + SRE"权威 end-state 完全相等（OWNER 16 位、ADMIN 15 位、SUPPORT 10 位、VIEWER 8 位、SRE 2 位）。
  2) 平台角色守卫正向：`platform:refund:resolve` 任务中心 assign/start/complete/cancel、退款 submit/决策、incident write 对 OWNER/ADMIN 放行；refund:resolve 对 SUPPORT/VIEWER 仍拒（0026 注释"OWNER/ADMIN ONLY"）。
  3) 法律保留/恢复审批位仅 OWNER/ADMIN 可得（0033 语义不因修复而放宽）。
  4) 0050 的 ADM-006 feature-flag 写权限（SRE 分支）不被回归破坏。
  5) Down 后回到 0050 当前态；ReUp 恢复 end-state；原始日志归档。
- 若未批准（当前 fail-closed 行为）：0050 保持覆盖态，8 个权限位继续缺失；相关平台守卫对真实角色 403；本回归**不能在现有授权内修复**（禁改冻结 0050、禁执行 Migration、禁改账本），只能停在 BLOCKED_AUTH 并等待 DR-MIG-06 批准。

---

## 纪律声明
- 所有 DR 均 `PENDING`，未获批准不得实施；不得按文件名推定编号可用。
- 本轮未执行任何 Migration、未改冻结迁移/权威账本、未连生产、未绕过 RLS、未改 Guard。
- 原始探针证据见 `evidence/db/`；跨租户结果为 gcos_app 非 superuser 实测，未伪造 PASS。
