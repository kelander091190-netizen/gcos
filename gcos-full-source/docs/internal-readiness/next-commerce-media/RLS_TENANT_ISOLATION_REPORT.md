# RLS_TENANT_ISOLATION_REPORT — 租户隔离与新增表 RLS 审计（任务书第十四章 / 15.3）

## 1. 既有强制 RLS 表（0056 起，本轮复核）

`order_access`、`ops_dispute`、`ops_dispute_evidence`：ENABLE+FORCE；策略含租户分支与平台双 GUC 分支；`ops_dispute` 买家分支（tenant_id IS NULL 且 `app.tenant_id` 空且 `app.user_id` = buyer_ref）；证据 WITH CHECK 按 author_scope 区分。本轮 `acl_0056_rollback_audit.sh` 复验：租户 A 见自身、租户 B 见 0、无 GUC 见 0、resolver 返回租户、直接 UPDATE/DELETE 拒绝（30 PASS）。

## 2. 本阶段新增 RLS 表清单（全部已实测）

| 表 | 租户列 | ENABLE | FORCE | 策略 | gcos_app 授权 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| ops_sla_rule | 无（全局规则） | ✔ | ✔ | 读 `USING(true)`；写仅平台双 GUC | SELECT/INSERT/UPDATE | 种子规则禁用待决策 |
| ops_sla_instance | tenant_id（可空=平台级） | ✔ | ✔ | 租户 OR 平台双 GUC | SELECT/INSERT/UPDATE | 唯一键幂等 |
| ops_sla_event | tenant_id | ✔ | ✔ | SELECT 租户 OR 平台双 GUC；INSERT 同条件 | SELECT/INSERT | append-only |
| file_security_event | tenant_id | ✔ | ✔ | 租户 OR 平台双 GUC | SELECT/INSERT | append-only |
| media_channel_provider | 无（全局目录） | ✔ | ✔ | `USING(true)` 只读 | SELECT only | 3 个 Mock provider |
| media_channel_account | tenant_id | ✔ | ✔ | `tenant_id=gcos_tenant_id() OR 双 GUC`（USING+WITH CHECK） | SELECT/INSERT/UPDATE 无 DELETE | 软删除 deleted_at |
| media_asset | tenant_id | ✔ | ✔ | 同上 | 同上 | 软删除/归档 |
| media_asset_version | tenant_id | ✔ | ✔ | 同上 | 同上 | 版本号唯一 |
| media_campaign | tenant_id | ✔ | ✔ | 同上 | 同上 | |
| media_tracking_link | tenant_id | ✔ | ✔ | 同上 | 同上 | slug 唯一 |
| media_distribution | tenant_id | ✔ | ✔ | 同上 | 同上 | (tenant_id,idempotency_key) 唯一 |
| media_distribution_attempt | tenant_id | ✔ | ✔ | 同上 | 同上 | (distribution_id,attempt_no) 唯一 |
| media_traffic_event | tenant_id | ✔ | ✔ | 同上 | SELECT/INSERT | append-only 事件 |
| media_analytics_daily | tenant_id | ✔ | ✔ | 同上 | SELECT/INSERT/UPDATE | 唯一维度组合 |
| media_growth_insight | tenant_id | ✔ | ✔ | 同上 | 同上 | 部分唯一防重复 OPEN |
| media_lead | tenant_id | ✔ | ✔ | 同上 | 同上 | 软删除 retention_until |
| media_lead_activity | tenant_id | ✔ | ✔ | 同上 | SELECT/INSERT | append-only |
| media_attribution_touch | tenant_id | ✔ | ✔ | 同上 | SELECT/INSERT | append-only |
| media_order_attribution | tenant_id | ✔ | ✔ | 同上 | SELECT/INSERT/UPDATE | (tenant_id,order_no,model) 唯一 |

实测（`media_0060_verify.log`，54 PASS）：
- 15 表 `relrowsecurity=true` 且 `relforcerowsecurity=true`，14 租户表各有策略；
- 租户 A 写入 campaign/lead/traffic_event 成功；租户 B 对三表 SELECT 计数均为 0；无 GUC 为 0；仅 `app.platform_ops_scope='1'`（单 GUC）为 0；双 GUC（worker 系统身份）可见租户行；
- 租户 B UPDATE 租户 A 行影响 0 行（值未变）；租户 B INSERT `tenant_id=A` 被 WITH CHECK 拒绝；`gcos_app` 对任意 media 表无 DELETE 权限；append-only 表无 UPDATE 权限；
- `gcos_app` 无 SUPERUSER/BYPASSRLS（角色属性快照）。

## 3. 跨租户 / 越权 / 残留测试覆盖

- 跨租户 SELECT/UPDATE/INSERT/DELETE：0056 脚本（30 PASS）+ 0058/0059（113 PASS）+ 0060（54 PASS）覆盖。
- 平台角色越权 / 买家身份冒用：由 0057 矩阵、`ops-task.permissions.test.ts`、既有 dispute 买家分支测试覆盖（见 `RBAC_PERMISSION_MATRIX_REPORT.md`、`SECURITY_REMEDIATION_REPORT.md`）。
- GUC 残留 / 连接池污染：本阶段所有 GUC 均为事务本地 `set_config(..., true)`；未发现会话级设置；但 `gcos_app` 凭据持有者可自行设置双 GUC（信任边界缺陷，见 `PLATFORM_CONTEXT_TRUST_BOUNDARY_REPORT.md`，D-001）。
- IDOR / 未授权下载：Media 全部按会话租户上下文 + RLS；文件下载要求 available+clean+租户/订单 entitlement 匹配 + 短时签名 URL。
- 结论：**新增表 100% 纳入 RLS 审计清单并实测通过**；残余风险为双 GUC 可伪造性（已如实标注，未宣称不可伪造）。
