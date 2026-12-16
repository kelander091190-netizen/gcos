# CHATGPT_DECISION_REQUESTS — 待决策材料（不阻塞其他工作）

格式：编号 / 主题 / 事实与源码路径 / 方案 A/B/C / 风险 / 推荐 / 待回答问题 / 被阻断范围。

## D-001 平台双 GUC 信任边界加固方案（任务书 3.1）

- 事实：详见 `PLATFORM_CONTEXT_TRUST_BOUNDARY_REPORT.md`。双 GUC（`app.platform_ops_scope`、`app.platform_actor_id`）设置入口：`apps/api/src/ops/persistence/ops-context.ts`、`ops-task.service.ts`、`feature-flag/postgres-feature-flag.repository.ts`、`providers/adapters/postgres-webhook-audit.store.ts`；策略见 0048/0052/0055/0056/0058/0060；`gcos_app` NOSUPERUSER NOBYPASSRLS LOGIN，任何持有其凭据者可 `set_config` 伪造平台分支。
- 冻结约束：`apps/api/src/platform/platform.guard.ts`（SHA256 `1f2cf6c2…`）与 `apps/api/src/auth/session.guard.ts`（`ae4ce7cd…`）不可修改。
- 方案 A：新增独立平台 DB 角色 `gcos_platform_app` + 独立连接池，策略平台分支改为基于 `current_user`/角色成员判定，不再依赖 GUC。优点：凭据分离、可抵御 `gcos_app` 泄露；代价：新 Migration、双连接池、平台控制器/仓储全部切换，回归面大。
- 方案 B：短时 HMAC 票据 GUC，由 SECURITY DEFINER 校验签名/过期/主体。优点：不新增 DB 角色；代价：密钥与验证函数、API 被攻破仍可签发。
- 方案 C：平台操作全部下沉 SECURITY DEFINER 函数，表不对 `gcos_app` 开平台分支。优点：暴露面最小；代价：改造面最大。
- 风险：不决策则维持现状（应用层边界），商业发布前需至少实施 A 或 B。
- 推荐：中期方案 A；当前保持双 GUC + 事务本地约束，报告标注 PASS_WITH_GAPS。
- 待回答：(1) 是否批准方案 A 及新角色命名/口令管理方式？(2) 平台连接池是否允许独立 DATABASE_URL_PLATFORM？(3) 先落地哪批表（建议 ops_task、order_access、ops_dispute*、Media 14 表）？
- 被阻断范围：仅「宣称双 GUC 不可伪造」与平台分支加固；其余工作继续。

## D-002 Migration Ledger V2 登记（0052–0059）（任务书第四章）

- 事实：详见 `MIGRATION_LEDGER_STATUS.md`。V2 为 `SUCCESSOR_V2_AUTHORITATIVE`，控制源 SHA `a1ee16ca…`，`PHASE B: NOT AUTHORIZED`，seed 仅 0001–0022；0052–0059 未登记；`migration_ledger_executor_v2.py` 受 gate 限制。
- 方案 A：扩展 seed/生成 successor registration，将 0052–0059 全量登记（需 Phase B 授权与校验脚本改造）。
- 方案 B：仅登记本阶段 0058–0059，0052–0057 作为历史缺口在 Ledger 备注。
- 方案 C：保持现状：历史/新增迁移均只在隔离 PG16 验证（Up/Down/ReUp + ACL 快照），不写权威 Ledger。
- 风险：长期不登记会导致「权威 Ledger 与实际迁移目录漂移」，审计无法单源；但擅自写 Ledger 违反冻结边界。
- 推荐：当前执行 C（不阻塞）；批准后优先 A（一次补齐 0052–0059，避免二次漂移）。
- 待回答：(1) 是否授权 Phase B？(2) 选 A 还是 B？(3) 0056/0057 首轮失败日志缺失（被复跑覆盖）是否可在 Ledger 备注中如实记录？
- 被阻断范围：仅权威 Ledger 写入与 `verify-migration-ledger-v2` 通过性；其余继续。

## D-003 SLA 时限业务基线（任务书第八章）

- 事实：`ops_sla_rule` 已建表并种子 7 条规则（REFUND_PROCESSING、DISPUTE_PROCESSING、AFTERSALES_TASK、TICKET_FIRST_RESPONSE、FILE_SCAN、DISTRIBUTION_PUBLISH、OUTBOX_EVENT_DELIVERY），全部 `duration_seconds=NULL`、`enabled=false`、`decision_status='PENDING_BUSINESS_DECISION'`。引擎/Worker/暂停恢复/升级/事件/幂等已实现并经隔离 PG16 验证（`next_0058_0059_db_verify.log`），但因无业务批准时限，Worker 不会自动产生超时告警。
- 方案 A：由业务/创始人给出 7 条规则的时限、优先级、暂停许可、升级角色，管理员通过 `POST /api/v1/platform/ops/sla/rules` 建新版本并启用。
- 方案 B：先只启用已有明确合同/法规依据的规则（如有），其余保持待决策。
- 方案 C：不启用规则，仅保留引擎与手工压测（`ops_sla_worker_run_once` 对已启用测试规则生效）。
- 风险：时限是业务承诺，虚构会形成错误对外 SLA。
- 推荐：A；在获得答复前保持 C。
- 待回答：7 条规则的 `duration_seconds` / `pause_allowed` / `priority` / `escalation_role` 取值？是否允许平台管理员 UI 配置？
- 被阻断范围：自动超时告警与升级（代码路径已就绪）；其余继续。

## D-004 文件扫描引擎生产启用（任务书第九章）

- 事实：`MockFileScanner`（EICAR）与 `ClamAvFileScanner`（`@gcos/scan-core` clamd INSTREAM）已实现；API 侧 `FileScanWorkerService` 默认 `FILE_SCANNER_MODE=mock`，`FILE_SCAN_WORKER_ENABLED=1` 才轮询；独立 worker 应用 `apps/worker` 已有 ClamAV 扫描队列路径。隔离容器无 ClamAV/MinIO 实例，真实连通性为 BLOCKED_EXTERNAL。
- 方案 A：部署 ClamAV + MinIO，设 `FILE_SCANNER_MODE=clamav`，验证 EICAR 拦截与真实扫描。
- 方案 B：内部阶段继续使用 Mock + 既有 worker（若部署）。
- 风险：Mock 通过≠真实病毒扫描通过，报告中不得表述为真实扫描。
- 推荐：A 在商业发布前完成；当前按 B 并标注 BLOCKED_EXTERNAL。
- 待回答：ClamAV 部署位置/签名更新策略/并发与超时阈值？
- 被阻断范围：仅真实恶意文件扫描连通性。

## D-005 Lead 联系信息保留期限与同意文案（任务书 M7）

- 事实：`media_lead.retention_until` 默认 NULL（仅当 `MEDIA_LEAD_RETENTION_DAYS` 显式配置时设置）；仅 `consent_status='CONSENTED'` 才存储邮箱/电话，列表脱敏。
- 方案 A：业务/法务给出保留天数与撤回同意处理流程；B：按空值不自动清理。
- 推荐：A；当前 B。
- 待回答：默认保留天数、撤回同意后是否立即匿名化、是否需要导出/删除接口？
- 被阻断范围：自动保留期清理任务（已预留字段）。
