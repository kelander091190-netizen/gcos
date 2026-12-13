# Migration 0043 / 0044 / 0046 执行条件审查（只读）

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
审查角色：`db-auditor`
日期：2026-12-13
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 0. 状态分层与边界（不得混同）

| 层级 | 含义 | 本次审查是否达到 |
|---|---|---|
| L1 SQL 审查授权 | 仅允许阅读/审查 SQL 与相关代码，不含执行许可 | **达到**（本次任务明确为严格只读） |
| L2 静态检查 | 文件存在、哈希重算、Up/Down 逐行审查、测试断言核对 | **达到**（0043/0044）；0046 不适用 |
| L3 隔离 DB 执行 | 在隔离 PG16 真实执行 Up/Down 并有日志/结构证据 | **未由本次审查执行**；仅核对了历史遗留结构证据（见各节） |
| L4 生产执行 / 在线 cutover | 生产库执行、模式切换、数据迁移 | **未授权、未执行、无证据** |

补充五态口径：`文件存在` / `已代码审查` / `已静态检查` / `已在隔离 DB 执行` / `已在生产执行`。历史结构证据只能支撑“已在隔离 DB 执行（特定库）”，不能提升为 L4。

严格边界：未修改源码/Migration/配置/数据库；未执行任何 UP/DOWN；未切换 `FULFILLMENT_PERSISTENCE_MODE` / `SUBSCRIPTION_PERSISTENCE_MODE` / `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE`；未更新 `I:/GCOS/CURRENT`；未 commit/push。数据库核查仅用 `SELECT`、`to_regclass`、`pg_catalog` 只读查询。

本地独有证据提示：`docs/internal-readiness/phase31/*.md` 与本报告只存在于本地，`git ls-tree -r --name-only HEAD` 中无 `phase31` 路径（HEAD=`2c65f7bc41d21551c1d9fe04b79ce10f044dd532`，GitHub main 不含这些文件）。

---

## 1. Migration 0043 — `0043_phase20_core_persistence_and_buyer_commerce`

### 1.1 文件与哈希
- Up：`infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql`，SHA-256 `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`（与 `docs/unified-implementation/SOURCE_BASELINE.md:25`、覆盖率 CSV 一致）。
- Down：`.../0043_phase20_core_persistence_and_buyer_commerce.down.sql`，SHA-256 `65df65ef76e4b7871b5887f484d58158679efb39a5ba1ea8e7b4b603d8c8c53d`。
- 文件存在：**YES**；已代码审查：**YES**；已静态检查：**YES**；本次审查执行：**NO**。

### 1.2 Up / Down SQL 摘要
- Up 新增四表：`service_profile`(:9-18)、`service_order`(:20-35)、`service_order_event`(:37-52)、`merchant_entity_binding`(:89-102)；三索引(:54-59,104-105)。
- RLS：前三表 `ENABLE + FORCE`(:61-66)、`merchant_entity_binding` `ENABLE + FORCE`(:107-108)；四条 `*_isolation` policy 使用 `NULLIF(current_setting('app.tenant_id',true),'')::CHARACTER(26)`(:68-81,109-112)。
- 授权：前三表 `SELECT/INSERT/UPDATE`，事件表仅 `SELECT/INSERT`(:83-86)；绑定表 `SELECT/INSERT/UPDATE/DELETE`(:114-115)——注意 DELETE 与项目其他 append-only 约定不一致。
- 两个 DEFINER buyer 只读函数：`gcos_buyer_order_resolve_internal`(:118-163)、`gcos_buyer_fulfillment_view`(:166-236)，均 `OWNER TO gcos_s1_owner`、对 PUBLIC/gcos_test_app REVOKE、仅 GRANT gcos_app，且 `SET search_path = pg_catalog, public, pg_temp`。
- Down（13 行）：先 DROP 两个函数，再 DROP `merchant_entity_binding`、`service_order_event`、`service_order`、`service_profile`；顺序正确（函数依赖表），不含冻结对象。

### 1.3 对象变化 / 数据 / 默认值 / 兼容性
- 约束：`service_profile_id_tenant_uq`(:17)、`service_order_id_tenant_uq`/`service_order_tenant_order_uq`/`service_order_profile_fk`(:31-35)、`service_order_event_id_tenant_uq`/复合 FK(:49-52)、`merchant_entity_binding_id_tenant_uq`/`merchant_entity_binding_tenant_uq`(:98-99)/FK 指向 `identity_entity(tenant_id,id)`(:100-102)。
- 默认值：`service_profile.internal_only BOOLEAN NOT NULL DEFAULT TRUE CHECK(internal_only)`(:14)，时间戳默认 `now()`；`merchant_entity_binding.source DEFAULT 'INTERNAL_SIMULATION'` 且 CHECK 只允许该值(:94-95)；`state/status` 类字段均无默认且 NOT NULL。
- 数据回填/删除：**无**；Up 不含 INSERT/UPDATE/DELETE/ALTER TABLE，不改写任何既有行。Down DROP 表会丢失全部本次数据。
- 锁与长事务风险：CREATE TABLE IF NOT EXISTS + 新索引/新 FK，只在 BEGIN/COMMIT 内对被引用的 `tenant`、`identity_entity`、`service_order` 取弱锁，无表重写、无回填循环；Down 的 DROP TABLE 对四张新表取 ACCESS EXCLUSIVE，若表已有数据则不可在线回滚。
- 回滚风险：**中高**——Down 是纯 DROP，函数与四表数据不可恢复；`gcos_s1_owner` 角色不会被 Down 删除（符合约定），但函数 owner 变更需单独确认。

### 1.4 依赖与代码兼容性
- 静态依赖：`tenant`(0001)、`customer_order`/`delivery_entitlement`(0006)、`guest_order_trust_anchor`(0020)、`refund_request`(0025)、`identity_entity`(0028)、角色 `gcos_s1_owner`(0013)。
- 实测隔离库 `gcos_full_mig_verify_008`：上述表与角色均存在，角色均 `rolsuper=f, rolbypassrls=f`；但四张 0043 表在全部 32 个隔离库中均不存在（容器 `gcos-mvp05-s2-pg16-test` 逐库扫描 + `gcos-migverify-pg16`）。
- 业务代码：`FULFILLMENT_PERSISTENCE_MODE` 与 `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE` 默认均为 `memory`（`apps/api/src/fulfillment/fulfillment-persistence-mode.ts:5,17-20`、`apps/api/src/identity/merchant-entity-binding-persistence-mode.ts:5,19-22`），`postgres` 模式声称以 0043 表为准但“未被 cutover”。测试 `apps/api/src/buyer/phase20-buyer-services.test.ts:180` 仍期望 `BLOCKED_MIGRATION_0043`；`apps/api/src/db/test-db.config.ts:49` 明确验证库为“0001..0042 + 0045, minus 0043/0044”。
- 相关测试：`phase20-buyer-services.test.ts`、`apps/api/src/phase20-persistence.test.ts`、`apps/api/src/buyer/buyer-order-resolver.service.ts`、`apps/api/src/buyer/buyer-fulfillment.service.ts`、`postgres-fulfillment.repository.ts`、`postgres-merchant-entity-binding.ts`。

### 1.5 状态判定与结论
- 文件存在 **YES** / 已代码审查 **YES** / 已静态检查 **YES** / 已在隔离 DB 执行 **NO（所有已检隔离库）** / 已在生产执行 **NO EVIDENCE**。
- 结论：**`BLOCKED`**。原因：上游 0028/0042 未登记权威账本且 0043 自身未登记；从未在任何隔离库真实执行；DEFINER 函数 owner/权限与 buyer 门禁尚未经过隔离执行验证；运行模式默认 memory，切 postgres 属在线 cutover，未授权。

---

## 2. Migration 0044 — `0044_subscription_usage_and_incident`

### 2.1 文件与哈希
- Up：`infrastructure/db/0044_subscription_usage_and_incident.sql`（7728 bytes），SHA-256 `a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24`。
- Down：`.../0044_subscription_usage_and_incident.down.sql`（541 bytes），SHA-256 `cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb`。
- 文件存在 **YES** / 已代码审查 **YES** / 已静态检查 **YES**；本次审查未执行。

### 2.2 Up / Down SQL 摘要
- Up 新增五表：`merchant_subscription`(:23-41)、`merchant_subscription_event`(:43-57)、`usage_event`(:63-72)、`ops_incident`(:78-88)、`ops_incident_event`(:90-99)；索引 :59-60,74-75,101-104。
- RLS：仅前三表 `ENABLE + FORCE`(:107-112)，三条 `*_isolation` policy 使用与 0043 相同的 `NULLIF(...)::CHARACTER(26)` 谓词(:114-128)；`ops_incident`/`ops_incident_event` 刻意无 RLS（平台全局）。
- 授权：先 `REVOKE ALL ... FROM PUBLIC, gcos_test_app`(:132-137)，再 `gcos_app`：`merchant_subscription`、`ops_incident` 为 SELECT/INSERT/UPDATE，三个事件/计量表为 SELECT/INSERT(:139-143)。无 UPDATE/DELETE 于事件表。
- Down（17 行）：严格逆序 DROP `ops_incident_event`→`ops_incident`→`usage_event`→`merchant_subscription_event`→`merchant_subscription`，无其他对象引用。

### 2.3 对象变化 / 数据 / 默认值 / 兼容性
- 约束：订阅唯一 `merchant_subscription_tenant_uq`(:39) + `id_tenant_uq`(:38) + `expiry_ck`(:40)；事件复合 FK(:55-57)；`usage_event_tenant_event_uq`(:71) 保证 `(tenant_id,event_id)` 幂等；severity/state/event/metric 等 CHECK 均内置。
- 默认值：`features DEFAULT '[]'::jsonb`、`entitlements DEFAULT '[]'::jsonb`、`usage_limits DEFAULT '{}'::jsonb`(:28-30)；`allow_pause DEFAULT TRUE`、`allow_downgrade DEFAULT FALSE`(:31-32)；时间戳 `now()`；`state`、`plan_id`、`quantity` 等无默认且 NOT NULL。
- 数据回填/删除：**无**；Up 不含 DML 回填，Down DROP 五表会丢失全部数据。
- 锁与长事务风险：纯建表/建索引/建约束，无既有表 ALTER、无回填；风险集中在 Down 的 ACCESS EXCLUSIVE 与数据不可恢复。
- 兼容性：`apps/api/src/unified/unified-persistence-mode.ts:5,9,20-24` 中 `SUBSCRIPTION_PERSISTENCE_MODE` 默认 `memory`，`postgres` 为 fail-closed 的新权威路径；`docs/dual-admin-acceptance/02_双后台页面与API映射.md:42-44` 记录 `/platform/incidents`、`/dashboard/settings/subscription` 因缺表 BLOCKED。静态测试 `apps/api/src/unified/unified-persistence.test.ts:336-362` 断言五表、恰好 3 处 FORCE RLS、REVOKE 与 Down 的 DROP 顺序。
- 依赖：仅 `public.tenant`（0001）与 `gcos_app`；测试 `:353-354` 断言 Up 不含 `0043_phase20` 或 `0028_`，即与 0043/0028 无代码依赖。

### 2.4 隔离执行证据（历史遗留，非本次执行）
- 容器 `gcos-mvp05-s2-pg16-test` / 数据库 `gcos_phase8_e2e_pg16_rt_001`：五表全部存在；`merchant_subscription`、`merchant_subscription_event`、`usage_event` 的 `relrowsecurity=t, relforcerowsecurity=t` 且三条 isolation policy 存在；`ops_incident*` 无 RLS。**该库 registry 56 行/28 ID（最大 0026），0044 在 registry/current/applied/attempt/baseline 均为 0 行。**
- 容器 `gcos-migverify-pg16` / 数据库 `gcos_full_mig_verify_008`：五表全部不存在，且无账本表。
- 生产执行：**NO EVIDENCE**（本次未连接任何生产库）。

### 2.5 状态判定与结论
- 文件存在 **YES** / 已代码审查 **YES** / 已静态检查 **YES** / 已在隔离 DB 执行 **PARTIAL（仅 gcos_phase8_e2e_pg16_rt_001）** / 已在生产执行 **NO EVIDENCE**。
- 结论：**`NOT_READY`**。文件本身质量可用，但执行条件未闭合：账本未登记（见 `01_MIGRATION_0044_LEDGER_REVIEW.md` 的 `REGISTER_REQUIRED_AFTER_EXECUTION_VERIFICATION`）；不同隔离库状态分叉；尚无目标库与是否补登/重建的裁决；无执行授权。
- 前置条件：① 逐库执行状态核验与目标库裁决；② 新控制文件版本 + 哈希重算 + 验证器硬编码修复；③ 独立执行审批；④ 备份/恢复点；⑤ 明确 `SUBSCRIPTION_PERSISTENCE_MODE` 不从 memory 切换（本次任务禁止切模式）。
- 隔离测试要求（将来授权后）：目标库执行 Up → 校验五表/三 FORCE RLS/三 policy/约束/权限 → 验证 `ops_incident*` 无 RLS 且 gcos_app 权限边界 → 执行 Down → 验证五表消失且冻结对象零变化 → 全程 attempt/ledger 留痕；不得在 `gcos_phase8_e2e_pg16_rt_001` 重复执行 Up。
- 回滚要求：Down 为 DROP TABLE，执行前必须备份并确认表内数据可丢弃；回滚后订阅/用量/事故数据不可恢复。

---

## 3. Migration 0046 — **NOT_FOUND**

- `Glob **/*0046*`（`infrastructure/` 范围）返回 0 条；`infrastructure/db/` 目录清单无 0046 文件；`docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md:28` 仅**提议** `0046_phase31_merchant_invitation`，`01_PHASE31_STATUS.md:24` 明确“新 Migration 0046+：未创建、未执行”。
- Up/Down SQL 摘要：**NOT_APPLICABLE（文件不存在，禁止臆造）**。
- SHA-256：**NOT_APPLICABLE**。对象变化（表/字段/索引/约束/FK/RLS/FORCE RLS/POLICY）：**NONE / NOT_APPLICABLE**。数据回填或删除、默认值、兼容性、锁与长事务风险、回滚风险、依赖 Migration、业务代码兼容性、相关测试：**均 NOT_APPLICABLE**。
- 状态：文件存在 **NO** / 已代码审查 **NO** / 已静态检查 **NO** / 已在隔离 DB 执行 **NO** / 已在生产执行 **NO**。
- 结论：**`BLOCKED`（FILE_NOT_FOUND）**。若 Phase31 确需邀请持久化，必须先经架构冻结与独立审批创建 0046（含 Up/Down、FORCE RLS、append-only 事件表、最小授权），再走与 0043/0044 相同的四层验证；本次审查不得把它当作已存在对象。

---

## 4. 汇总判定表

| Migration | 文件 | 哈希 | Up/Down 审查 | 隔离执行证据 | 生产执行 | 结论 |
|---|---|---|---|---|---|---|
| 0043 | EXISTS | `fec919d2…` | YES | NO（所有已检隔离库） | NO EVIDENCE | `BLOCKED` |
| 0044 | EXISTS | `a4424bc…` | YES | PARTIAL（仅 `gcos_phase8_e2e_pg16_rt_001`） | NO EVIDENCE | `NOT_READY` |
| 0046 | **NOT_FOUND** | N/A | N/A | NO | NO | `BLOCKED`（FILE_NOT_FOUND） |

## 5. 证据缺口

- 未取得任何生产库只读目录证据；不得从隔离库结构推断生产状态。
- 未取得 0043/0044 的历史执行日志、操作者、备份/恢复点；0044 的执行只能由对象结构推断。
- 未取得 0044 在 `gcos_phase8_e2e_pg16_rt_001` 的执行时间、attempt/evidence 记录（账本无行）。
- 未取得 0023–0045 的正式账本登记裁决；权威 registry 仍止于 0001–0022。
- 两个验证器的“文件哈希 48/48 一致”均为硬编码 `True`，0043/0044 的哈希仅由本次独立重算与旧覆盖率 CSV 交叉确认。
