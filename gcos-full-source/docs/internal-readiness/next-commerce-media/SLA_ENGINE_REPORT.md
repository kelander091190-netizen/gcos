# SLA_ENGINE_REPORT — SLA 引擎（任务书第八章）

## 1. 数据模型（Migration 0058）

| 表 | 关键列 | 说明 |
| --- | --- | --- |
| `ops_sla_rule` | id, code, version, business_type, trigger_event, duration_seconds, pause_allowed, priority, warn_ratio, escalation_role, enabled, decision_status, UNIQUE(code,version) | 版本化规则；`duration_seconds NULL` + `decision_status='PENDING_BUSINESS_DECISION'` 表示无业务批准时限 |
| `ops_sla_instance` | id, rule_id, rule_code, rule_version, business_type, business_ref, tenant_id, status(RUNNING/PAUSED/WARNED/BREACHED/MET/CANCELLED), started_at, due_at, paused_at, paused_total_seconds, warned_at, breached_at, escalated_at, completed_at, UNIQUE(rule_code,business_type,business_ref) | 每个业务实体一条 SLA 时钟，唯一键保证重复触发幂等 |
| `ops_sla_event` | id, instance_id, tenant_id, event_type(STARTED/WARNED/BREACHED/ESCALATED/PAUSED/RESUMED/MET/CANCELLED), detail jsonb | 追加写（gcos_app 仅 SELECT/INSERT，无 UPDATE/DELETE 授权） |

RLS：三表 ENABLE+FORCE；`ops_sla_rule` 读策略 `USING(true)`，写策略仅平台双 GUC；`ops_sla_instance`/`ops_sla_event` 策略 = `tenant_id=gcos_tenant_id()` OR 平台双 GUC。

## 2. 规则定义与业务依据

种子 7 条（全部 `enabled=false`、`duration_seconds=NULL`、`decision_status='PENDING_BUSINESS_DECISION'`，**未虚构任何承诺时限**）：REFUND_PROCESSING、DISPUTE_PROCESSING、AFTERSALES_TASK、TICKET_FIRST_RESPONSE、FILE_SCAN、DISTRIBUTION_PUBLISH、OUTBOX_EVENT_DELIVERY。每条包含 business_type / trigger_event / 优先级 / 是否允许暂停 / 升级角色。时限数值需业务决策（D-003）。

## 3. 服务与 Worker

- `apps/api/src/ops/sla.service.ts`：纯函数 `computeSlaDueAt`、`computeSlaWarnAt`（started + duration*warn_ratio）、`computeResumedDueAt`（暂停期间不计时，due 顺延）、`classifySlaInstance`（OK/WARN_DUE/OVERDUE/PAUSED/CLOSED）。`SlaService`：`listRules`、`createRuleVersion`（自动 version+1；未批准+无时限禁止 enabled）、`setRuleEnabled`（仅 APPROVED 且有时限可启用）、`startInstance`（仅取最新 enabled+APPROVED 规则；唯一键幂等返回已有实例；写 STARTED 事件）、`pauseInstance`（仅 RUNNING/WARNED 且规则允许暂停）、`resumeInstance`（PAUSED→RUNNING，due 顺延并累计 paused_total_seconds，写 RESUMED）、`completeInstance`（→MET/CANCELLED，终态不可再变更）、`listInstances/getInstance`、`summary`。所有写操作在单事务内以平台上下文（`set_config(..., true)`）执行，结束即释放，GUC 不残留。
- `apps/api/src/ops/sla-worker.service.ts`：`OPS_SLA_WORKER_ENABLED=1` 启用，间隔默认 15000ms；`runOnce(now)` 单事务三阶段：① `RUNNING/WARNED` 且 `due_at <= now` → `BREACHED` + BREACHED 事件（`FOR UPDATE SKIP LOCKED`，批量上限 100/500）；② 已 BREACHED 且 `escalation_role` 非空且优先级 HIGH/URGENT 且未升级 → `escalated_at` + ESCALATED 事件；③ `RUNNING` 且进入告警窗口（`due_at - duration*(1-warn_ratio) <= now < due_at`）→ `WARNED` + WARNED 事件。状态谓词保证重复扫描幂等、不重复发事件。
- 平台 API（`platform-automation.controller.ts`）：`GET sla/rules`、`POST sla/rules`、`POST sla/rules/:code/:version/enabled`、`GET sla/summary`、`GET sla/worker/health`、`POST sla/worker/run-once`、`GET sla/instances`、`POST sla/instances`、`GET sla/instances/:id`（含事件）、`POST sla/instances/:id/pause|resume|complete`。读权限 `platform:dashboard:read`，写权限 `platform:refund:decide`（复用 0057 已存在位）。

## 4. 验证证据

- 隔离 PG16：`ops_sla_*` 三表 RLS ENABLE+FORCE；`gcos_app` 授权（rule: SELECT/INSERT/UPDATE 无 DELETE；event: SELECT/INSERT 无 UPDATE/DELETE；instance 无 DELETE）；7 条种子全部 disabled+pending+NULL 时限；租户 A 写/读自身实例、租户 B 见 0、无 GUC 见 0、单 GUC（仅 scope）见 0、双 GUC 平台可见；租户 B 无法 UPDATE 租户 A 实例（仍 BREACHED）；租户上下文下 `gcos_app` 写 `ops_sla_rule` 被 RLS 拒绝；平台上下文更新实例并写事件成功（`evidence/security/next_0058_0059_verify.log`）。
- 单元测试：`apps/api/src/ops/sla.service.test.ts` 等（随 `src/ops` 套件通过）。
- Worker 真实定时运行：因无启用规则，不产生业务超时；HTTP 启动后可用 `POST .../sla/worker/run-once` 验证。

## 5. 边界

- 无业务依据的时限未虚构；自动告警/升级通道（通知中心/邮件）未接真实发送（NOOP）；告警记录在 `ops_sla_event` + 平台 API。
- SLA 规则与实例目前通过平台 API 管理，未在商户后台暴露。
