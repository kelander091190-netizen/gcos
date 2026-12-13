# Phase31 数据层交付报告：0046–0049 Migration 与 RLS

**交付角色**：data-impl（GCOS Phase31 实施团队数据建模工程师）
**状态**：8 个 SQL 文件已创建（4 组 Up/Down）；**未执行到任何隔离库/生产库**。
**范围**：仅 `infrastructure/db/` 新增文件 + 本报告；未 git commit/push；未触碰 `I:\GCOS\CURRENT`。

## 1. 交付文件（绝对路径）

- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0046_phase31_merchant_invitation.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0046_phase31_merchant_invitation.down.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0047_phase31_merchant_rbac.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0047_phase31_merchant_rbac.down.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0048_phase31_ops_task.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0048_phase31_ops_task.down.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0049_phase31_merchant_operating_config.sql`
- `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db/0049_phase31_merchant_operating_config.down.sql`

全部 Up 为 `BEGIN; ... COMMIT;` 单事务、全部 `CREATE TABLE IF NOT EXISTS` 幂等；Down 严格逆序，先删触发器/策略/授权再删子表后删父表，可干净回滚（表内已有数据时 MySQL 式在线回滚不适用，但隔离 scratch 库可完整 DROP）。

## 2. 表、约束、RLS、GRANT 明细

### 0046 商户邀请（+ append-only 事件）
| 表 | 关键列 / 约束 | RLS | gcos_app 授权 |
|---|---|---|---|
| `merchant_invitation` | `id` PK；`tenant_id` FK→tenant；`email`；`role` TEXT CHECK（仅 `MERCHANT_STAFF`/`MERCHANT_FINANCE`，与 0001 `membership_role` 1:1，不新建枚举）；`inviter_id` FK→`app_user(id)`；`invitee_identity_ref` FK→`app_user(id)`（可空，待接受时填充）；`token_hash CHAR(64)` 十六进 SHA-256 + **UNIQUE**（明文 token 永不落库）；`status` CHECK IN (`PENDING`,`ACCEPTED`,`REVOKED`,`EXPIRED`,`CANCELLED`)；`expires_at > created_at`；UNIQUE(`tenant_id`,`id`) | ENABLE+FORCE；`merchant_invitation_tenant_isolation`，`tenant_id = public.gcos_tenant_id()`（USING/WITH CHECK） | `SELECT, INSERT, UPDATE`；无 `DELETE` |
| `merchant_invitation_event` | `id` PK；`tenant_id` FK→tenant；`invitation_id`；`event` CHECK (`CREATE`/`RESEND`/`ACCEPT`/`REVOKE`/`EXPIRE`/`CANCEL`)；`from_status`/`to_status`；`actor_ref` FK→`app_user(id)`；`occurred_at`；复合 FK (`tenant_id`,`invitation_id`)→邀请表；`BEFORE UPDATE OR DELETE` 触发器 `public.gcos_phase1_append_only_guard()`（0030） | ENABLE+FORCE；`merchant_invitation_event_tenant_isolation` | **仅 `SELECT, INSERT`** |

### 0047 商户细粒度 RBAC（三表）
| 表 | 关键列 / 约束 | RLS | gcos_app 授权 |
|---|---|---|---|
| `merchant_role` | `id` PK；`tenant_id` FK；`role_key` CHECK（三个 0001 权威值 + 允许新增大写自定义 key，**不 CREATE/ALTER TYPE**）；`display_name`/`description`/`is_system`；`UNIQUE(tenant_id, role_key)` | ENABLE+FORCE；`merchant_role_tenant_isolation` | `SELECT, INSERT, UPDATE` |
| `merchant_permission` | `id` PK；`tenant_id` FK；`permission_key ~ '^[a-z][a-z0-9_.:-]{1,63}$'`；`UNIQUE(tenant_id, permission_key)`。仅能力字符串，无金额字段 | ENABLE+FORCE；`merchant_permission_tenant_isolation` | `SELECT, INSERT, UPDATE` |
| `merchant_role_permission` | PK (`tenant_id`,`role_id`,`permission_id`)；两条复合 FK 绑定同 tenant 的 role/permission，结构上杜绝跨租户连线 | ENABLE+FORCE；`merchant_role_permission_tenant_isolation` | `SELECT, INSERT, DELETE`（仅用于撤销映射） |

`membership.role`（0001 `membership_role` 枚举）保持冻结权威；本迁移只增表不增改枚举含义。

### 0048 运营任务
| 表 | 关键列 / 约束 | RLS | gcos_app 授权 |
|---|---|---|---|
| `ops_task` | `id` PK；`tenant_id` 可空且受 `scope` 分支 CHECK 约束（`TENANT`⇒非空，`PLATFORM`⇒NULL）；`task_type`/`title`/`state`（`OPEN`/`ASSIGNED`/`IN_PROGRESS`/`DONE`/`CANCELLED`）/优先级；`created_by_ref`/`assignee_ref` FK→`app_user(id)`；`payload JSONB` object；`UNIQUE(id, scope)` | ENABLE+FORCE；`ops_task_scope_isolation`：TENANT 分支 `tenant_id = public.gcos_tenant_id()`；PLATFORM 分支要求同时具备 `app.platform_ops_scope='1'` 与 `app.platform_actor_id` 非空（fail-closed，仿 0028 平台复核模式） | `SELECT, INSERT, UPDATE` |
| `ops_task_event` | `id` PK；镜像 `scope`/`tenant_id` + 同一 scope 约束；`event` (`CREATE`/`ASSIGN`/`UNASSIGN`/`START`/`COMPLETE`/`CANCEL`/`COMMENT`)；`from_state`/`to_state`；`actor_ref` FK→`app_user(id)`；复合 FK (`task_id`,`scope`)→`ops_task`；append-only 守卫触发器 | ENABLE+FORCE；`ops_task_event_scope_isolation` 同上分支 | **仅 `SELECT, INSERT`** |

显式声明：`ops_task` **不复用**冻结 0023 支付域 `worker_task`（`RECOVER_UNKNOWN`/`FULFILLMENT`、`PENDING/IN_PROGRESS/DONE`、lease/generation/idempotency 语义），不含任何支付/退款/账本/金额字段。

### 0049 商户经营配置
`merchant_operating_config`：`tenant_id CHAR(26) PRIMARY KEY FK→tenant`；`config JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(config)='object')`；`version BIGINT NOT NULL DEFAULT 1 CHECK (version>=1)`（应用层乐观锁：`WHERE tenant_id=$3 AND version=$expected`，更新时 `version=version+1`，校验影响行数；无触发器隐式改号）；`updated_by CHAR(26) NOT NULL FK→app_user(id)`；`updated_at`/`created_at`。ENABLE+FORCE RLS `merchant_operating_config_tenant_isolation`；GRANT `SELECT, INSERT, UPDATE`（无 DELETE）。

## 3. 合规声明与验证状态

- **IDENTITY_ENTITY_ALIGNMENT_POLICY_001**：在 docs 下按策略 ID 与“身份模块归属/对齐”关键词 grep 未发现同名策略正文文件；已以仓库权威事实核对策略实质——`infrastructure/db/0028_identity_persistence.sql:53` 的 `identity_entity` 归属 Identity 域，`0001_auth_tenant.sql:24,63` 的 `app_user`/`membership` 为既有身份主键与成员权威。本批 8 个 SQL **未创建任何 identity_account / identity_entity 或等价身份表**，所有身份列均引用既有 `app_user(id)`，租户边界一律 `tenant_id`。
- **冻结边界**：未修改 0006/0013/0014/0014a/0015/0023/0028/0030/0042/0043/0044/0045；未改 payment 状态机、`payment.ts`/`webhook.ts`/`amount.ts`、intent 白名单与退款语义；未 `CREATE/ALTER TYPE`。
- **静态自检**（Python 3.13.14；环境无 `psql`、无 `sqlparse`）：8 文件均通过 `BEGIN/COMMIT` 与括号配对检查；8 张表均具备 ENABLE+FORCE RLS、policy、REVOKE、GRANT 及 DOWN 回滚覆盖；两张 append-only 事件表均具备守卫触发器且仅授 `SELECT, INSERT`；DOWN 文件无 CREATE DDL；冻结对象 DDL 扫描 0 命中。结果：`STATIC_CHECK_RESULT = PASS`。
- **执行状态**：**未执行，由 data-integrity-impl 验证**。本批只创建 SQL 文件与本报告，未连接任何隔离库、未写 ledger、未 git commit/push、未触碰 `I:\GCOS\CURRENT`。
